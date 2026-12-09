import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PacksService } from './packs.service';

describe('PacksService', () => {
  let service: PacksService;
  const mockPrisma = {
    hostingPack: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    deploymentModule: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
  };
  const mockAudit = { record: jest.fn() };
  const actor = { sub: 'admin', email: 'admin@example.com' };
  const INCLUDE = { _count: { select: { products: true, categories: true } } };

  beforeEach(() => {
    service = new PacksService(mockPrisma as never, mockAudit as never);
    jest.clearAllMocks();
  });

  it('creates a pack with defaults (cpu 1, ACTIVE) and empty bandwidth → null', async () => {
    mockPrisma.hostingPack.create.mockResolvedValue({
      id: 'p1',
      name: 'Starter',
      ramMb: 1024,
      cpuCores: 1,
      status: 'ACTIVE',
    });
    await expect(
      service.create({ name: 'Starter', ramMb: 1024, bandwidth: '' }, actor),
    ).resolves.toMatchObject({ cpuCores: 1, status: 'ACTIVE' });
    expect(mockPrisma.hostingPack.create).toHaveBeenCalledWith({
      data: {
        name: 'Starter',
        description: null,
        ramMb: 1024,
        cpuCores: 1,
        storageLimit: null,
        bandwidth: null,
        maxApps: null,
        freeSubdomainsIncluded: null,
        deploymentModuleId: null,
        status: 'ACTIVE',
      },
      include: INCLUDE,
    });
    expect(mockAudit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'pack.create', actorId: 'admin', resourceId: 'p1' }),
    );
  });

  it('keeps trimmed bandwidth string and explicit ram/cpu/status', async () => {
    mockPrisma.hostingPack.create.mockResolvedValue({});
    await service.create(
      { name: 'Pro', ramMb: 2048, cpuCores: 2, storageLimit: 50, bandwidth: ' 1 To / mois ', status: 'DRAFT' },
      actor,
    );
    expect(mockPrisma.hostingPack.create).toHaveBeenCalledWith({
      data: {
        name: 'Pro',
        description: null,
        ramMb: 2048,
        cpuCores: 2,
        storageLimit: 50,
        bandwidth: '1 To / mois',
        maxApps: null,
        freeSubdomainsIncluded: null,
        deploymentModuleId: null,
        status: 'DRAFT',
      },
      include: INCLUDE,
    });
  });

  it('throws NotFoundException on update for an unknown id', async () => {
    mockPrisma.hostingPack.findUnique.mockResolvedValue(null);
    await expect(service.update('nope', { ramMb: 512 }, actor)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(mockPrisma.hostingPack.update).not.toHaveBeenCalled();
  });

  it('refuses (409) to delete a pack referenced by products', async () => {
    mockPrisma.hostingPack.findUnique.mockResolvedValue({
      id: 'p1',
      name: 'Starter',
      _count: { products: 2, categories: 0 },
    });
    await expect(service.remove('p1', actor)).rejects.toBeInstanceOf(ConflictException);
    expect(mockPrisma.hostingPack.delete).not.toHaveBeenCalled();
    expect(mockAudit.record).not.toHaveBeenCalled();
  });

  it('deletes an unreferenced pack and journals the delete', async () => {
    mockPrisma.hostingPack.findUnique.mockResolvedValue({
      id: 'p1',
      name: 'Starter',
      _count: { products: 0, categories: 0 },
    });
    mockPrisma.hostingPack.delete.mockResolvedValue({ id: 'p1' });
    await expect(service.remove('p1', actor)).resolves.toEqual({ id: 'p1' });
    expect(mockPrisma.hostingPack.delete).toHaveBeenCalledWith({ where: { id: 'p1' } });
    expect(mockAudit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'pack.delete', actorId: 'admin', resourceId: 'p1' }),
    );
  });

  // ── Phase 13 — liaison pack ↔ module de déploiement ───────────────────────
  // Non-régression : le formulaire d'administration n'envoyait JAMAIS
  // `deploymentModuleId` (capacité API présente depuis `734d60d`) ⇒ un pack
  // créé depuis le Manager restait sans module (chaîne PACK → MODULE → SERVEUR
  // rompue, Roadmap en alerte réelle, provisioning refusé par la garde B0).
  const OK_MODULE = {
    id: 'mod-a',
    name: 'Module A',
    code: 'A',
    isActive: true,
    server: { id: 'srv-1', panelProvider: 'COOLIFY' },
  };

  it('crée un pack avec un module de déploiement valide (liaison persistée)', async () => {
    mockPrisma.deploymentModule.findUnique.mockResolvedValue(OK_MODULE);
    mockPrisma.hostingPack.create.mockResolvedValue({ id: 'p1' });
    await service.create(
      { name: 'Starter', ramMb: 1024, deploymentModuleId: 'mod-a' },
      actor,
    );
    expect(mockPrisma.hostingPack.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ deploymentModuleId: 'mod-a' }) }),
    );
  });

  it('refuse (400) un module de déploiement inexistant — pas d’erreur de clé étrangère', async () => {
    mockPrisma.deploymentModule.findUnique.mockResolvedValue(null);
    await expect(
      service.create({ name: 'Starter', ramMb: 1024, deploymentModuleId: 'inconnu' }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mockPrisma.hostingPack.create).not.toHaveBeenCalled();
  });

  it('refuse (400) un module désactivé', async () => {
    mockPrisma.deploymentModule.findUnique.mockResolvedValue({ ...OK_MODULE, isActive: false });
    await expect(
      service.create({ name: 'Starter', ramMb: 1024, deploymentModuleId: 'mod-a' }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mockPrisma.hostingPack.create).not.toHaveBeenCalled();
  });

  it('refuse (400) un module sans serveur Coolify', async () => {
    mockPrisma.deploymentModule.findUnique.mockResolvedValue({ ...OK_MODULE, server: null });
    await expect(
      service.create({ name: 'Starter', ramMb: 1024, deploymentModuleId: 'mod-a' }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mockPrisma.hostingPack.create).not.toHaveBeenCalled();
  });

  it('mise à jour sans le champ module ⇒ la liaison existante est CONSERVÉE', async () => {
    mockPrisma.hostingPack.findUnique.mockResolvedValue({
      id: 'p1',
      name: 'Starter',
      deploymentModuleId: 'mod-a',
      _count: { products: 0, categories: 0 },
    });
    mockPrisma.hostingPack.update.mockResolvedValue({ id: 'p1', name: 'Starter' });
    await service.update('p1', { ramMb: 2048 }, actor);
    const data = mockPrisma.hostingPack.update.mock.calls[0][0].data;
    expect(data.deploymentModuleId).toBeUndefined();
    expect(mockPrisma.deploymentModule.findUnique).not.toHaveBeenCalled();
  });

  it('mise à jour avec le MÊME module (devenu inactif) ⇒ relation conservée, sans validation', async () => {
    mockPrisma.hostingPack.findUnique.mockResolvedValue({
      id: 'p1',
      name: 'Starter',
      deploymentModuleId: 'mod-a',
      _count: { products: 0, categories: 0 },
    });
    mockPrisma.hostingPack.update.mockResolvedValue({ id: 'p1', name: 'Starter' });
    await service.update('p1', { ramMb: 2048, deploymentModuleId: 'mod-a' }, actor);
    const data = mockPrisma.hostingPack.update.mock.calls[0][0].data;
    expect(data.deploymentModuleId).toBe('mod-a');
    expect(mockPrisma.deploymentModule.findUnique).not.toHaveBeenCalled();
  });

  it('mise à jour : détachement explicite (null) ⇒ la liaison est retirée', async () => {
    mockPrisma.hostingPack.findUnique.mockResolvedValue({
      id: 'p1',
      name: 'Starter',
      deploymentModuleId: 'mod-a',
      _count: { products: 0, categories: 0 },
    });
    mockPrisma.hostingPack.update.mockResolvedValue({ id: 'p1', name: 'Starter' });
    await service.update('p1', { deploymentModuleId: null }, actor);
    const data = mockPrisma.hostingPack.update.mock.calls[0][0].data;
    expect(data.deploymentModuleId).toBeNull();
  });

  it('mise à jour vers un module inexistant ⇒ 400 et AUCUNE écriture', async () => {
    mockPrisma.hostingPack.findUnique.mockResolvedValue({
      id: 'p1',
      name: 'Starter',
      deploymentModuleId: null,
      _count: { products: 0, categories: 0 },
    });
    mockPrisma.deploymentModule.findUnique.mockResolvedValue(null);
    await expect(
      service.update('p1', { deploymentModuleId: 'inconnu' }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(mockPrisma.hostingPack.update).not.toHaveBeenCalled();
  });

  it('getDeploymentModuleDefault : renvoie le module auto-sélectionné par la règle serveur', async () => {
    mockPrisma.deploymentModule.findMany.mockResolvedValue([
      {
        id: 'mod-a',
        name: 'Module A',
        code: 'A',
        kind: 'SHARED_PROJECT',
        isActive: true,
        server: {
          id: 'srv-1',
          panelProvider: 'COOLIFY',
          apiBaseUrl: 'https://panel.example.test/api',
          apiTokenEnc: 'enc:token',
        },
      },
    ]);
    const out = await service.getDeploymentModuleDefault();
    expect(out.moduleId).toBe('mod-a');
    expect(out.auto).toBe(true);
  });

  it('getDeploymentModuleDefault : ne JAMAIS exposer le jeton API du serveur', async () => {
    mockPrisma.deploymentModule.findMany.mockResolvedValue([
      {
        id: 'mod-a',
        name: 'Module A',
        code: 'A',
        kind: 'SHARED_PROJECT',
        isActive: true,
        server: {
          id: 'srv-1',
          panelProvider: 'COOLIFY',
          apiBaseUrl: 'https://panel.example.test/api',
          apiTokenEnc: 'SECRET-JETON',
        },
      },
    ]);
    const out = await service.getDeploymentModuleDefault();
    expect(JSON.stringify(out)).not.toContain('SECRET-JETON');
  });
});