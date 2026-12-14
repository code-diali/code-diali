import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { HostingPack, PackStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { isDeploymentPanelProvider } from '../servers/panel-provider';
import { Actor } from '../users/users.service';
import { CreatePackDto, UpdatePackDto } from './dto/create-pack.dto';
import {
  DeploymentModuleCandidate,
  DeploymentModuleSelection,
  selectDefaultDeploymentModule,
} from './pack-module-selection';

/** Vue d'un pack : ressources + nb de produits qui le référencent + nb de
 *  catégories dont il est le pack recommandé + module de déploiement lié. */
export type PackView = HostingPack & {
  _count?: { products: number; categories: number };
  /** Module de déploiement lié (Phase 13) : l'admin voit l'association */
  /** persistée et peut la modifier sans recréer le pack. */
  deploymentModule?: {
    id: string;
    code: string;
    name: string;
    kind: string;
    server: {
      id: string;
      name: string;
      hostname: string | null;
      panelProvider: string;
    } | null;
  } | null;
};

/** Projection de la relation module → serveur utilisée dans les vues pack. */
const PACK_MODULE_INCLUDE = {
  deploymentModule: {
    select: {
      id: true,
      code: true,
      name: true,
      kind: true,
      server: {
        select: { id: true, name: true, hostname: true, panelProvider: true },
      },
    },
  },
} as const;

@Injectable()
export class PacksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private static toBandwidth(value?: string): string | null | undefined {
    if (value === undefined) return undefined;
    return value.trim() === '' ? null : value.trim();
  }

  /**
   * Valide la liaison pack → module : le module doit EXISTER, être ACTIF et
   * être rattaché à un serveur COOLIFY (sinon la chaîne PACK → MODULE →
   * SERVEUR reste rompue : le provisioning refuse de créer l'application —
   * garde B0 de `provisioning.service.ts` — et la Roadmap affiche une alerte
   * RÉELLE). Un `deploymentModuleId` inexistant renvoyait jusqu'ici une erreur
   * de clé étrangère brute (500) : on renvoie désormais un 400 explicite.
   */
  private async assertDeploymentModule(moduleId: string): Promise<void> {
    const module = await this.prisma.deploymentModule.findUnique({
      where: { id: moduleId },
      select: {
        id: true,
        name: true,
        code: true,
        isActive: true,
        server: { select: { id: true, panelProvider: true } },
      },
    });
    if (!module) {
      throw new BadRequestException(
        `Module de déploiement introuvable (${moduleId}) : créez-le dans « Configuration de déploiement » ou laissez le pack sans module.`,
      );
    }
    if (!module.isActive) {
      throw new BadRequestException(
        `Le module « ${module.name} » (${module.code}) est désactivé : activez-le avant de le lier à un pack.`,
      );
    }
    if (!module.server) {
      throw new BadRequestException(
        `Le module « ${module.name} » (${module.code}) n'a aucun serveur : associez-lui un serveur d'hébergement avant de le lier à un pack.`,
      );
    }
    if (!isDeploymentPanelProvider(module.server.panelProvider)) {
      throw new BadRequestException(
        `Le module « ${module.name} » (${module.code}) n'est rattaché à aucun serveur d'hébergement compatible : sa chaîne de déploiement ne peut pas fonctionner.`,
      );
    }
  }

  /**
   * Instantané des modules pour la règle d'auto-sélection. Le jeton API n'est
   * JAMAIS renvoyé : seule sa PRÉSENCE est exploitée (le résultat public ne
   * contient ni URL d'API ni jeton — aucun secret ne quitte l'API).
   */
  private async listModuleCandidates(): Promise<DeploymentModuleCandidate[]> {
    const modules = await this.prisma.deploymentModule.findMany({
      select: {
        id: true,
        name: true,
        code: true,
        kind: true,
        isActive: true,
        server: {
          select: { id: true, panelProvider: true, apiBaseUrl: true, apiTokenEnc: true },
        },
      },
    });
    return modules.map((m) => ({
      id: m.id,
      name: m.name,
      code: m.code,
      kind: String(m.kind),
      isActive: m.isActive === true,
      server: m.server
        ? {
            id: m.server.id,
            panelProvider: m.server.panelProvider ?? null,
            apiBaseUrl: m.server.apiBaseUrl ?? null,
            // Présence seule : la valeur du jeton ne sort JAMAIS de l'API.
            apiTokenEnc: m.server.apiTokenEnc ? 'present' : null,
          }
        : null,
    }));
  }

  /**
   * Module de déploiement proposé par DÉFAUT pour un nouveau pack.
   *
   * Source de vérité : c'est le SERVEUR qui applique la règle (jamais le
   * navigateur) — voir `pack-module-selection.ts` (règle pure + tests). La UI
   * consomme ce résultat pour pré-remplir le sélecteur ; l'admin peut toujours
   * changer le module (et rien n'est lié sans son accord quand la règle ne
   * peut pas trancher sans arbitraire).
   */
  async getDeploymentModuleDefault(): Promise<DeploymentModuleSelection> {
    const candidates = await this.listModuleCandidates();
    return selectDefaultDeploymentModule(candidates);
  }

  async create(dto: CreatePackDto, actor: Actor): Promise<PackView> {
    // La liaison pack → module est VALIDÉE avant écriture (module existant,
    // actif, rattaché à un serveur Coolify) : un identifiant fantaisiste ne
    // peut plus provoquer une erreur de clé étrangère brute.
    const moduleId = dto.deploymentModuleId ?? null;
    if (moduleId) await this.assertDeploymentModule(moduleId);
    const pack = await this.prisma.hostingPack.create({
      data: {
        name: dto.name,
        description: dto.description ?? null,
        ramMb: dto.ramMb,
        cpuCores: dto.cpuCores ?? 1,
        storageLimit: dto.storageLimit ?? null,
        bandwidth: PacksService.toBandwidth(dto.bandwidth) ?? null,
        maxApps: dto.maxApps ?? null,
        freeSubdomainsIncluded: dto.freeSubdomainsIncluded ?? null,
        deploymentModuleId: moduleId,
        status: dto.status ?? PackStatus.ACTIVE,
      },
      include: { _count: { select: { products: true, categories: true } } },
    });
    await this.audit.record({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'pack.create',
      resourceType: 'hosting-pack',
      resourceId: pack.id,
      details: { name: pack.name, ramMb: pack.ramMb, cpuCores: pack.cpuCores },
    });
    return pack;
  }

  async findAll(): Promise<PackView[]> {
    return this.prisma.hostingPack.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { products: true, categories: true } },
        // Phase 13 — module de déploiement lié (affiche A/B/C… dans l'UI) +
        // serveur du module (l'admin voit l'association réellement persistée
        // et le serveur Coolify qui servira les apps de ce pack).
        deploymentModule: PACK_MODULE_INCLUDE.deploymentModule,
      },
    });
  }

  async findOne(id: string): Promise<PackView> {
    const pack = await this.prisma.hostingPack.findUnique({
      where: { id },
      include: {
        _count: { select: { products: true, categories: true } },
        deploymentModule: PACK_MODULE_INCLUDE.deploymentModule,
      },
    });
    if (!pack) {
      throw new NotFoundException('Pack introuvable.');
    }
    return pack;
  }

  async update(id: string, dto: UpdatePackDto, actor: Actor): Promise<PackView> {
    const before = await this.findOne(id);
    const data: {
      name?: string;
      description?: string | null;
      ramMb?: number;
      cpuCores?: number;
      storageLimit?: number | null;
      bandwidth?: string | null;
      maxApps?: number | null;
      freeSubdomainsIncluded?: number | null;
      deploymentModuleId?: string | null;
      status?: PackStatus;
    } = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.ramMb !== undefined) data.ramMb = dto.ramMb;
    if (dto.cpuCores !== undefined) data.cpuCores = dto.cpuCores;
    if (dto.storageLimit !== undefined) data.storageLimit = dto.storageLimit;
    if (dto.bandwidth !== undefined) data.bandwidth = PacksService.toBandwidth(dto.bandwidth) ?? null;
    if (dto.maxApps !== undefined) data.maxApps = dto.maxApps;
    if (dto.freeSubdomainsIncluded !== undefined) data.freeSubdomainsIncluded = dto.freeSubdomainsIncluded;
    if (dto.deploymentModuleId !== undefined) {
      // Validation UNIQUEMENT si la liaison CHANGE : un pack déjà lié à un
      // module devenu inactif doit rester MODIFIABLE (RAM/CPU/etc.) sans qu'on
      // lui impose de changer de module — la relation n'est jamais perdue.
      const target = dto.deploymentModuleId ?? null;
      const current = before.deploymentModuleId ?? null;
      if (target !== current && target) await this.assertDeploymentModule(target);
      data.deploymentModuleId = target;
    }
    if (dto.status !== undefined) data.status = dto.status;
    const pack = await this.prisma.hostingPack.update({
      where: { id },
      data,
      include: { _count: { select: { products: true, categories: true } } },
    });
    await this.audit.record({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'pack.update',
      resourceType: 'hosting-pack',
      resourceId: id,
      details: { from: before.name, to: pack.name, ramMb: pack.ramMb, cpuCores: pack.cpuCores },
    });
    return pack;
  }

  async remove(id: string, actor: Actor): Promise<PackView> {
    const before = await this.findOne(id);
    if (before._count?.products && before._count.products > 0) {
      throw new ConflictException(
        'Ce pack est référencé par des produits — passez-le en DISABLED pour le retirer de l’UI.',
      );
    }
    const pack = await this.prisma.hostingPack.delete({ where: { id } });
    await this.audit.record({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'pack.delete',
      resourceType: 'hosting-pack',
      resourceId: id,
      details: { name: before.name },
    });
    return pack;
  }
}