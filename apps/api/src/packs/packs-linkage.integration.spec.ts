import { BadRequestException } from '@nestjs/common';
import { PacksService } from './packs.service';

/**
 * INTÉGRATION SIMULÉE de la liaison pack ↔ module de déploiement.
 *
 * POURQUOI UNE BASE SIMULÉE : ni Docker ni PostgreSQL ne sont disponibles sur
 * cette machine (aucun moteur local ⇒ impossible de jouer `prisma migrate`
 * ou un vrai round-trip SQL). On reproduit donc le contrat Prisma avec un
 * faux client EN MÉMOIRE, afin de prouver le ROUND-TRIP complet — c'est-à-dire
 * exactement le comportement qui manquait :
 *
 *   créer un pack (auto-sélection décidée par l'API) → RELIRE (le module est-il
 *   toujours lié ?) → modifier un AUTRE champ (la liaison est-elle conservée ?)
 *   → détacher explicitement (la liaison disparaît-elle ?).
 *
 * LIMITE À RAPPELER : ceci N'EST PAS un test PostgreSQL réel (les scripts
 * SQL, la contrainte FK unique `HostingPack.deploymentModuleId` et la
 * transaction ne sont pas exercés). La preuve « base réelle » reste à produire
 * sur un environnement doté d'un PostgreSQL — de même que la création d'une
 * application Coolify réelle, qui exige l'accès au serveur de test.
 */

interface FakeModule {
  id: string;
  name: string;
  code: string;
  kind: string;
  isActive: boolean;
  server: {
    id: string;
    panelProvider: string;
    apiBaseUrl: string | null;
    apiTokenEnc: string | null;
  } | null;
}

type FakePack = Record<string, unknown> & { id: string; deploymentModuleId: string | null };

/** Faux client Prisma : uniquement les opérations utilisées par PacksService. */
class FakePrisma {
  modules: FakeModule[] = [];
  packs: FakePack[] = [];
  private seq = 0;

  /** Relation module → serveur, telle que renvoyée par l'include Prisma. */
  private moduleOf(id: string | null | undefined) {
    if (!id) return null;
    const m = this.modules.find((x) => x.id === id);
    if (!m) return null;
    return {
      id: m.id,
      code: m.code,
      name: m.name,
      kind: m.kind,
      server: m.server
        ? {
            id: m.server.id,
            name: 'Serveur de test',
            hostname: 'coolify.example.test',
            panelProvider: m.server.panelProvider,
          }
        : null,
    };
  }

  private decorate(pack: FakePack) {
    return {
      ...pack,
      _count: { products: 0, categories: 0 },
      deploymentModule: this.moduleOf(pack.deploymentModuleId),
    };
  }

  hostingPack = {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      this.seq += 1;
      const pack: FakePack = {
        id: `p${this.seq}`,
        ...(data as Record<string, unknown>),
        deploymentModuleId: (data.deploymentModuleId ?? null) as string | null,
      };
      this.packs.push(pack);
      return pack;
    },
    findMany: async () => this.packs.map((p) => this.decorate(p)),
    findUnique: async ({ where }: { where: { id: string } }) => {
      const p = this.packs.find((x) => x.id === where.id);
      return p ? this.decorate(p) : null;
    },
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const p = this.packs.find((x) => x.id === where.id);
      if (!p) throw new Error('Pack introuvable (fake).');
      Object.assign(p, data);
      return p;
    },
    delete: async () => undefined,
  };

  deploymentModule = {
    findUnique: async ({ where }: { where: { id: string } }) =>
      this.modules.find((m) => m.id === where.id) ?? null,
    findMany: async () => this.modules,
  };
}

const actor = { sub: 'admin', email: 'admin@example.com' };

const MODULE_A: FakeModule = {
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
};

describe('liaison pack ↔ module — intégration simulée (round-trip)', () => {
  let prisma: FakePrisma;
  let service: PacksService;

  beforeEach(() => {
    prisma = new FakePrisma();
    prisma.modules = [{ ...MODULE_A }];
    service = new PacksService(prisma as never, { record: async () => undefined } as never);
  });

  /** Capture l'erreur levée pour en vérifier le TYPE et le CODE HTTP. */
  async function captureError(
    promise: Promise<unknown>,
  ): Promise<Error & { getStatus?: () => number }> {
    try {
      await promise;
    } catch (e) {
      return e as Error & { getStatus?: () => number };
    }
    throw new Error('aucune erreur levée (rejet attendu)');
  }

  it('crée un pack avec le module auto-sélectionné, puis le RELIT (association persistée)', async () => {
    const verdict = await service.getDeploymentModuleDefault();
    expect(verdict.moduleId).toBe('mod-a');
    expect(verdict.auto).toBe(true);

    const created = await service.create(
      { name: 'Starter 2Go', ramMb: 2048, deploymentModuleId: verdict.moduleId },
      actor,
    );
    expect(created.deploymentModuleId).toBe('mod-a');

    // RELOAD : la liste renvoyée à l'interface porte bien la relation + serveur.
    const [reloaded] = await service.findAll();
    expect(reloaded.deploymentModuleId).toBe('mod-a');
    expect(reloaded.deploymentModule?.id).toBe('mod-a');
    expect(reloaded.deploymentModule?.server?.hostname).toBe('coolify.example.test');
  });

  it('modifie un AUTRE champ ⇒ la liaison est CONSERVÉE (pas de perte)', async () => {
    await service.create({ name: 'Starter', ramMb: 1024, deploymentModuleId: 'mod-a' }, actor);
    await service.update('p1', { ramMb: 4096 }, actor);
    const [reloaded] = await service.findAll();
    expect(reloaded.ramMb).toBe(4096);
    expect(reloaded.deploymentModuleId).toBe('mod-a');
    expect(reloaded.deploymentModule?.id).toBe('mod-a');
  });

  it('détache explicitement le module ⇒ la relation disparaît', async () => {
    await service.create({ name: 'Starter', ramMb: 1024, deploymentModuleId: 'mod-a' }, actor);
    await service.update('p1', { deploymentModuleId: null }, actor);
    const [reloaded] = await service.findAll();
    expect(reloaded.deploymentModuleId).toBeNull();
    expect(reloaded.deploymentModule).toBeNull();
  });


  it('refuse un module INEXISTANT ⇒ 400 explicite et AUCUN pack créé', async () => {
    const err = await captureError(
      service.create({ name: 'Starter', ramMb: 1024, deploymentModuleId: 'fantome' }, actor),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getStatus?.()).toBe(400); // Nest → HTTP 400
    expect(err.message).toMatch(/introuvable/i);
    expect(prisma.packs).toHaveLength(0);
  });

  it('refuse un module DÉSACTIVÉ ⇒ 400 explicite et AUCUN pack créé', async () => {
    prisma.modules[0].isActive = false;
    const err = await captureError(
      service.create({ name: 'Starter', ramMb: 1024, deploymentModuleId: 'mod-a' }, actor),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getStatus?.()).toBe(400);
    expect(err.message).toMatch(/désactivé/i);
    expect(prisma.packs).toHaveLength(0);
  });

  it('refuse un module sans serveur d’hébergement ⇒ 400 explicite et AUCUN pack créé', async () => {
    prisma.modules[0].server = null;
    const err = await captureError(
      service.create({ name: 'Starter', ramMb: 1024, deploymentModuleId: 'mod-a' }, actor),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getStatus?.()).toBe(400);
    expect(err.message).toMatch(/serveur/i);
    expect(prisma.packs).toHaveLength(0);
  });

  it('refuse un module rattaché à un serveur NON compatible ⇒ 400 explicite', async () => {
    prisma.modules[0].server = {
      id: 'srv-1',
      panelProvider: 'PAAAS',
      apiBaseUrl: 'https://panel.example.test/api',
      apiTokenEnc: 'enc:token',
    };
    const err = await captureError(
      service.create({ name: 'Starter', ramMb: 1024, deploymentModuleId: 'mod-a' }, actor),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getStatus?.()).toBe(400);
    // Le message ne cite AUCUN moteur : il reste valable quel que soit le panel.
    expect(err.message).not.toMatch(/coolify|dokploy/i);
    expect(err.message).toMatch(/compatible/i);
    expect(prisma.packs).toHaveLength(0);
  });

  it('accepte un module rattaché à un serveur DOKPLOY ⇒ pack créé et lié', async () => {
    prisma.modules[0].server = {
      id: 'srv-dokploy',
      panelProvider: 'DOKPLOY',
      apiBaseUrl: 'https://dokploy.example.test',
      apiTokenEnc: 'enc:token',
    };
    const created = await service.create(
      { name: 'Starter', ramMb: 1024, deploymentModuleId: 'mod-a' },
      actor,
    );
    expect(created.deploymentModuleId).toBe('mod-a');
    expect(prisma.packs).toHaveLength(1);
  });

  it('un module devenu INDISPONIBLE n’empêche pas de modifier le pack (association conservée)', async () => {
    await service.create({ name: 'Starter', ramMb: 1024, deploymentModuleId: 'mod-a' }, actor);
    // Le module lié est ensuite désactivé / son serveur Coolify disparaît.
    prisma.modules[0].isActive = false;
    prisma.modules[0].server = null;

    // Modifier un autre champ ne doit NI invalider NI perdre la relation.
    await service.update('p1', { ramMb: 2048 }, actor);
    const [reloaded] = await service.findAll();
    expect(reloaded.ramMb).toBe(2048);
    expect(reloaded.deploymentModuleId).toBe('mod-a');

    // Re-lier le MÊME module (donc pas de changement) : pas de validation bloquante.
    await expect(service.update('p1', { deploymentModuleId: 'mod-a' }, actor)).resolves.toBeDefined();
    const [again] = await service.findAll();
    expect(again.deploymentModuleId).toBe('mod-a');
  });

  it('verdict d’auto-sélection : 2 modules opérationnels ⇒ AUCUN choix arbitraire', async () => {
    prisma.modules.push({
      id: 'mod-b',
      name: 'Module B',
      code: 'B',
      kind: 'PER_CLIENT_PROJECT',
      isActive: true,
      server: {
        id: 'srv-1',
        panelProvider: 'COOLIFY',
        apiBaseUrl: 'https://panel.example.test/api',
        apiTokenEnc: 'enc:token',
      },
    });
    const verdict = await service.getDeploymentModuleDefault();
    expect(verdict.moduleId).toBeNull();
    expect(verdict.auto).toBe(false);
    expect(verdict.operationalCount).toBe(2);
  });

  it('verdict d’auto-sélection : aucun module ⇒ aucun lien proposé', async () => {
    prisma.modules = [];
    const verdict = await service.getDeploymentModuleDefault();
    expect(verdict.moduleId).toBeNull();
    expect(verdict.auto).toBe(false);
    expect(verdict.associableCount).toBe(0);
    expect(verdict.operationalCount).toBe(0);
  });

  it('verdict d’auto-sélection : serveur Coolify INCOMPLET ⇒ module associable mais non opérationnel', async () => {
    prisma.modules[0].server = {
      id: 'srv-1',
      panelProvider: 'COOLIFY',
      apiBaseUrl: 'https://panel.example.test/api',
      apiTokenEnc: null,
    };
    const verdict = await service.getDeploymentModuleDefault();
    expect(verdict.associableCount).toBe(1);
    expect(verdict.operationalCount).toBe(0);
    // Un seul module ASSOCIABLE ⇒ seule méthode possible : il est proposé…
    expect(verdict.moduleId).toBe('mod-a');
    expect(verdict.auto).toBe(true);
  });
});
