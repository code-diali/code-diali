// E3.13-C1 — SUITE DÉDIÉE : reprise administrative du proof-gate
// (POST /api/store/admin/orders/:id/confirm-deployment).
//
// Trois surfaces couvertes :
//  - `ProvisioningService.confirmDeploymentProof()` : gates d'état, correspondance
//    exacte cible <-> Order, preuve VIVANTE relue côté serveur, activation
//    atomique Order+Deployment, idempotence, concurrence, absence d'effets de
//    provisioning / déploiement / billing ;
//  - `StoreProvisioningAdminController` : route POST, gardes JWT + ADMIN, délégation ;
//  - `ConfirmDeploymentProofDto` : `reason` optionnel, chaîne, borné à 500.
//
// Aucun accès réseau / DB / Coolify : Prisma, la couche preuve et le transport
// sont entièrement mockés (aucune connexion réelle).

import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  RequestMethod,
} from '@nestjs/common';
import { DeploymentStatus, OrderStatus, Role } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CloudflareService } from '../cloudflare/cloudflare.service';
import { HttpAvailabilityService } from '../common/http-availability.service';
import { CryptoService } from '../crypto/crypto.service';
import { DeploymentsService } from '../deployments/deployments.service';
import { C3CapabilityService } from '../hosting/c3-capability.service';
import { C4CapabilityService } from '../hosting/c4-capability.service';
import { C4ProtocolService } from '../hosting/c4-protocol.service';
import { HostingServicesService } from '../hosting/hosting-services.service';
import { MailSettingsService } from '../mail/mail-settings.service';
import { PrismaService } from '../prisma/prisma.service';
import { PanelTransportFactory } from '../servers/panel-transport.factory';
import { DeploymentEvidenceService } from './deployment-evidence.service';
import { ProviderDeploymentObservation } from './deployment-evidence';
import { ConfirmDeploymentProofDto } from './dto/confirm-deployment-proof.dto';
import { OrderCancelService } from './order-cancel.service';
import { ConfirmDeploymentProofResult, ConfirmDeploymentProofOptions, ProvisioningService } from './provisioning.service';
import { StoreProvisioningAdminController } from './store-provisioning.admin.controller';

const ORDER_ID = 'ord000001';
const DEPLOYMENT_ID = 'dep000001';

/**
 * Acteur ADMIN authentifié transmis par le contrôleur (`@CurrentUser()`).
 * Sert d'ORACLE : toute écriture d'audit C1 doit porter CETTE identité.
 */
const ADMIN_ACTOR = { sub: 'admin-1', email: 'admin@codediali.test' };

/** Options C1 minimales : l'acteur est OBLIGATOIRE dans le contrat. */
const C1_OPTS = { actor: ADMIN_ACTOR };

type DeploymentFixture = {
  id: string;
  orderId: string;
  status: DeploymentStatus;
  coolifyUuid: string | null;
  coolifyProjectUuid: string | null;
  clientProjectId: string | null;
  moduleId: string | null;
  serverId: string | null;
  fqdn: string | null;
  userId: string | null;
};

type OrderFixture = {
  id: string;
  status: OrderStatus;
  customer: { userId: string } | null;
  deployments: DeploymentFixture[];
};

type ClientProjectFixture = {
  id: string;
  projectUuid: string;
  serverId: string | null;
  userId: string | null;
};

type DeploymentModuleFixture = {
  id: string;
  kind: string;
  sharedProjectUuid: string | null;
  serverId: string | null;
};

type AuditPayload = {
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  details?: unknown;
};

const defaultDeployment = (): DeploymentFixture => ({
  id: DEPLOYMENT_ID,
  orderId: ORDER_ID,
  status: DeploymentStatus.DEPLOYING,
  coolifyUuid: 'app-uuid-1',
  coolifyProjectUuid: null,
  clientProjectId: 'cp-1',
  moduleId: null,
  serverId: 'srv-1',
  fqdn: 'app.example.com',
  userId: 'u-1',
});

const defaultClientProject = (): ClientProjectFixture => ({
  id: 'cp-1',
  projectUuid: 'proj-1',
  serverId: 'srv-1',
  userId: 'u-1',
});

const defaultObservation = (): ProviderDeploymentObservation => ({
  lifecycle: 'RUNNING',
  health: 'HEALTHY',
  proofPolicy: 'PROVIDER_SUFFICIENT',
  detail: 'running:healthy',
});
/**
 * Environnement de test : une commande PROVISIONING, un déploiement DEPLOYING,
 * un projet client cohérent et une preuve vivante favorable. Chaque test
 * surcharge ce qu'il doit challenger (statut, projet, observation, compteurs CAS).
 */
function makeEnv(over: {
  order?: OrderFixture | null;
  deployment?: Partial<DeploymentFixture>;
  clientProject?: ClientProjectFixture | null;
  deploymentModule?: DeploymentModuleFixture | null;
  observation?: ProviderDeploymentObservation;
} = {}) {
  const deployment: DeploymentFixture = { ...defaultDeployment(), ...over.deployment };
  const order: OrderFixture | null =
    over.order === undefined
      ? {
          id: ORDER_ID,
          status: OrderStatus.PROVISIONING,
          customer: { userId: 'u-1' },
          deployments: [deployment],
        }
      : over.order;
  const clientProject =
    over.clientProject === undefined ? defaultClientProject() : over.clientProject;
  const deploymentModule =
    over.deploymentModule === undefined ? null : over.deploymentModule;
  const observation = over.observation ?? defaultObservation();

  // Transaction d'activation : lecture DANS la TX puis CAS Order puis CAS Deployment.
  const tx = {
    order: {
      findUnique: jest.fn(async () => ({ status: OrderStatus.PROVISIONING })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    deployment: {
      findFirst: jest.fn(async () => ({ status: DeploymentStatus.DEPLOYING })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    orderStatusHistory: { create: jest.fn(async () => ({ id: 'hist-1' })) },
  };

  // Prisma mocké : aucune connexion, uniquement les lectures/écritures observées.
  const prisma = {
    order: {
      findUnique: jest.fn(async (args: { select?: Record<string, boolean> }) => {
        // Lecture post-commit (email de livraison) : projection client/domaine.
        if (args?.select && 'customerEmail' in args.select) {
          return {
            customerEmail: 'client@example.com',
            customerName: 'Client',
            domainValue: 'app.example.com',
          };
        }
        return order;
      }),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    clientProject: { findUnique: jest.fn(async () => clientProject) },
    deploymentModule: { findUnique: jest.fn(async () => deploymentModule) },
    deployment: { findUnique: jest.fn(async () => null), updateMany: jest.fn() },
    orderStatusHistory: { create: jest.fn(async () => ({ id: 'hist-1' })) },
    invoice: { create: jest.fn() },
    payment: { create: jest.fn() },
    $transaction: jest.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
  };

  const audit = { record: jest.fn(async (_payload: AuditPayload) => undefined) };
  const mail = { sendPlain: jest.fn(async (_payload: unknown) => undefined) };
  const transport = {
    createGitApp: jest.fn(),
    deployApp: jest.fn(),
    deploymentStatus: jest.fn(),
  };
  const panelFactory = { create: jest.fn(() => transport) };
  const evidence = { observe: jest.fn(async (_deploymentId: string) => observation) };
  const crypto = { decrypt: jest.fn(), encrypt: jest.fn() };
  const cloudflare = {
    findActiveRootDomain: jest.fn(),
    allocateClientSubdomain: jest.fn(),
  };
  const deployments = { getOrCreateClientProject: jest.fn() };
  const httpAvailability = { isServed: jest.fn() };
  const hosting = { findUnique: jest.fn() };
  const c3 = { resolveTracking: jest.fn(), operational: jest.fn() };
  const c4 = {};
  const c4c = { assertOperational: jest.fn() };

  const service = new ProvisioningService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    crypto as unknown as CryptoService,
    mail as unknown as MailSettingsService,
    cloudflare as unknown as CloudflareService,
    panelFactory as unknown as PanelTransportFactory,
    deployments as unknown as DeploymentsService,
    httpAvailability as unknown as HttpAvailabilityService,
    hosting as unknown as HostingServicesService,
    c3 as unknown as C3CapabilityService,
    c4 as unknown as C4ProtocolService,
    c4c as unknown as C4CapabilityService,
    evidence as unknown as DeploymentEvidenceService,
  );

  const auditActions = () => audit.record.mock.calls.map((c) => c[0].action);
  const auditCall = (action: string) =>
    audit.record.mock.calls.find((c) => c[0].action === action)?.[0];

  return {
    service,
    prisma,
    tx,
    audit,
    mail,
    transport,
    panelFactory,
    evidence,
    auditActions,
    auditCall,
  };
}

type Env = ReturnType<typeof makeEnv>;

/** Refus 409 TRACÉ : l'exception est un ConflictException ET l'audit porte le motif. */
async function expectConflict(env: Env, promise: Promise<unknown>, reason: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ConflictException);
  expect((error as ConflictException).getStatus()).toBe(409);
  const rejection = env.auditCall('provision.deployment_proof_rejected');
  expect(rejection).toBeDefined();
  expect(rejection?.details).toMatchObject({ reason });
  // L'acteur ADMIN authentifié est porté par la trace du refus (audit C1).
  expect(rejection?.actorId).toBe(ADMIN_ACTOR.sub);
  expect(rejection?.actorEmail).toBe(ADMIN_ACTOR.email);
}

describe('ProvisioningService — confirmDeploymentProof (E3.13-C1)', () => {
  let env: Env;

  beforeEach(() => {
    env = makeEnv();
  });

  // --- VALIDATION DE L'IDENTIFIANT (400) ---------------------------------
  it('400 — identifiant de commande invalide : aucune lecture base, aucune preuve', async () => {
    await expect(env.service.confirmDeploymentProof('court', C1_OPTS)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(env.service.confirmDeploymentProof('x'.repeat(65), C1_OPTS)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(env.prisma.order.findUnique).not.toHaveBeenCalled();
    expect(env.evidence.observe).not.toHaveBeenCalled();
    expect(env.prisma.$transaction).not.toHaveBeenCalled();
  });

  // --- RECHERCHE (404) ---------------------------------------------------
  it('404 — commande inexistante : ni preuve demandée ni écriture', async () => {
    env = makeEnv({ order: null });
    await expect(env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
    expect(env.prisma.$transaction).not.toHaveBeenCalled();
    expect(env.audit.record).not.toHaveBeenCalled();
  });

  // --- GATES D'ÉTAT DE L'ORDER (409) -------------------------------------
  it.each([
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PAID,
    OrderStatus.SUSPENDED,
    OrderStatus.CANCELLED,
    OrderStatus.REFUNDED,
  ])('409 — Order %s : statut non activable, refus tracé sans preuve ni écriture', async (status) => {
    env = makeEnv({
      order: {
        id: ORDER_ID,
        status,
        customer: { userId: 'u-1' },
        deployments: [defaultDeployment()],
      },
    });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      `order_status_${status}`,
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
    expect(env.prisma.$transaction).not.toHaveBeenCalled();
  });

  // --- GATES D'ÉTAT DU DÉPLOIEMENT (409) --------------------------------
  it('409 — aucun déploiement lié à la commande', async () => {
    env = makeEnv({
      order: {
        id: ORDER_ID,
        status: OrderStatus.PROVISIONING,
        customer: { userId: 'u-1' },
        deployments: [],
      },
    });
    await expectConflict(env, env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS), 'deployment_missing');
    expect(env.evidence.observe).not.toHaveBeenCalled();
  });

  it('409 — application encore en construction (Deployment PENDING) : jamais d’activation', async () => {
    env = makeEnv({ deployment: { status: DeploymentStatus.PENDING } });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'deployment_status_PENDING',
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
    expect(env.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('409 — déploiement FAILED : jamais de FAILED → ACTIVE', async () => {
    env = makeEnv({ deployment: { status: DeploymentStatus.FAILED } });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'deployment_status_FAILED',
    );
    expect(env.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('409 — divergence PROVISIONING / Deployment ACTIVE : reprise manuelle requise', async () => {
    env = makeEnv({ deployment: { status: DeploymentStatus.ACTIVE } });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'deployment_status_ACTIVE',
    );
    expect(env.prisma.$transaction).not.toHaveBeenCalled();
  });

  // --- CORRESPONDANCE EXACTE CIBLE <-> ORDER (409) -----------------------
  it('409 — le déploiement ne correspond pas à la commande', async () => {
    env = makeEnv({ deployment: { orderId: 'ord999999' } });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'deployment_order_mismatch',
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
  });

  it('409 — aucun identifiant d’application : cible non vérifiable', async () => {
    env = makeEnv({ deployment: { coolifyUuid: null } });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'deployment_missing_coolify_uuid',
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
  });

  it('409 — le déploiement n’appartient pas au client de la commande', async () => {
    env = makeEnv({ deployment: { userId: 'u-2' } });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'deployment_customer_mismatch',
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
  });

  // --- CORRESPONDANCE PROJET CLIENT (409) -------------------------------
  it('409 — projet client introuvable', async () => {
    env = makeEnv({ clientProject: null });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'client_project_missing',
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
  });

  it('409 — le projet Coolify du déploiement ne correspond pas au projet client', async () => {
    env = makeEnv({
      deployment: { coolifyProjectUuid: 'proj-1' },
      clientProject: { ...defaultClientProject(), projectUuid: 'proj-autre' },
    });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'client_project_mismatch',
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
  });

  it('409 — le projet client n’appartient pas au serveur du déploiement', async () => {
    env = makeEnv({ clientProject: { ...defaultClientProject(), serverId: 'srv-2' } });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'client_project_server_mismatch',
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
  });

  it('409 — le projet client n’appartient pas au client du déploiement', async () => {
    env = makeEnv({ clientProject: { ...defaultClientProject(), userId: 'u-2' } });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'client_project_owner_mismatch',
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
  });

  // --- PROJET PARTAGÉ (module A) -----------------------------------------
  it('409 — projet partagé sans module vérifiable : projet non rattaché', async () => {
    env = makeEnv({
      deployment: { clientProjectId: null, coolifyProjectUuid: 'proj-shared', moduleId: 'mod-1' },
      deploymentModule: null,
    });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'client_project_unlinked',
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
  });

  it('409 — projet partagé : le module ne porte pas le projet Coolify attendu', async () => {
    env = makeEnv({
      deployment: { clientProjectId: null, coolifyProjectUuid: 'proj-shared', moduleId: 'mod-1' },
      deploymentModule: {
        id: 'mod-1',
        kind: 'SHARED_PROJECT',
        sharedProjectUuid: 'proj-autre',
        serverId: 'srv-1',
      },
    });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'client_project_unlinked',
    );
  });

  it('409 — projet partagé : le module n’appartient pas au serveur du déploiement', async () => {
    env = makeEnv({
      deployment: { clientProjectId: null, coolifyProjectUuid: 'proj-shared', moduleId: 'mod-1' },
      deploymentModule: {
        id: 'mod-1',
        kind: 'SHARED_PROJECT',
        sharedProjectUuid: 'proj-shared',
        serverId: 'srv-2',
      },
    });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'client_project_server_mismatch',
    );
  });

  it('409 — aucun projet Coolify rattaché : correspondance non vérifiable', async () => {
    env = makeEnv({ deployment: { clientProjectId: null, coolifyProjectUuid: null } });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'client_project_unlinked',
    );
    expect(env.evidence.observe).not.toHaveBeenCalled();
  });
  // --- PREUVE VIVANTE (409) ---------------------------------------------
  it('409 — preuve HTTP_REQUIRED non satisfaite : le FQDN ne répond pas en HTTPS', async () => {
    env = makeEnv({
      observation: {
        lifecycle: 'TRANSITIONAL',
        health: 'UNKNOWN',
        proofPolicy: 'HTTP_REQUIRED',
        httpServed: false,
        detail: 'non prouvé par HTTP',
      },
    });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'proof_insufficient',
    );
    expect(env.prisma.$transaction).not.toHaveBeenCalled();
    expect(env.tx.orderStatusHistory.create).not.toHaveBeenCalled();
  });

  it('409 — preuve connecteur non satisfaite', async () => {
    env = makeEnv({
      observation: {
        lifecycle: 'RUNNING',
        health: 'UNHEALTHY',
        proofPolicy: 'CONNECTOR_REQUIRED',
        connectorProof: { label: 'preuve connecteur', satisfied: false },
      },
    });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'proof_insufficient',
    );
    expect(env.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('409 — aucune preuve possible (NO_PROOF_AVAILABLE)', async () => {
    env = makeEnv({
      observation: {
        lifecycle: 'UNKNOWN',
        health: 'UNKNOWN',
        proofPolicy: 'NO_PROOF_AVAILABLE',
        detail: 'déploiement introuvable',
      },
    });
    await expectConflict(
      env,
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      'proof_insufficient',
    );
    expect(env.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('activation — preuve HTTP_REQUIRED satisfaite : le FQDN répond en HTTPS', async () => {
    env = makeEnv({
      observation: {
        lifecycle: 'TRANSITIONAL',
        health: 'UNKNOWN',
        proofPolicy: 'HTTP_REQUIRED',
        httpServed: true,
        detail: 'prouvé par HTTP (2xx/3xx)',
      },
    });
    const result = await env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS);
    expect(result.activated).toBe(true);
    expect(result.proof).toMatchObject({ proofPolicy: 'HTTP_REQUIRED', httpServed: true });
    expect(env.tx.order.updateMany).toHaveBeenCalledTimes(1);
  });

  // --- ACTIVATION APRÈS PREUVE VALIDE -----------------------------------
  it('activation — preuve PROVIDER_SUFFICIENT : transition atomique Order+Deployment', async () => {
    const result = await env.service.confirmDeploymentProof(ORDER_ID, {
      reason: 'reprise manuelle',
      actor: ADMIN_ACTOR,
    });

    expect(result).toEqual({
      orderId: ORDER_ID,
      orderStatus: OrderStatus.ACTIVE,
      deploymentStatus: DeploymentStatus.ACTIVE,
      activated: true,
      noop: false,
      reason: undefined,
      proof: {
        lifecycle: 'RUNNING',
        health: 'HEALTHY',
        proofPolicy: 'PROVIDER_SUFFICIENT',
        httpServed: undefined,
        detail: 'running:healthy',
      },
    });

    // La preuve est RELUE côté serveur, sur l'identifiant du déploiement.
    expect(env.evidence.observe).toHaveBeenCalledTimes(1);
    expect(env.evidence.observe).toHaveBeenCalledWith(DEPLOYMENT_ID);

    // UNE transaction, deux CAS explicites, un historique.
    expect(env.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(env.tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: ORDER_ID, status: OrderStatus.PROVISIONING },
      data: { status: OrderStatus.ACTIVE },
    });
    expect(env.tx.deployment.updateMany).toHaveBeenCalledWith({
      where: { orderId: ORDER_ID, status: DeploymentStatus.DEPLOYING },
      data: { status: DeploymentStatus.ACTIVE },
    });
    expect(env.tx.orderStatusHistory.create).toHaveBeenCalledTimes(1);
    expect(env.tx.orderStatusHistory.create).toHaveBeenCalledWith({
      data: {
        orderId: ORDER_ID,
        status: OrderStatus.ACTIVE,
        note: 'Application en ligne — mise en place confirmée.',
        // GO B1 — l'historique métier porte l'identité de l'administrateur.
        actorId: ADMIN_ACTOR.sub,
        actorEmail: ADMIN_ACTOR.email,
      },
    });

    // Audit : transition, email de livraison, décision C1.
    expect(env.auditActions().sort()).toEqual([
      'order.transition',
      'provision.delivery_email',
      'provision.deployment_active',
      'provision.deployment_proof_confirmed',
    ]);
    expect(env.auditCall('provision.deployment_proof_confirmed')?.details).toMatchObject({
      adminReason: 'reprise manuelle',
      activated: true,
      noop: false,
      reason: null,
    });
  });

  // --- ACTEUR ADMIN AUTHENTIFIÉ (C1) ------------------------------------
  it('audit C1 — l\'acteur ADMIN authentifié (sub + email) est enregistré sur la décision', async () => {
    await env.service.confirmDeploymentProof(ORDER_ID, { actor: ADMIN_ACTOR });

    const confirmed = env.auditCall('provision.deployment_proof_confirmed');
    expect(confirmed).toBeDefined();
    expect(confirmed?.actorId).toBe(ADMIN_ACTOR.sub);
    expect(confirmed?.actorEmail).toBe(ADMIN_ACTOR.email);
  });

  // --- GO B1 : HISTORIQUE MÉTIER (OrderStatusHistory) ---------------------
  it('GO B1 — l\'historique ACTIVE porte l\'identité de l\'administrateur (actorId + actorEmail)', async () => {
    await env.service.confirmDeploymentProof(ORDER_ID, {
      actor: ADMIN_ACTOR,
      reason: 'reprise manuelle B1',
    });

    expect(env.tx.orderStatusHistory.create).toHaveBeenCalledTimes(1);
    expect(env.tx.orderStatusHistory.create).toHaveBeenCalledWith({
      data: {
        orderId: ORDER_ID,
        status: OrderStatus.ACTIVE,
        note: 'Application en ligne — mise en place confirmée.',
        actorId: ADMIN_ACTOR.sub,
        actorEmail: ADMIN_ACTOR.email,
      },
    });
  });

  it('GO B1 — le motif `reason` n\'est PAS ajouté à la note de l\'historique', async () => {
    await env.service.confirmDeploymentProof(ORDER_ID, {
      actor: ADMIN_ACTOR,
      reason: 'reprise manuelle B1',
    });

    expect(env.tx.orderStatusHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        note: 'Application en ligne — mise en place confirmée.',
        actorId: ADMIN_ACTOR.sub,
        actorEmail: ADMIN_ACTOR.email,
      }),
    });
    expect(env.tx.orderStatusHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        note: expect.not.stringContaining('reprise manuelle B1'),
      }),
    });
  });

  // --- GO B2 : LES TROIS TRACES POST-ACTIVATION ----------------------------
  it('GO B2 — les trois traces post-activation portent l’identité de l’administrateur', async () => {
    await env.service.confirmDeploymentProof(ORDER_ID, {
      actor: ADMIN_ACTOR,
      reason: 'reprise manuelle B2',
    });

    for (const action of [
      'provision.deployment_active',
      'order.transition',
      'provision.delivery_email',
    ]) {
      const trace = env.auditCall(action);
      expect(trace).toBeDefined();
      expect(trace?.actorId).toBe(ADMIN_ACTOR.sub);
      expect(trace?.actorEmail).toBe(ADMIN_ACTOR.email);
    }
  });

  // --- IDEMPOTENCE -------------------------------------------------------
  it('idempotence — Order déjà ACTIVE : aucun effet, aucune preuve, aucune écriture', async () => {
    env = makeEnv({
      order: {
        id: ORDER_ID,
        status: OrderStatus.ACTIVE,
        customer: { userId: 'u-1' },
        deployments: [defaultDeployment()],
      },
    });
    const result = await env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS);

    expect(result).toEqual({
      orderId: ORDER_ID,
      orderStatus: OrderStatus.ACTIVE,
      deploymentStatus: DeploymentStatus.DEPLOYING,
      activated: false,
      noop: true,
      reason: 'already_active',
      proof: null,
    });
    expect(env.evidence.observe).not.toHaveBeenCalled();
    expect(env.prisma.$transaction).not.toHaveBeenCalled();
    expect(env.auditActions()).toEqual(['provision.deployment_proof_noop']);
    expect(env.auditCall('provision.deployment_proof_noop')?.details).toMatchObject({
      reason: 'already_active',
    });
    // Le rejeu idempotent reste, lui aussi, attribué à l'administrateur.
    expect(env.auditCall('provision.deployment_proof_noop')?.actorId).toBe(ADMIN_ACTOR.sub);
    expect(env.auditCall('provision.deployment_proof_noop')?.actorEmail).toBe(ADMIN_ACTOR.email);
  });
  // --- CONCURRENCE -------------------------------------------------------
  it('concurrence — deux confirmations simultanées : une seule activation effective', async () => {
    // Mini-modèle du CAS : une seule transition peut être gagnée.
    const shared: { order: OrderStatus; deployment: DeploymentStatus } = {
      order: OrderStatus.PROVISIONING,
      deployment: DeploymentStatus.DEPLOYING,
    };
    env.tx.order.updateMany.mockImplementation(async () => {
      if (shared.order !== OrderStatus.PROVISIONING) return { count: 0 };
      shared.order = OrderStatus.ACTIVE;
      return { count: 1 };
    });
    env.tx.deployment.updateMany.mockImplementation(async () => {
      if (shared.deployment !== DeploymentStatus.DEPLOYING) return { count: 0 };
      shared.deployment = DeploymentStatus.ACTIVE;
      return { count: 1 };
    });

    const results = await Promise.allSettled([
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
      env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<
      ConfirmDeploymentProofResult
    >[];
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(fulfilled[0].value.activated).toBe(true);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);
    expect((rejected[0].reason as ConflictException).getStatus()).toBe(409);

    // UNE seule activation : un CAS gagné, un historique, un audit « confirmed ».
    expect(env.tx.orderStatusHistory.create).toHaveBeenCalledTimes(1);
    expect(
      env.auditActions().filter((a) => a === 'provision.deployment_proof_confirmed'),
    ).toHaveLength(1);
    expect(env.auditCall('provision.deployment_proof_rejected')?.details).toMatchObject({
      reason: 'activation_lost_race',
    });
    expect(shared.order).toBe(OrderStatus.ACTIVE);
  });

  // --- EFFETS SECONDAIRES (aucun provisioning / déploiement / billing) ----
  it('effets secondaires — confirmation administrative : aucun provisioning, aucun déploiement, aucun billing', async () => {
    const provisionSpy = jest.spyOn(env.service, 'provisionOrder');
    await env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS);

    // Jamais de rejeu de provisioning ni d'appel provider de déploiement.
    expect(provisionSpy).not.toHaveBeenCalled();
    expect(env.panelFactory.create).not.toHaveBeenCalled();
    expect(env.transport.createGitApp).not.toHaveBeenCalled();
    expect(env.transport.deployApp).not.toHaveBeenCalled();

    // Jamais de création de commande, de facture ou de paiement.
    expect(env.prisma.order.create).not.toHaveBeenCalled();
    expect(env.prisma.invoice.create).not.toHaveBeenCalled();
    expect(env.prisma.payment.create).not.toHaveBeenCalled();

    // La SEULE transaction ouverte est celle de l'activation.
    expect(env.prisma.$transaction).toHaveBeenCalledTimes(1);

    // Aucune trace de facturation dans l'audit : uniquement les actions C1/activation.
    expect(env.auditActions().sort()).toEqual([
      'order.transition',
      'provision.delivery_email',
      'provision.deployment_active',
      'provision.deployment_proof_confirmed',
    ]);
    expect(env.auditActions().some((a) => /invoice|payment|billing/i.test(a))).toBe(false);
  });

  // --- AUDIT BEST-EFFORT -------------------------------------------------
  it('audit best-effort — un audit en échec ne masque ni la décision ni l’activation', async () => {
    env.audit.record.mockRejectedValue(new Error('audit spool down'));
    const result = await env.service.confirmDeploymentProof(ORDER_ID, C1_OPTS);
    expect(result.activated).toBe(true);
    expect(result.noop).toBe(false);
    expect(env.tx.orderStatusHistory.create).toHaveBeenCalledTimes(1);
  });
});

describe('StoreProvisioningAdminController — route C1 (POST orders/:id/confirm-deployment)', () => {
  function makeController() {
    const provisioning = {
      confirmDeploymentProof: jest.fn(
        async (_orderId: string, _opts: ConfirmDeploymentProofOptions) => ({ orderId: ORDER_ID }),
      ),
    };
    const orderCancel = {
      cancelProvisioning: jest.fn(),
      terminateActiveService: jest.fn(),
    };
    const prisma = { order: { findUnique: jest.fn() } };
    const ctrl = new StoreProvisioningAdminController(
      provisioning as unknown as ProvisioningService,
      orderCancel as unknown as OrderCancelService,
      prisma as unknown as PrismaService,
    );
    return { ctrl, provisioning, orderCancel, prisma };
  }

  it('contrat ADMIN : contrôleur « store/admin », gardes JWT + RolesGuard, rôle ADMIN', () => {
    expect(Reflect.getMetadata('path', StoreProvisioningAdminController)).toBe('store/admin');
    const guards = (Reflect.getMetadata('__guards__', StoreProvisioningAdminController) ??
      []) as unknown[];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(RolesGuard);
    expect(Reflect.getMetadata(ROLES_KEY, StoreProvisioningAdminController)).toEqual([Role.ADMIN]);
  });

  it('route C1 : POST sur orders/:id/confirm-deployment', () => {
    const handler = StoreProvisioningAdminController.prototype.confirmDeploymentProof;
    expect(Reflect.getMetadata('path', handler)).toBe('orders/:id/confirm-deployment');
    // Nest expose la méthode HTTP via l'enum `RequestMethod` (POST = 1).
    expect(Reflect.getMetadata('method', handler)).toBe(RequestMethod.POST);
  });

  it('délègue au service : identifiant + motif + acteur ADMIN (sub ET email) transmis explicitement', async () => {
    const { ctrl, provisioning } = makeController();
    const dto = plainToInstance(ConfirmDeploymentProofDto, { reason: 'reprise manuelle' });
    const result = await ctrl.confirmDeploymentProof(ORDER_ID, dto, ADMIN_ACTOR);

    expect(provisioning.confirmDeploymentProof).toHaveBeenCalledTimes(1);
    // Vérification RÉELLE des arguments : `sub` ET `email` doivent être transmis.
    expect(provisioning.confirmDeploymentProof).toHaveBeenCalledWith(ORDER_ID, {
      reason: 'reprise manuelle',
      actor: { sub: ADMIN_ACTOR.sub, email: ADMIN_ACTOR.email },
    });
    // Le DTO seul n'est plus transmis tel quel : l'acteur y est injecté.
    const [callOrderId, callOpts] = provisioning.confirmDeploymentProof.mock.calls[0];
    expect(callOrderId).toBe(ORDER_ID);
    expect(callOpts).not.toBe(dto);
    expect(callOpts.actor).toEqual({ sub: ADMIN_ACTOR.sub, email: ADMIN_ACTOR.email });
    expect(result).toEqual({ orderId: ORDER_ID });
  });

  it('le DTO seul ne contient AUCUNE identité : l\'acteur vient de la session (pas du corps)', async () => {
    const { ctrl, provisioning } = makeController();
    const dto = plainToInstance(ConfirmDeploymentProofDto, { reason: 'reprise manuelle' });

    // Le DTO ne porte que `reason` : aucune trace d'acteur exploitable.
    expect(Object.keys(dto)).toEqual(['reason']);
    expect((dto as unknown as Record<string, unknown>).actor).toBeUndefined();

    await ctrl.confirmDeploymentProof(ORDER_ID, dto, ADMIN_ACTOR);
    const [, callOpts] = provisioning.confirmDeploymentProof.mock.calls[0];
    expect(callOpts.actor).toEqual({ sub: ADMIN_ACTOR.sub, email: ADMIN_ACTOR.email });
  });

  it('@CurrentUser() est bien déclaré sur le 3e paramètre du handler C1', () => {
    // Nest stocke les métadonnées de route sous '__routeArguments__' sur le
    // constructeur, par nom de méthode ; un décorateur de paramètre CUSTOM y
    // ajoute une entrée suffixée '__customRouteArgs__' (indice du paramètre).
    const routeArgs = Reflect.getMetadata(
      '__routeArguments__',
      StoreProvisioningAdminController,
      'confirmDeploymentProof',
    ) as Record<string, { index?: number }> | undefined;
    expect(routeArgs).toBeDefined();
    const custom = Object.entries(routeArgs ?? {}).filter(([key]) =>
      key.includes('__customRouteArgs__'),
    );
    // Un seul paramètre custom (l'acteur) : @Param et @Body sont des
    // décorateurs de route standard, pas des custom.
    expect(custom).toHaveLength(1);
    expect(custom[0][1].index).toBe(2);
  });
});

describe('ConfirmDeploymentProofDto — validation du corps de requête', () => {
  const errorsOf = async (payload: Record<string, unknown>) =>
    validate(plainToInstance(ConfirmDeploymentProofDto, payload));

  it('reason facultatif : un corps vide est valide', async () => {
    expect(await errorsOf({})).toHaveLength(0);
  });

  it('reason : null est accepté (champ facultatif)', async () => {
    expect(await errorsOf({ reason: null })).toHaveLength(0);
  });

  it('reason : une chaîne est acceptée', async () => {
    expect(await errorsOf({ reason: 'reprise manuelle' })).toHaveLength(0);
  });

  it('reason : 500 caractères sont acceptés (limite inclus)', async () => {
    expect(await errorsOf({ reason: 'x'.repeat(500) })).toHaveLength(0);
  });

  it('reason : 501 caractères sont refusés (MaxLength)', async () => {
    const errors = await errorsOf({ reason: 'x'.repeat(501) });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('reason');
    expect(errors[0].constraints).toHaveProperty('maxLength');
  });

  it('reason : un nombre est refusé (IsString)', async () => {
    const errors = await errorsOf({ reason: 42 });
    expect(errors).toHaveLength(1);
    expect(errors[0].constraints).toHaveProperty('isString');
  });

  it('aucun contournement : le DTO n’expose que `reason`', () => {
    // `reason` est une propriété d'INSTANCE (target ES2022 ⇒
    // useDefineForClassFields) : on vérifie les propriétés réellement portées
    // par l'instance — aucun booléen de contournement n'existe.
    const dto = plainToInstance(ConfirmDeploymentProofDto, { reason: 'reprise manuelle' });
    expect(Object.keys(dto)).toEqual(['reason']);
  });
});
