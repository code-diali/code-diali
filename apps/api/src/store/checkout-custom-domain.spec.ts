import { BadRequestException, ConflictException } from '@nestjs/common';
import { CheckoutService } from './checkout.service';
import { pricingQuoteKey } from './pricing-acceptance';

// GO P1 — checkout du DOMAINE PERSONNALISÉ (« mon domaine existant ») :
// le choix du client est EXCLUSIF (jamais de sous-domaine gratuit alongside),
// normalisé, réservé (unicité croisée) et PERSISTÉ tel quel
// (`domainType = EXISTING_DOMAIN`, `domainStatus = AWAITING_NS_PROPAGATION`).
// Aucune base réelle : Prisma est simulé (transaction capturée).

function makeService(customDomains?: Record<string, jest.Mock>) {
  const prisma = {
    paymentMethod: { findFirst: jest.fn() },
    user: { findUnique: jest.fn() },
    customer: { findUnique: jest.fn() },
    // A4 — lecture du catalogue produit (garde de provisionnabilité) : le mock
    // doit exposer une chaîne d'hébergement complète pour que la commande
    // soit acceptée (produit sans pack ⇒ 409 avant toute transaction).
    product: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  };
  const cloudflare = {
    checkSubdomainAvailability: jest.fn(),
    allocateClientSubdomain: jest.fn(),
    findActiveRootDomain: jest.fn(),
  };
  const custom = {
    requireValidFqdn: jest.fn((raw: string) => String(raw).trim().toLowerCase().replace(/\.$/, '')),
    checkAvailability: jest.fn().mockResolvedValue({ available: true, fqdn: 'mon-site.fr' }),
    findConflictInTx: jest.fn().mockResolvedValue(null),
    conflict: jest.fn(
      (fqdn: string) => new ConflictException(`Le domaine « ${fqdn} » est déjà réservé.`),
    ),
    messageFor: jest.fn((reason: string) => `motif:${reason}`),
    ...(customDomains ?? {}),
  };
  const service = new CheckoutService(
    prisma as never,
    { findPublicBySlug: jest.fn() } as never,
    { record: jest.fn() } as never,
    { consume: jest.fn().mockReturnValue({ allowed: true, retryAfterMs: 0 }) } as never,
    { sendPlain: jest.fn() } as never,
    {} as never,
    cloudflare as never,
    { resolveTracking: jest.fn(), operational: jest.fn().mockResolvedValue(false) } as never,
    { applyWithClient: jest.fn() } as never,
    { assertEnabled: jest.fn(), capabilities: jest.fn().mockResolvedValue({}) } as never,
    custom as never,
  );
  return { service, prisma, cloudflare, custom };
}

const PRODUCT = {
  id: 'p1',
  name: 'Trend',
  slug: 'trend',
  status: 'ACTIVE',
  packId: 'pack1',
  freeSubdomainRule: { allowedDomainIds: ['dom-a'] },
  moduleParams: {},
};

/**
 * Catalogue produit PROVISIONNABLE (A4) : la chaîne
 * pack → module de déploiement → serveur COOLIFY doit être complète, sinon le
 * checkout refuse la commande en 409 (avant toute transaction).
 */
const CATALOG = {
  packId: 'pack1',
  provisionModuleId: 'pm1',
  moduleParams: {
    repoUrl: 'https://github.com/acme/trend.git',
    branch: 'main',
    buildPack: 'static',
  },
  provisionModule: { actions: ['CREATE_APP'] },
  pack: {
    id: 'pack1',
    name: 'Starter',
    ramMb: 1024,
    cpuCores: 1,
    storageLimit: null,
    maxApps: 3,
    status: 'ACTIVE',
    deploymentModuleId: 'mod1',
    deploymentModule: {
      id: 'mod1',
      server: {
        id: 'srv1',
        panelProvider: 'COOLIFY',
        apiBaseUrl: 'https://coolify.exemple/api/v1',
        apiTokenEnc: 'enc:jeton-de-test',
      },
    },
  },
};

const resolveCustomDomain = (service: CheckoutService, product: unknown, dto: unknown) =>
  (
    service as unknown as {
      resolveCustomDomain: (p: unknown, d: unknown) => Promise<string | null>;
    }
  ).resolveCustomDomain(product, dto);

describe('CheckoutService — resolveCustomDomain (choix EXCLUSIF du client)', () => {
  it('aucun domaine personnalisé ⇒ null (parcours sous-domaine intact)', async () => {
    const { service, custom } = makeService();
    await expect(resolveCustomDomain(service, PRODUCT, {})).resolves.toBeNull();
    expect(custom.requireValidFqdn).not.toHaveBeenCalled();
  });

  it('domaine personnalisé valide ⇒ FQDN canonique renvoyé (normalisé par le service)', async () => {
    const { service, custom } = makeService();
    await expect(
      resolveCustomDomain(service, PRODUCT, { customDomain: '  Mon-Site.FR. ' }),
    ).resolves.toBe('mon-site.fr');
    expect(custom.checkAvailability).toHaveBeenCalledWith('mon-site.fr');
  });

  it('EXCLUSIVITÉ : sous-domaine gratuit + domaine personnalisé ⇒ refus (jamais de substitution)', async () => {
    const { service } = makeService();
    await expect(
      resolveCustomDomain(service, PRODUCT, { customDomain: 'mon-site.fr', subdomain: 'alpha' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('EXCLUSIVITÉ : racine CODE DIALI (requestedDomainId) + domaine personnalisé ⇒ refus', async () => {
    const { service } = makeService();
    await expect(
      resolveCustomDomain(service, PRODUCT, {
        customDomain: 'mon-site.fr',
        requestedDomainId: 'dom-a',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('domaine APPARTENANT à la plateforme ⇒ refus explicite (platform_owned)', async () => {
    const { service, custom } = makeService({
      checkAvailability: jest.fn().mockResolvedValue({
        available: false,
        fqdn: 'mon.example.test',
        reason: 'platform_owned',
      }),
    });
    await expect(
      resolveCustomDomain(service, PRODUCT, { customDomain: 'mon.example.test' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(custom.messageFor).toHaveBeenCalledWith('platform_owned');
  });

  it('domaine DÉJÀ RÉSERVÉ ⇒ 409 Conflict (aucune double réservation)', async () => {
    const { service, custom } = makeService({
      checkAvailability: jest.fn().mockResolvedValue({
        available: false,
        fqdn: 'mon-site.fr',
        reason: 'reserved',
      }),
    });
    await expect(
      resolveCustomDomain(service, PRODUCT, { customDomain: 'mon-site.fr' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(custom.conflict).toHaveBeenCalledWith('mon-site.fr');
  });

  it('produit qui N’accepte pas le domaine personnalisé ⇒ refus', async () => {
    const { service } = makeService();
    const productWithout = { id: 'p2', name: 'Blog', status: 'ACTIVE', moduleParams: {} };
    await expect(
      resolveCustomDomain(service, productWithout, { customDomain: 'mon-site.fr' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('FQDN invalide ⇒ refus BadRequest propagé (validation stricte)', async () => {
    const { service } = makeService({
      requireValidFqdn: jest.fn(() => {
        throw new BadRequestException('Domaine invalide.');
      }),
    });
    await expect(
      resolveCustomDomain(service, PRODUCT, { customDomain: 'https://mon-site.fr' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('CheckoutService — idempotencyKey inclut le domaine personnalisé', () => {
  const key = (
    service: CheckoutService,
    customDomain: string | null,
    subdomain: string | null = null,
  ): string =>
    (
      service as unknown as {
        idempotencyKey: (
          d: unknown,
          m: string,
          a: number,
          e: string,
          s: string | null,
          r: string | null,
          c: string | null,
        ) => string;
      }
    ).idempotencyKey(
      { productSlug: 'trend' },
      'pm1',
      4900,
      'client@example.com',
      subdomain,
      null,
      customDomain,
    );

  it('deux domaines différents ⇒ deux clés différentes (deux intentions)', () => {
    const { service } = makeService();
    expect(key(service, 'mon-site.fr')).not.toBe(key(service, 'autre-site.fr'));
  });

  it('même domaine ⇒ même clé (rejeu d’intention)', () => {
    const { service } = makeService();
    expect(key(service, 'mon-site.fr')).toBe(key(service, 'mon-site.fr'));
  });

  it('domaine personnalisé vs sous-domaine ⇒ clés différentes', () => {
    const { service } = makeService();
    expect(key(service, 'mon-site.fr')).not.toBe(key(service, null, 'alpha'));
  });

  it('parcours historique sans domaine ⇒ charge inchangée (compatibilité)', () => {
    const { service } = makeService();
    expect(key(service, null)).toBe(key(service, null));
  });
});

/**
 * GO P1 — PERSISTANCE : le domaine personnalisé choisi par le client est
 * FIGÉ sur la commande (`domainType = EXISTING_DOMAIN`, `domainValue = FQDN
 * exact`, `domainStatus = AWAITING_NS_PROPAGATION`) et AUCUNE allocation
 * Cloudflare / aucun sous-domaine de substitution n'est déclenché.
 */
describe('CheckoutService — checkoutGuest avec domaine personnalisé (persistance)', () => {
  const FIXED_CONDITIONS = { productSlug: 'trend', options: [], addonIds: [] };

  function harness() {
    const { service, prisma, cloudflare, custom } = makeService();
    const products = { findPublicBySlug: jest.fn().mockResolvedValue(PRODUCT) };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s = service as any;
    s.products = products;
    s.billingCurrency = jest.fn().mockResolvedValue('EUR');
    s.buildPricing = jest.fn().mockReturnValue({
      lines: [],
      amountHtCents: 1000,
      taxAmountCents: 200,
      amountTtcCents: 1200,
      taxRatePercent: 20,
    });
    s.quoteConditions = jest.fn(() => FIXED_CONDITIONS);
    s.resolveIntention = jest.fn().mockResolvedValue({ replay: false, chainFrom: null });
    s.claimInvoiceSequence = jest.fn().mockResolvedValue({
      invoiceNumber: 'INV-2026-0001',
      currency: 'EUR',
      billing: {
        companyName: 'Code Diali',
        companyAddress: '1 rue',
        companyTaxId: 'FR000',
        companyEmail: 'contact@example.invalid',
        legalMentionsSnapshot: [],
        invoiceDueDays: 14,
      },
    });
    s.traceAudit = jest.fn().mockResolvedValue(undefined);
    s.sendPostCheckoutEmail = jest.fn().mockResolvedValue(undefined);
    s.transferLinesFromConfig = jest.fn().mockReturnValue(undefined);

    prisma.paymentMethod.findFirst.mockResolvedValue({
      id: 'pm1',
      name: 'Virement bancaire',
      type: 'BANK_TRANSFER',
      feeType: 'NONE',
      feePercent: null,
      feeFixedCents: null,
      // CHANTIER C — virement RÉELLEMENT utilisable (coordonnées saisies) :
      // le gate serveur refuse un virement sans coordonnées (il n'est pas
      // proposé au client) ; ce test porte sur la PERSISTANCE du domaine, il
      // doit donc passer par un moyen proposé.
      config: {
        beneficiary: 'CODE DIALI',
        bankName: 'Banque de test',
        iban: 'FR00 0000 0000 0000 0000 0000 000',
      },
    });
    prisma.product.findUnique.mockResolvedValue(CATALOG);
    prisma.user.findUnique.mockResolvedValue(null);

    const tx = {
      user: { create: jest.fn().mockResolvedValue({ id: 'u1' }) },
      customer: { create: jest.fn().mockResolvedValue({ id: 'c1' }) },
      order: {
        create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'ord1',
          ...data,
        })),
      },
      invoice: { create: jest.fn().mockResolvedValue({ id: 'inv1' }) },
      orderStatusHistory: { create: jest.fn().mockResolvedValue({ id: 'h1' }) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    prisma.$transaction.mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));

    const acceptedQuoteKey = pricingQuoteKey(
      FIXED_CONDITIONS as unknown as Parameters<typeof pricingQuoteKey>[0],
    );
    const dto = {
      productSlug: 'trend',
      name: 'Client Test',
      email: 'client@example.com',
      termsAccepted: true,
      paymentMethodId: 'pm1',
      customDomain: '  Mon-Site.FR. ',
      options: [],
      addonIds: [],
      acceptedTotalTtcCents: 1200,
      acceptedCurrency: 'EUR',
      acceptedPaymentMethodId: 'pm1',
      acceptedQuoteKey,
    };
    return { service, prisma, cloudflare, custom, tx, dto };
  }

  it('le FQDN exact du client est PERSISTÉ (EXISTING_DOMAIN / AWAITING_NS_PROPAGATION)', async () => {
    const { service, tx, cloudflare, custom, dto } = harness();
    const out = await service.checkoutGuest({ ...dto });
    expect(out.orderId).toBe('ord1');
    expect(tx.order.create).toHaveBeenCalledTimes(1);
    const data = tx.order.create.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.domainType).toBe('EXISTING_DOMAIN');
    expect(data.domainValue).toBe('mon-site.fr');
    expect(data.domainStatus).toBe('AWAITING_NS_PROPAGATION');
    expect(data.requestedSubdomain).toBeNull();
    expect(data.requestedDomainId).toBeNull();
    // AUCUNE allocation Cloudflare, AUCUNE vérification de sous-domaine gratuit.
    expect(cloudflare.allocateClientSubdomain).not.toHaveBeenCalled();
    expect(cloudflare.checkSubdomainAvailability).not.toHaveBeenCalled();
    expect(custom.findConflictInTx).toHaveBeenCalledWith(tx, 'mon-site.fr');
  });

  it('un verrou consultatif indexé sur le FQDN est pris SOUS transaction', async () => {
    const { service, tx, dto } = harness();
    await service.checkoutGuest({ ...dto });
    expect(tx.$queryRaw).toHaveBeenCalled();
    const sql = (tx.$queryRaw.mock.calls[0][0] as string[]).join(' ');
    expect(sql).toContain('pg_advisory_xact_lock');
  });

  /**
   * CONCURRENCE — deux checkouts SIMULTANÉS sur le MÊME FQDN : le verrou
   * consultatif PostgreSQL (porté par la transaction) sérialise les deux
   * écritures ; le recheck applicatif voit alors la réservation du premier ⇒
   * un seul gagnant, l'autre reçoit 409 (JAMAIS deux commandes sur le même
   * domaine). La sérialisation est SIMULÉE (mutex en mémoire) : aucun serveur
   * PostgreSQL n'est touché par ce test.
   */
  it('CONCURRENCE : deux checkouts sur le MÊME FQDN ⇒ un seul gagnant, l’autre 409', async () => {
    const h = harness();
    const orders: Array<{ id: string; domainValue: string | null }> = [];
    h.tx.order.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: `ord${orders.length + 1}`,
        domainValue: (data.domainValue as string | null) ?? null,
      };
      orders.push(row);
      return { ...row, ...data };
    });
    h.custom.findConflictInTx.mockImplementation(async () => {
      const existing = orders.find((o) => o.domainValue === 'mon-site.fr');
      return existing ? existing.id : null;
    });
    let lock: Promise<void> = Promise.resolve();
    h.prisma.$transaction.mockImplementation(async (cb: (t: unknown) => Promise<unknown>) => {
      const previous = lock;
      let release: () => void = () => undefined;
      lock = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        return await cb(h.tx);
      } finally {
        release();
      }
    });

    const results = await Promise.allSettled([
      h.service.checkoutGuest({ ...h.dto }),
      h.service.checkoutGuest({ ...h.dto }),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
    expect(orders).toHaveLength(1);
  });
});
