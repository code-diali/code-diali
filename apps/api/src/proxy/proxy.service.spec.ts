import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InternalPortStatus } from '@prisma/client';
import { promises as fs } from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { PROXY_STATE_FILES } from './proxy.constants';
import { INTERNAL_PORT_SETTING_SINGLETON_ID, ProxyService } from './proxy.service';

type Row = {
  id: string;
  port: number;
  status: InternalPortStatus;
  requestId: string | null;
  lastError: string | null;
  requestedAt: Date | null;
  appliedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

describe('ProxyService — pilotage du port interne (mode autonome)', () => {
  let dir: string;
  let stateDir: string;
  let markerPath: string;
  let env: Record<string, string | undefined>;
  let prismaMock: {
    internalPortSetting: {
      findUnique: jest.Mock;
      upsert: jest.Mock;
      update: jest.Mock;
    };
  };
  let auditMock: { record: jest.Mock };
  let service: ProxyService;
  /** État « base » simulé : le mock Prisma se comporte comme une table. */
  let stored: Row | null = null;

  const row = (overrides: Partial<Row> = {}): Row => ({
    id: INTERNAL_PORT_SETTING_SINGLETON_ID,
    port: 3443,
    status: InternalPortStatus.PENDING,
    requestId: null,
    lastError: null,
    requestedAt: new Date(),
    appliedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'proxy-spec-'));
    stateDir = path.join(dir, 'state');
    markerPath = path.join(dir, 'install-mode');
    await fs.writeFile(markerPath, 'standalone\n');
    stored = null;
    env = {
      INSTALL_MODE: 'standalone',
      PROXY_STATE_DIR: stateDir,
      PROXY_MODE_MARKER: markerPath,
      PROXY_INTERNAL_HOST: '127.0.0.1',
      PROXY_EDGE_HOST: '127.0.0.1',
      PROXY_INTERNAL_PORT: '3443',
      PROXY_PUBLIC_PORT: '443',
    };
    prismaMock = {
      internalPortSetting: {
        findUnique: jest.fn().mockImplementation(async () => stored),
        upsert: jest.fn().mockImplementation(
          async ({ create, update }: { create: Row; update: Partial<Row> }) => {
            stored = { ...(stored ?? row()), ...update, ...create };
            return stored;
          },
        ),
        update: jest.fn().mockImplementation(async ({ data }: { data: Partial<Row> }) => {
          stored = { ...(stored ?? row()), ...data };
          return stored;
        }),
      },
    };
    auditMock = { record: jest.fn().mockResolvedValue(undefined) };
    const config = { get: (key: string) => env[key] } as unknown as ConfigService;
    service = new ProxyService(
      config,
      prismaMock as unknown as PrismaService,
      auditMock as unknown as AuditService,
    );
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  const actor = { sub: 'admin-1', email: 'admin@example.com' };

  it('vue gérée (INSTALL_MODE absent) : lecture seule, aucun proxy autonome', async () => {
    delete env.INSTALL_MODE;
    const view = await service.getView();
    expect(view.mode).toBe('managed');
    expect(view.editable).toBe(false);
    expect(view.modeReason).toBe('install_mode_absent');
    expect(view.publicPort).toBe(443);
    expect(view.internalPort.desired).toBe(3443);
  });

  it('PATCH refusé en mode géré (409 ConflictException)', async () => {
    delete env.INSTALL_MODE;
    await expect(service.update({ port: 4543 }, actor)).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.internalPortSetting.upsert).not.toHaveBeenCalled();
  });

  it('PATCH autonome : persiste (PENDING), publie la demande et audite', async () => {
    const view = await service.update({ port: 4543 }, actor);

    expect(prismaMock.internalPortSetting.upsert).toHaveBeenCalledTimes(1);
    const upsertArg = prismaMock.internalPortSetting.upsert.mock.calls[0][0];
    expect(upsertArg.where.id).toBe(INTERNAL_PORT_SETTING_SINGLETON_ID);
    expect(upsertArg.update.port).toBe(4543);
    expect(upsertArg.update.status).toBe(InternalPortStatus.PENDING);
    expect(upsertArg.update.requestId).toEqual(expect.any(String));

    const request = await fs.readFile(path.join(stateDir, PROXY_STATE_FILES.request), 'utf8');
    expect(request).toContain('port=4543');
    expect(request).toContain(`requestId=${upsertArg.update.requestId}`);
    expect(request).toContain('requestedBy=admin@example.com');

    expect(auditMock.record).toHaveBeenCalledTimes(1);
    expect(auditMock.record.mock.calls[0][0]).toMatchObject({
      action: 'proxy.internal-port.update',
      resourceId: INTERNAL_PORT_SETTING_SINGLETON_ID,
      actorId: 'admin-1',
    });
    expect(view.internalPort.desired).toBe(4543);
    expect(view.internalPort.status).toBe(InternalPortStatus.PENDING);
  });

  it('port hors bornes / réservé : 400 et AUCUNE écriture', async () => {
    await expect(service.update({ port: 80 }, actor)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update({ port: 443 }, actor)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update({ port: 1023 }, actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.internalPortSetting.upsert).not.toHaveBeenCalled();
    expect(auditMock.record).not.toHaveBeenCalled();
  });

  it('port déjà occupé : 409 et AUCUNE écriture', async () => {
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const busyPort = typeof address === 'object' && address ? address.port : 0;
    try {
      await expect(service.update({ port: busyPort }, actor)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(prismaMock.internalPortSetting.upsert).not.toHaveBeenCalled();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('lecture de l’état : APPLIED quand la chaîne edge confirme la demande', async () => {
    prismaMock.internalPortSetting.findUnique.mockResolvedValue(
      row({ port: 4543, requestId: 'req-1', status: InternalPortStatus.PENDING }),
    );
    await fs.mkdir(stateDir, { recursive: true });
    await fs.writeFile(
      path.join(stateDir, PROXY_STATE_FILES.applied),
      'port=4543\nrequestId=req-1\nconfirmedAt=2026-11-23T10:00:00.000Z\n',
    );
    const view = await service.getView();
    expect(view.internalPort.status).toBe(InternalPortStatus.APPLIED);
    expect(view.internalPort.applied).toBe(4543);
    expect(view.internalPort.lastError).toBeNull();
  });

  it('lecture de l’état : FAILED quand la chaîne signale une erreur', async () => {
    prismaMock.internalPortSetting.findUnique.mockResolvedValue(
      row({ port: 4543, requestId: 'req-2', status: InternalPortStatus.PENDING }),
    );
    await fs.mkdir(stateDir, { recursive: true });
    await fs.writeFile(
      path.join(stateDir, PROXY_STATE_FILES.error),
      'scope=internal\nrequestId=req-2\nmessage=port deja occupe\nat=2026-11-23T10:00:00.000Z\n',
    );
    const view = await service.getView();
    expect(view.internalPort.status).toBe(InternalPortStatus.FAILED);
    expect(view.internalPort.lastError).toBe('port deja occupe');
  });

  it('aucune demande enregistrée : port par défaut en place et routé ⇒ APPLIED', async () => {
    await fs.mkdir(stateDir, { recursive: true });
    await fs.writeFile(
      path.join(stateDir, PROXY_STATE_FILES.active),
      'port=3443\npreviousPort=\nrequestId=\nstate=BOUND\n',
    );
    await fs.writeFile(
      path.join(stateDir, PROXY_STATE_FILES.applied),
      'port=3443\nrequestId=\nstate=APPLIED\npublicPort=443\n',
    );
    const view = await service.getView();
    expect(view.internalPort.status).toBe(InternalPortStatus.APPLIED);
    expect(view.internalPort.desired).toBe(3443);
    expect(view.internalPort.active).toBe(3443);
    expect(view.internalPort.applied).toBe(3443);
  });

  it('erreur OBSOLÈTE (requestId différent) : le statut reste celui de la base', async () => {
    prismaMock.internalPortSetting.findUnique.mockResolvedValue(
      row({ port: 4543, requestId: 'req-3', status: InternalPortStatus.PENDING }),
    );
    await fs.mkdir(stateDir, { recursive: true });
    await fs.writeFile(
      path.join(stateDir, PROXY_STATE_FILES.error),
      'scope=internal\nrequestId=req-ancien\nmessage=port deja occupe\n',
    );
    const view = await service.getView();
    expect(view.internalPort.status).toBe(InternalPortStatus.PENDING);
  });

});
