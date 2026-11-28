import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InternalPortStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateInternalPortDto } from './dto/update-internal-port.dto';
import {
  DEFAULT_EDGE_HOST,
  DEFAULT_INTERNAL_HOST,
  DEFAULT_INTERNAL_PORT,
  DEFAULT_MODE_MARKER,
  DEFAULT_PUBLIC_PORT,
  DEFAULT_STATE_DIR,
  INTERNAL_PORT_BOUNDS,
  InstallModeResolution,
  PROXY_ENV_KEYS,
  PROXY_STATE_FILES,
  resolveInstallMode,
  validateInternalPort,
} from './proxy.constants';

/** Id fixe du singleton Prisma (convention `BrandConfig` « id: 'brand' »). */
export const INTERNAL_PORT_SETTING_SINGLETON_ID = 'internal-port';

export interface InternalPortState {
  /** Port demandé (persisté en base) ou port par défaut si aucune demande. */
  desired: number;
  /** Port réellement en écoute d'après le conteneur `internal`. */
  active: number | null;
  /** Port effectivement routé par l'edge public d'après le conteneur `edge`. */
  applied: number | null;
  status: InternalPortStatus;
  lastError: string | null;
  requestedAt: string | null;
  appliedAt: string | null;
  updatedAt: string | null;
}

export interface InternalPortView {
  mode: 'standalone' | 'managed';
  modeReason: string;
  editable: boolean;
  /** Port public de l'edge (443 en mode autonome) — jamais modifiable ici. */
  publicPort: number;
  internalPort: InternalPortState;
  chain: { internalReachable: boolean; edgeReachable: boolean };
  message: string;
}

type StateFile = Record<string, string>;

/** Ligne du singleton Prisma (forme explicite : pas de dépendance au type Prisma). */
type InternalPortRow = {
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

/**
 * GO D5 — pilotage du port d'écoute INTERNE du mode autonome.
 *
 * RÔLE : l'API est le SEUL producteur de la demande de basculement ; elle ne
 * fait JAMAIS elle-même le basculement (ni reload Caddy, ni bind) et ne
 * redémarre JAMAIS l'API (sessions/cookies/redirects d'auth préservés).
 *
 * FLUX :
 *   1. admin → PATCH → validation (bornes + port réservé + port occupé) ;
 *   2. persistance Prisma (source de vérité) : port demandé + statut PENDING ;
 *   3. publication de la demande sur le volume de transport (`request`) ;
 *   4. le conteneur `internal` bascule son écoute et publie `active` ;
 *   5. le conteneur `edge` recharge sa config et publie `applied` ;
 *   6. la lecture de l'état (`GET`) rapproche le statut en base de la réalité
 *      (APPLIED / FAILED) — l'UI reflète l'état réel, jamais une intention.
 *
 * MODE GÉRÉ (Coolify) : aucune écriture, aucun proxy autonome — la vue est
 * en lecture seule et le PATCH répond 409 avec le motif exact du refus.
 */
@Injectable()
export class ProxyService implements OnModuleInit {
  private readonly log = new Logger(ProxyService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ── ENV (ConfigService uniquement) ─────────────────────────────────────────

  private env(key: string): string | undefined {
    const value = this.config.get<string>(key);
    return typeof value === 'string' ? value : undefined;
  }

  private stateDir(): string {
    return this.env(PROXY_ENV_KEYS.stateDir)?.trim() || DEFAULT_STATE_DIR;
  }

  private markerPath(): string {
    return this.env(PROXY_ENV_KEYS.modeMarker)?.trim() || DEFAULT_MODE_MARKER;
  }

  private internalHost(): string {
    return this.env(PROXY_ENV_KEYS.internalHost)?.trim() || DEFAULT_INTERNAL_HOST;
  }

  private edgeHost(): string {
    return this.env(PROXY_ENV_KEYS.edgeHost)?.trim() || DEFAULT_EDGE_HOST;
  }

  private defaultInternalPort(): number {
    const parsed = Number.parseInt(this.env(PROXY_ENV_KEYS.internalPort)?.trim() ?? '', 10);
    return Number.isInteger(parsed) &&
      parsed >= INTERNAL_PORT_BOUNDS.min &&
      parsed <= INTERNAL_PORT_BOUNDS.max
      ? parsed
      : DEFAULT_INTERNAL_PORT;
  }

  private publicPort(): number {
    const parsed = Number.parseInt(this.env(PROXY_ENV_KEYS.publicPort)?.trim() ?? '', 10);
    return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : DEFAULT_PUBLIC_PORT;
  }

  // ── DÉTECTION DE MODE ─────────────────────────────────────────────────────

  /** Contenu du marqueur d'installation (null si illisible/absent). */
  private async readMarker(): Promise<string | null> {
    try {
      return await fs.readFile(this.markerPath(), 'utf8');
    } catch {
      return null;
    }
  }

  /** Mode d'installation effectif (marqueur POSITIF : env + fichier). */
  async resolveMode(): Promise<InstallModeResolution> {
    const envMode = this.env(PROXY_ENV_KEYS.installMode);
    const marker = await this.readMarker();
    return resolveInstallMode({ envMode, markerContent: marker });
  }

  // ── TRANSPORT DE FICHIERS (volume dédié) ──────────────────────────────────

  private statePath(name: string): string {
    return path.join(this.stateDir(), name);
  }

  /** Lecture d'un fichier `key=value` (null si absent/illisible). */
  private async readStateFile(name: string): Promise<StateFile | null> {
    let raw: string;
    try {
      raw = await fs.readFile(this.statePath(name), 'utf8');
    } catch {
      return null;
    }
    const out: StateFile = {};
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
    }
    return out;
  }

  /** Écriture ATOMIQUE (fichier temporaire + rename) — jamais de lecture partielle. */
  private async writeStateFile(name: string, data: StateFile): Promise<void> {
    await fs.mkdir(this.stateDir(), { recursive: true });
    const target = this.statePath(name);
    const tmp = `${target}.tmp-${randomUUID()}`;
    const body = Object.entries(data)
      .map(([key, value]) => `${key}=${String(value ?? '').replace(/[\r\n]/g, ' ')}`)
      .join('\n');
    await fs.writeFile(tmp, `${body}\n`, { encoding: 'utf8', mode: 0o644 });
    await fs.rename(tmp, target);
  }

  private static toPort(raw: string | undefined): number | null {
    if (raw === undefined) return null;
    const parsed = Number.parseInt(raw, 10);
    return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : null;
  }

  // ── PERSISTANCE (Prisma) ──────────────────────────────────────────────────

  private async readRow(): Promise<InternalPortRow | null> {
    try {
      const found = await this.prisma.internalPortSetting.findUnique({
        where: { id: INTERNAL_PORT_SETTING_SINGLETON_ID },
      });
      if (!found) return null;
      return {
        id: found.id,
        port: found.port,
        status: found.status,
        requestId: found.requestId,
        lastError: found.lastError,
        requestedAt: found.requestedAt,
        appliedAt: found.appliedAt,
        createdAt: found.createdAt,
        updatedAt: found.updatedAt,
      };
    } catch (e) {
      this.log.warn(`proxy: lecture du réglage port interne impossible (${String(e)})`);
      return null;
    }
  }

  /**
   * Rapproche l'état PERSISTÉ de l'état RÉEL observé sur le volume de
   * transport (fichiers `active`/`applied`/`error`). La base reste la source
   * de vérité du port DEMANDÉ ; le statut, lui, décrit ce qui est réellement
   * en place.
   */
  private async computeState(row: InternalPortRow | null): Promise<InternalPortState> {
    const desired = row?.port ?? this.defaultInternalPort();
    const activeFile = await this.readStateFile(PROXY_STATE_FILES.active);
    const appliedFile = await this.readStateFile(PROXY_STATE_FILES.applied);
    const errorFile = await this.readStateFile(PROXY_STATE_FILES.error);

    const active = ProxyService.toPort(activeFile?.port);
    const applied = ProxyService.toPort(appliedFile?.port);

    let status: InternalPortStatus = row?.status ?? InternalPortStatus.PENDING;
    let lastError: string | null = row?.lastError ?? null;
    if (row) {
      const appliedMatches =
        applied === row.port && appliedFile?.requestId === row.requestId;
      const errorMatches = errorFile?.requestId === row.requestId && !!errorFile?.message;
      if (appliedMatches) {
        status = InternalPortStatus.APPLIED;
        lastError = null;
      } else if (errorMatches) {
        status = InternalPortStatus.FAILED;
        lastError = errorFile?.message ?? lastError;
      }
    } else if (active === desired && applied === desired) {
      // Aucune demande admin enregistrée (installation fraîche) : le port par
      // défaut est réellement en écoute ET routé par l'edge — l'état observé
      // est « appliqué », pas « en cours ».
      status = InternalPortStatus.APPLIED;
    }

    return {
      desired,
      active,
      applied,
      status,
      lastError,
      requestedAt: row?.requestedAt?.toISOString() ?? null,
      appliedAt: row?.appliedAt?.toISOString() ?? null,
      updatedAt: row?.updatedAt?.toISOString() ?? null,
    };
  }

  /** Report best-effort du statut observé dans la base (jamais bloquant). */
  private async persistStatus(
    row: InternalPortRow | null,
    state: InternalPortState,
  ): Promise<void> {
    if (!row) return;
    if (row.status === state.status && (row.lastError ?? null) === (state.lastError ?? null)) {
      return;
    }
    try {
      await this.prisma.internalPortSetting.update({
        where: { id: INTERNAL_PORT_SETTING_SINGLETON_ID },
        data: {
          status: state.status,
          lastError: state.lastError,
          appliedAt:
            state.status === InternalPortStatus.APPLIED ? row.appliedAt ?? new Date() : row.appliedAt,
        },
      });
    } catch (e) {
      this.log.warn(`proxy: report du statut du port interne impossible (${String(e)})`);
    }
  }

  // ── SONDES (chaîne edge/internal) ─────────────────────────────────────────

  /** Sonde TCP bornée : true si l'hôte:port accepte une connexion. */
  private tcpProbe(host: string, port: number, timeoutMs = 800): Promise<boolean> {
    if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      const socket = new net.Socket();
      let settled = false;
      const done = (ok: boolean): void => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(ok);
      };
      socket.setTimeout(timeoutMs);
      socket.once('connect', () => done(true));
      socket.once('timeout', () => done(false));
      socket.once('error', () => done(false));
      socket.connect(port, host);
    });
  }

  /** Le port cible est-il déjà occupé sur le listener interne ? */
  private async isInternalPortOccupied(port: number): Promise<boolean> {
    return this.tcpProbe(this.internalHost(), port);
  }

  // ── VUE ADMIN ─────────────────────────────────────────────────────────────

  /** Vue admin : mode, port public, port interne (demandé/actif/appliqué), état. */
  async getView(): Promise<InternalPortView> {
    const mode = await this.resolveMode();
    const row = await this.readRow();
    const state = await this.computeState(row);
    await this.persistStatus(row, state);

    const chain = { internalReachable: false, edgeReachable: false };
    if (mode.standalone) {
      chain.internalReachable = await this.tcpProbe(
        this.internalHost(),
        state.active ?? state.desired,
      );
      chain.edgeReachable = await this.tcpProbe(this.edgeHost(), this.publicPort());
    }

    return {
      mode: mode.mode,
      modeReason: mode.reason,
      editable: mode.standalone,
      publicPort: this.publicPort(),
      internalPort: state,
      chain,
      message: mode.standalone
        ? 'Mode autonome actif : le port interne est piloté par la chaîne edge/internal, sans redémarrage de l’API.'
        : `Mode géré (${mode.reason}) : aucun proxy autonome n’est démarré sur cette installation, le port d’écoute interne n’est pas modifiable ici.`,
    };
  }

  // ── DEMANDE DE BASCULEMENT ────────────────────────────────────────────────

  /**
   * Demande de basculement du port d'écoute interne.
   *
   * Ordre STRICT : (1) mode autonome exigé, (2) validation des bornes et des
   * ports réservés, (3) contrôle d'occupation, (4) PERSISTANCE en base
   * (source de vérité), (5) publication de la demande sur le volume de
   * transport. Si la publication échoue, la base passe en FAILED (état réel)
   * et la requête échoue explicitement — jamais de demande fantôme.
   *
   * L'API n'est JAMAIS redémarrée : les sessions, cookies et redirections
   * d'authentification restent valides pendant le basculement.
   */
  async update(
    dto: UpdateInternalPortDto,
    actor: { sub: string; email: string },
  ): Promise<InternalPortView> {
    const mode = await this.resolveMode();
    if (!mode.standalone) {
      throw new ConflictException(
        `Le port d’écoute interne n’est modifiable qu’en mode autonome (INSTALL_MODE=standalone ET marqueur d’installation). Mode courant : ${mode.mode} (${mode.reason}).`,
      );
    }

    const issues = validateInternalPort(dto.port);
    if (issues.length > 0) {
      throw new BadRequestException(`Port d’écoute interne invalide : ${issues.join(' ; ')}`);
    }

    const row = await this.readRow();
    if (row && row.port === dto.port) {
      // Déjà demandé (PENDING ou APPLIED) : idempotent, pas de double basculement.
      return this.getView();
    }

    if (await this.isInternalPortOccupied(dto.port)) {
      throw new ConflictException(
        `Le port ${dto.port} est déjà occupé sur le listener interne : choisissez un autre port d’écoute.`,
      );
    }

    const requestId = randomUUID();
    const requestedAt = new Date();
    await this.prisma.internalPortSetting.upsert({
      where: { id: INTERNAL_PORT_SETTING_SINGLETON_ID },
      create: {
        id: INTERNAL_PORT_SETTING_SINGLETON_ID,
        port: dto.port,
        status: InternalPortStatus.PENDING,
        requestId,
        requestedAt,
        lastError: null,
      },
      update: {
        port: dto.port,
        status: InternalPortStatus.PENDING,
        requestId,
        requestedAt,
        lastError: null,
      },
    });

    try {
      await this.writeStateFile(PROXY_STATE_FILES.request, {
        port: String(dto.port),
        requestId,
        requestedAt: requestedAt.toISOString(),
        requestedBy: actor.email,
      });
    } catch (e) {
      await this.prisma.internalPortSetting
        .update({
          where: { id: INTERNAL_PORT_SETTING_SINGLETON_ID },
          data: {
            status: InternalPortStatus.FAILED,
            lastError: `Transport de fichiers indisponible : ${String(e)}`,
          },
        })
        .catch(() => undefined);
      throw new InternalServerErrorException(
        'Volume de transport du mode autonome indisponible : basculement impossible.',
      );
    }

    try {
      await this.audit.record({
        actorId: actor.sub,
        actorEmail: actor.email,
        action: 'proxy.internal-port.update',
        resourceType: 'internalPortSetting',
        resourceId: INTERNAL_PORT_SETTING_SINGLETON_ID,
        details: {
          from: row?.port ?? null,
          to: dto.port,
          requestId,
          mode: mode.mode,
        } as Prisma.InputJsonValue,
      });
    } catch (e) {
      this.log.warn(`proxy: audit de la demande de port interne non journalisé (${String(e)})`);
    }

    return this.getView();
  }

  /**
   * Auto-réconciliation au démarrage de l'API : si une demande est restée
   * PENDING (API redémarrée pendant le basculement), elle est RE-PUBLIÉE sur
   * le volume de transport pour que la chaîne edge/internal la rejoue.
   */
  async onModuleInit(): Promise<void> {
    try {
      const mode = await this.resolveMode();
      if (!mode.standalone) return;
      const row = await this.readRow();
      if (!row || row.status !== InternalPortStatus.PENDING) return;
      const applied = await this.readStateFile(PROXY_STATE_FILES.applied);
      if (applied?.port === String(row.port) && applied?.requestId === row.requestId) return;
      const requestId = row.requestId ?? randomUUID();
      if (!row.requestId) {
        await this.prisma.internalPortSetting.update({
          where: { id: INTERNAL_PORT_SETTING_SINGLETON_ID },
          data: { requestId },
        });
      }
      await this.writeStateFile(PROXY_STATE_FILES.request, {
        port: String(row.port),
        requestId,
        requestedAt: (row.requestedAt ?? new Date()).toISOString(),
        requestedBy: 'system',
      });
      this.log.warn(`proxy: demande de basculement du port interne re-publiée (port=${row.port})`);
    } catch (e) {
      this.log.warn(`proxy: auto-réconciliation du port interne impossible (${String(e)})`);
    }
  }
}



