import { ReconcileService } from './reconcile.service';
import { RECONCILE_DEFAULT_SETTINGS } from './reconcile-settings';

// GO P5 — RÉCONCILIATEUR et domaine personnalisé :
//  - la projection du moteur reste STRICTEMENT GÉNÉRIQUE (E3.13-C1 inchangé) ;
//  - le parcours historique appelle la couture d'activation avec SES arguments
//    d'origine (un seul argument) ;
//  - une commande « domaine personnalisé » exige la preuve double : le type de
//    domaine est transmis à la couture d'activation ;
//  - une lecture de type de domaine IMPOSSIBLE ⇒ fail-closed (pas d'activation).

const NOW = new Date('2026-09-01T00:00:00.000Z');
const SETTINGS = { ...RECONCILE_DEFAULT_SETTINGS, enabled: true };

type OrderDomain = string | null | 'THROW';

function makeService(domainType: OrderDomain) {
  const candidate = {
    id: 'd1',
    orderId: 'ord1',
    reconcileAttempts: 0,
    reconcileTerminalFailures: 0,
  };
  const prisma = {
    deployment: {
      findMany: jest.fn().mockResolvedValue([candidate]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 'a1' }) },
    orderStatusHistory: { create: jest.fn().mockResolvedValue({ id: 'h1' }) },
    order: { findUnique: jest.fn() },
  };
  if (domainType === 'THROW') {
    prisma.order.findUnique.mockRejectedValue(new Error('DB indisponible'));
  } else {
    prisma.order.findUnique.mockResolvedValue(domainType ? { domainType } : null);
  }
  const evidence = {
    observe: jest.fn().mockResolvedValue({
      lifecycle: 'RUNNING',
      health: 'HEALTHY',
      proofPolicy: 'PROVIDER_SUFFICIENT',
    }),
  };
  const provisioning = {
    activateOrderAfterProof: jest.fn().mockResolvedValue({
      orderIsActive: true,
      deploymentIsActive: true,
      orderActivated: true,
      deploymentActivated: true,
      noop: false,
    }),
  };
  const settings = { getSettings: jest.fn().mockResolvedValue(SETTINGS) };
  const service = new ReconcileService(
    prisma as never,
    settings as never,
    evidence as never,
    provisioning as never,
  );
  return { service, prisma, evidence, provisioning };
}

describe('ReconcileService — domaine personnalisé (P5) et non-régression E3.13-C1', () => {
  it('la projection du moteur reste STRICTEMENT GÉNÉRIQUE (E3.13-C1)', async () => {
    const { service, prisma } = makeService('FREE_SUBDOMAIN');
    await service.scanOnce(NOW);
    expect(prisma.deployment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: {
          id: true,
          orderId: true,
          reconcileAttempts: true,
          reconcileTerminalFailures: true,
        },
      }),
    );
  });

  it('commande EXISTING_DOMAIN ⇒ le type de domaine est transmis à la couture d’activation', async () => {
    const { service, provisioning } = makeService('EXISTING_DOMAIN');
    await service.scanOnce(NOW);
    expect(provisioning.activateOrderAfterProof).toHaveBeenCalledWith('ord1', undefined, {
      domainType: 'EXISTING_DOMAIN',
    });
  });

  it('parcours historique (sous-domaine gratuit) ⇒ appel d’activation INCHANGÉ (un seul argument)', async () => {
    const { service, provisioning } = makeService('FREE_SUBDOMAIN');
    await service.scanOnce(NOW);
    expect(provisioning.activateOrderAfterProof).toHaveBeenCalledTimes(1);
    expect(provisioning.activateOrderAfterProof.mock.calls[0]).toEqual(['ord1']);
  });

  it('lecture du type de domaine IMPOSSIBLE ⇒ fail-closed (AUCUNE activation, replanification)', async () => {
    const { service, provisioning, prisma } = makeService('THROW');
    await service.scanOnce(NOW);
    expect(provisioning.activateOrderAfterProof).not.toHaveBeenCalled();
    expect(prisma.deployment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ reconcileNextAt: expect.any(Date) }),
      }),
    );
  });
});
