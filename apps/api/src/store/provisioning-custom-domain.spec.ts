import { ProvisioningService } from './provisioning.service';

// GO P3/P4/P5 — provisioning du DOMAINE PERSONNALISÉ :
//  - le FQDN EXACT du client est posé sur l'app Coolify AVANT le déploiement ;
//  - AUCUNE allocation Cloudflare (pas de sous-domaine de substitution) ;
//  - l'échec de pose du domaine est EXPLICITE (audit), jamais silencieux ;
//  - l'activation exige la preuve double (résolution A + publication).
// Aucun Coolify réel : le transport est mocké.

function makeService(withCustomDomains = true) {
  const transport = {
    createGitApp: jest.fn().mockResolvedValue({ uuid: 'app9' }),
    deployApp: jest.fn().mockResolvedValue(undefined),
    setAppDomain: jest.fn().mockResolvedValue(undefined),
    applyAppLimits: jest.fn().mockResolvedValue(undefined),
    applyNodePort: jest.fn().mockResolvedValue(undefined),
    resolveExposedPort: jest.fn().mockResolvedValue(null),
  };
  const panelFactory = { create: jest.fn(() => transport) };
  const prisma = {
    order: { findUnique: jest.fn(), update: jest.fn() },
    deployment: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'd1' }),
      update: jest.fn().mockResolvedValue({ id: 'd1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    provisioningLog: {
      create: jest.fn().mockResolvedValue({ id: 'log1' }),
      update: jest.fn().mockResolvedValue({ id: 'log1' }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    orderStatusHistory: { create: jest.fn().mockResolvedValue({ id: 'h1' }) },
    clientSubdomain: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    $transaction: jest.fn(),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const mail = { sendPlain: jest.fn().mockResolvedValue(undefined) };
  const cloudflare = {
    findActiveRootDomain: jest.fn().mockResolvedValue(null),
    allocateClientSubdomain: jest.fn(),
  };
  const deployments = { getOrCreateClientProject: jest.fn() };
  const http = { isServed: jest.fn().mockResolvedValue(false) };
  const evidence = {
    observe: jest.fn().mockResolvedValue({
      lifecycle: 'UNKNOWN',
      health: 'UNKNOWN',
      proofPolicy: 'NO_PROOF_AVAILABLE',
    }),
  };
  const customDomains = { activationBlocker: jest.fn().mockResolvedValue(null) };
  const tx = {
    order: {
      findUnique: jest.fn().mockResolvedValue({ status: 'PROVISIONING' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    deployment: {
      findFirst: jest.fn().mockResolvedValue({ status: 'DEPLOYING' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    orderStatusHistory: { create: jest.fn().mockResolvedValue({ id: 'h1' }) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  prisma.$transaction.mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));
  const service = new ProvisioningService(
    prisma as never,
    audit as never,
    { decrypt: jest.fn(() => 'tok') } as never,
    mail as never,
    cloudflare as never,
    panelFactory as never,
    deployments as never,
    http as never,
    {} as never,
    { resolveTracking: jest.fn(), operational: jest.fn().mockResolvedValue(false) } as never,
    {} as never,
    { assertOperational: jest.fn().mockResolvedValue(undefined) } as never,
    evidence as never,
    ...(withCustomDomains ? [customDomains as never] : []),
  );
  return { service, prisma, audit, cloudflare, transport, customDomains, tx };
}

const COOLIFY_SERVER = {
  id: 'srv-coolify',
  panelProvider: 'COOLIFY',
  apiBaseUrl: 'http://portal.exemple.com:8000/api/v1',
  apiTokenEnc: 'enc:coolify',
  strictTls: true,
  hostname: 'portal.exemple.com',
  coolifyProjectUuid: 'proj-1',
  coolifyServerUuid: 'srv-1',
};

function orderFixture(overrides?: { domainType?: string; domainValue?: string | null; actions?: string[] }) {
  return {
    id: 'ord1',
    status: 'PAID',
    domainType: overrides?.domainType ?? 'EXISTING_DOMAIN',
    domainValue: overrides?.domainValue ?? 'mon-site.fr',
    domainStatus: 'AWAITING_NS_PROPAGATION',
    customer: { userId: 'u1' },
    product: {
      name: 'Trend',
      status: 'ACTIVE',
      moduleParams: {
        repoUrl: 'https://github.com/exemple/app.git',
        buildPack: 'nixpacks',
      },
      pack: {
        deploymentModule: {
          kind: 'SHARED_PROJECT',
          perClientPrefix: 'client',
          sharedProjectUuid: 'proj-partage',
          server: COOLIFY_SERVER,
        },
      },
      provisionModule: {
        name: 'coolify-store',
        actions: overrides?.actions ?? ['CREATE_APP'],
      },
    },
  };
}

describe('ProvisioningService — domaine personnalisé : AUCUNE allocation Cloudflare', () => {
  it('actionConfigureDns sur EXISTING_DOMAIN ⇒ FQDN exact rappelé, ZERO allocation/sous-domaine', async () => {
    const { service, prisma, cloudflare } = makeService();
    prisma.order.findUnique.mockResolvedValue({ domainType: 'EXISTING_DOMAIN' });
    const out = await (
      service as unknown as {
        actionConfigureDns: (ctx: unknown) => Promise<{ fqdn?: string; message?: string }>;
      }
    ).actionConfigureDns({
      order: { id: 'ord1', customerName: 'Client' },
      fqdn: 'mon-site.fr',
      appUuid: 'app9',
    });
    expect(out.fqdn).toBe('mon-site.fr');
    expect(out.message).toContain('mon-site.fr');
    expect(cloudflare.allocateClientSubdomain).not.toHaveBeenCalled();
    expect(prisma.clientSubdomain.create).not.toHaveBeenCalled();
  });
});

describe('ProvisioningService — domaine personnalisé : FQDN exact posé AVANT le déploiement', () => {
  it('setAppDomain reçoit le FQDN EXACT du client, avant deployApp', async () => {
    const { service, prisma, transport } = makeService();
    prisma.order.findUnique.mockResolvedValue(orderFixture());
    await (
      service as unknown as {
        actionCreateApp: (ctx: unknown) => Promise<{ appUuid?: string }>;
      }
    ).actionCreateApp({
      order: {
        id: 'ord1',
        product: { name: 'Trend', moduleParams: { repoUrl: 'https://github.com/exemple/app.git' } },
        customer: { userId: 'u1' },
      },
      fqdn: 'mon-site.fr',
      appUuid: null,
    });
    expect(transport.setAppDomain).toHaveBeenCalledTimes(1);
    expect(transport.setAppDomain.mock.calls[0][2]).toBe('mon-site.fr');
    expect(transport.setAppDomain.mock.invocationCallOrder[0]).toBeLessThan(
      transport.deployApp.mock.invocationCallOrder[0],
    );
  });

  it('échec de pose du domaine ⇒ EXPLICITE (audit provision.app_domain_failed), jamais silencieux', async () => {
    const { service, prisma, transport, audit } = makeService();
    prisma.order.findUnique.mockResolvedValue(orderFixture());
    transport.setAppDomain.mockRejectedValueOnce(new Error('HTTP 422'));
    await (
      service as unknown as {
        actionCreateApp: (ctx: unknown) => Promise<{ appUuid?: string }>;
      }
    ).actionCreateApp({
      order: {
        id: 'ord1',
        product: { name: 'Trend', moduleParams: { repoUrl: 'https://github.com/exemple/app.git' } },
        customer: { userId: 'u1' },
      },
      fqdn: 'mon-site.fr',
      appUuid: null,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'provision.app_domain_failed',
        resourceId: 'ord1',
        details: expect.objectContaining({ ok: false, fqdn: 'mon-site.fr' }),
      }),
    );
  });
});

describe('ProvisioningService — INVARIANT de NON-SUBSTITUTION du domaine client', () => {
  it('un FQDN différent du domaine client ⇒ substitution REFUSÉE et tracée (jamais FREE_SUBDOMAIN)', async () => {
    const { service, prisma, audit } = makeService();
    // Produit SANS « create_app » : on isole l'invariant de non-substitution du
    // chemin de preuve applicative (le proof-gate C1, lui, est mesuré ailleurs).
    prisma.order.findUnique.mockResolvedValue(orderFixture({ actions: ['CONFIGURE_DNS'] }));
    // Le provider renverrait un AUTRE FQDN (bug ou sous-domaine de substitution) :
    // le service doit REFUSER et conserver le domaine choisi par le client.
    (
      service as unknown as { actionConfigureDns: (ctx: unknown) => Promise<unknown> }
    ).actionConfigureDns = jest.fn().mockResolvedValue({ fqdn: 'autre.codediali.com' });

    await service.provisionOrder('ord1');

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'provision.custom_domain_substitution_refused',
        resourceId: 'ord1',
        details: expect.objectContaining({
          kept: 'mon-site.fr',
          refused: 'autre.codediali.com',
        }),
      }),
    );
    expect(prisma.order.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ domainType: 'FREE_SUBDOMAIN' }),
      }),
    );
  });
});

describe('ProvisioningService — GARDE D’ACTIVATION (domaine personnalisé)', () => {
  it('preuve de résolution (A) absente ⇒ activation REFUSÉE (jamais ACTIVE sur le seul statut provider)', async () => {
    const { service, customDomains, audit, prisma } = makeService();
    customDomains.activationBlocker.mockResolvedValue({
      reason: 'custom_domain_dns_unverified',
    });
    const out = await service.activateOrderAfterProof('ord1', undefined, {
      domainType: 'EXISTING_DOMAIN',
    });
    expect(out.orderIsActive).toBe(false);
    expect(out.orderActivated).toBe(false);
    expect(out.reason).toBe('custom_domain_custom_domain_dns_unverified');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'provision.activation_blocked_custom_domain',
        resourceId: 'ord1',
      }),
    );
    // Aucune écriture d'activation n'a eu lieu.
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('preuve publique absente (domaine non servi) ⇒ activation REFUSÉE', async () => {
    const { service, customDomains } = makeService();
    customDomains.activationBlocker.mockResolvedValue({ reason: 'custom_domain_not_public' });
    const out = await service.activateOrderAfterProof('ord1', undefined, {
      domainType: 'EXISTING_DOMAIN',
    });
    expect(out.orderIsActive).toBe(false);
    expect(out.reason).toBe('custom_domain_custom_domain_not_public');
  });

  it('preuve DOUBLE complète ⇒ l’activation peut se poursuivre', async () => {
    const { service, customDomains } = makeService();
    customDomains.activationBlocker.mockResolvedValue(null);
    const out = await service.activateOrderAfterProof('ord1', undefined, {
      domainType: 'EXISTING_DOMAIN',
    });
    expect(customDomains.activationBlocker).toHaveBeenCalledWith('ord1');
    expect(out.orderActivated).toBe(true);
  });

  it('parcours historique (sous-domaine gratuit) ⇒ la garde n’est PAS appelée', async () => {
    const { service, customDomains } = makeService();
    await service.activateOrderAfterProof('ord1');
    expect(customDomains.activationBlocker).not.toHaveBeenCalled();
  });

  it('service de vérification ABSENT ⇒ fail-closed (custom_domain_service_unavailable)', async () => {
    const { service } = makeService(false);
    const out = await service.activateOrderAfterProof('ord1', undefined, {
      domainType: 'EXISTING_DOMAIN',
    });
    expect(out.orderIsActive).toBe(false);
    expect(out.reason).toBe('custom_domain_custom_domain_service_unavailable');
  });
});
