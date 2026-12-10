import { BadRequestException, ConflictException } from '@nestjs/common';
import { CheckoutService } from './checkout.service';
import { pricingQuoteKey } from './pricing-acceptance';

// Bloc C — régression prod (2026-09-14) : la clé d'idempotence DOIT inclure le
// sous-domaine demandé. Sans lui, re-commander le MÊME produit avec un sous-domaine
// DIFFÉRENT (même montant/options) produisait la MÊME clé → replay de l'ancienne
// commande, sans jamais provisionner la nouvelle app. Deux sous-domaines = deux
// commandes distinctes.
//
// Ces tests visent la méthode privée idempotencyKey (fonction pure de hachage) :
// pas de réseau, pas de Prisma réel. Les dépendances sont des mocks vides.
describe('CheckoutService — idempotencyKey inclut le sous-domaine', () => {
  const mockPrisma = {};
  const mockProducts = {};
  const mockAudit = {};
  const mockLimiter = {};
  const mockMail = {};
  const mockProvisioning = {};
  const mockCloudflare = {};

  let service: CheckoutService;

  const key = (
    dto: { productSlug: string },
    methodId: string,
    amountTtcCents: number,
    billingEmail: string,
    subdomain: string | null,
    rootDomainId?: string | null,
  ): string =>
    (service as unknown as {
      idempotencyKey: (
        d: typeof dto,
        m: string,
        a: number,
        e: string,
        s: string | null,
        r: string | null,
      ) => string;
    }).idempotencyKey(dto, methodId, amountTtcCents, billingEmail, subdomain, rootDomainId ?? null);

  const base = { productSlug: 'deploy-github-app' };

  beforeEach(() => {
    service = new CheckoutService(
      mockPrisma as never,
      mockProducts as never,
      mockAudit as never,
      mockLimiter as never,
      mockMail as never,
      mockProvisioning as never,
      mockCloudflare as never,
      { resolveTracking: jest.fn(), operational: jest.fn().mockResolvedValue(false) } as never,
      { applyWithClient: jest.fn() } as never,
      { assertEnabled: jest.fn(), capabilities: jest.fn() } as never,
      { requireValidFqdn: jest.fn(), checkAvailability: jest.fn(), findConflictInTx: jest.fn(), conflict: jest.fn(), messageFor: jest.fn() } as never,
    );
  });

  it('deux configurations identiques SAUF sous-domaine ⇒ clés différentes (pas de replay)', () => {
    const k1 = key(base, 'pm1', 4900, 'Code Diali@example.com', 'alpha');
    const k2 = key(base, 'pm1', 4900, 'Code Diali@example.com', 'beta');
    expect(k1).not.toEqual(k2);
  });

  it('deux configurations IDENTIQUES (même sous-domaine) ⇒ MÊME clé', () => {
    const k1 = key(base, 'pm1', 4900, 'Code Diali@example.com', 'alpha');
    const k2 = key(base, 'pm1', 4900, 'Code Diali@example.com', 'alpha');
    expect(k1).toEqual(k2);
  });

  it('le passage d’un sous-domaine (vs null) ⇒ clé différente', () => {
    const kNull = key(base, 'pm1', 4900, 'Code Diali@example.com', null);
    const kSome = key(base, 'pm1', 4900, 'Code Diali@example.com', 'alpha');
    expect(kNull).not.toEqual(kSome);
  });

  it('produits sans sous-domaine : null ⇒ payload inchangé (compatibilité)', () => {
    // Deux configs sans sous-domaine, tout le reste identique ⇒ MÊME clé (replay
    // inchangé pour les produits sans sous-domaine, comportement historique).
    const k1 = key(base, 'pm1', 4900, 'Code Diali@example.com', null);
    const k2 = key(base, 'pm1', 4900, 'Code Diali@example.com', null);
    expect(k1).toEqual(k2);
  });

  it('Phase 4 — même sous-domaine, racine DIFFÉRENTE ⇒ clés différentes', () => {
    const k1 = key(base, 'pm1', 4900, 'Code Diali@example.com', 'alpha', 'dom1');
    const k2 = key(base, 'pm1', 4900, 'Code Diali@example.com', 'alpha', 'dom2');
    expect(k1).not.toEqual(k2);
  });

  it('Phase 4 — config identique y compris racine ⇒ MÊME clé', () => {
    const k1 = key(base, 'pm1', 4900, 'Code Diali@example.com', 'alpha', 'dom1');
    const k2 = key(base, 'pm1', 4900, 'Code Diali@example.com', 'alpha', 'dom1');
    expect(k1).toEqual(k2);
  });
});
// PHASE D + A4/A6 — CONTRAT DE PROVISIONNABILITÉ : un produit dont la méthode
// crée une application (CREATE_APP) a besoin (a) d'une chaîne d'hébergement
// complète (pack → module de déploiement → serveur COOLIFY) et (b) d'une URL de
// dépôt. Sinon la commande serait payée puis resterait PROVISIONNING : le refus
// intervient donc AVANT la transaction (aucune commande, aucun paiement, aucune
// réservation).
//
// A6 — TEST D'INTÉGRATION : le refus est observé via la MÉTHODE PUBLIQUE
// `checkoutGuest` (plus aucun cast sur une méthode privée) et dans les DEUX
// modes C3 (ON et OFF).
describe('CheckoutService — contrat de provisionnabilité (intégration C3 ON/OFF)', () => {
  const mockPrisma = {
    paymentMethod: { findFirst: jest.fn() },
    billingSetting: { findFirst: jest.fn() },
    order: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
    product: { findUnique: jest.fn() },
    user: { findUnique: jest.fn(), create: jest.fn() },
    customer: { create: jest.fn(), findUnique: jest.fn() },
    invoice: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  const mockProducts = { findPublicBySlug: jest.fn() };
  const mockAudit = {};
  const mockLimiter = { consume: jest.fn() };
  const mockMail = {};
  const mockProvisioning = {};
  const mockCloudflare = {};
  const mockWallet = { applyWithClient: jest.fn() };
  const mockC3 = { resolveTracking: jest.fn(), operational: jest.fn() };

  let service: CheckoutService;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.HOSTING_C3_ENABLED;
    mockPrisma.paymentMethod.findFirst.mockResolvedValue({
      id: 'pm-virement',
      name: 'Virement bancaire',
      type: 'BANK_TRANSFER',
      feeType: 'NONE',
      feePercent: null,
      feeFixedCents: null,
      // CHANTIER C — un virement RÉELLEMENT utilisable (coordonnées saisies) :
      // le gate serveur refuse désormais un virement SANS coordonnées (il n'est
      // pas proposé au client), donc le contrat de provisionnabilité testé ici
      // doit être atteint avec un moyen PROPOSÉ. Le refus du virement non
      // configuré est couvert par le test dédié à la fin de ce bloc.
      config: {
        beneficiary: 'CODE DIALI',
        bankName: 'Banque de test',
        iban: 'FR00 0000 0000 0000 0000 0000 000',
      },
    });
    mockPrisma.billingSetting.findFirst.mockResolvedValue({ currency: 'USD' });
    mockPrisma.order.findMany.mockResolvedValue([]);
    mockPrisma.order.findUnique.mockResolvedValue(null);
    mockPrisma.product.findUnique.mockResolvedValue(null);
    mockPrisma.user.findUnique.mockResolvedValue(null);
    mockPrisma.customer.findUnique.mockResolvedValue(null);
    mockLimiter.consume.mockReturnValue({ allowed: true, retryAfterMs: 0 });
    mockC3.operational.mockResolvedValue(true);
    // SENTINELLE : la transaction ne doit JAMAIS être atteinte dans un cas de
    // refus (preuve que le garde est AVANT la transaction) ; atteinte dans le
    // cas nominal (preuve que le garde laisse passer un produit provisionnable).
    mockPrisma.$transaction.mockRejectedValue(new Error('TX-SENTINELLE'));
    service = new CheckoutService(
      mockPrisma as never,
      mockProducts as never,
      mockAudit as never,
      mockLimiter as never,
      mockMail as never,
      mockProvisioning as never,
      mockCloudflare as never,
      mockC3 as never,
      mockWallet as never,
      { assertEnabled: jest.fn(), capabilities: jest.fn().mockResolvedValue({ walletPaymentEnabled: false }) } as never,
      { requireValidFqdn: jest.fn(), checkAvailability: jest.fn(), findConflictInTx: jest.fn(), conflict: jest.fn(), messageFor: jest.fn() } as never,
    );
  });

  const serveur = {
    id: 'srv-1',
    panelProvider: 'COOLIFY',
    apiBaseUrl: 'https://coolify.exemple/api/v1',
    apiTokenEnc: 'enc:jeton-de-test',
  };
  const packComplet = {
    id: 'pack-1',
    name: 'Starter',
    ramMb: 256,
    cpuCores: 0.5,
    storageLimit: null,
    maxApps: 1,
    status: 'ACTIVE',
    deploymentModuleId: 'mod-b',
    deploymentModule: { id: 'mod-b', server: serveur },
  };
  const produit = (packId: string | null) => ({
    id: 'prod-1',
    slug: 'plan-test',
    name: 'Plan de test',
    priceHtCents: 4900,
    promoPriceHtCents: null,
    taxRate: { ratePercent: 0 },
    options: [],
    addons: [],
    installationFeeCents: 0,
    packId,
    provisionModuleId: 'pm-github',
    billingCycle: 'MONTHLY',
    freeSubdomainRule: null,
  });
  const dto = () => ({
    productSlug: 'plan-test',
    name: 'Client Test',
    email: 'client.test@example.invalid',
    phone: '+33600000000',
    termsAccepted: true,
    paymentMethodId: 'pm-virement',
    acceptedTotalTtcCents: 4900,
    acceptedCurrency: 'USD',
    acceptedPaymentMethodId: 'pm-virement',
    // Empreinte du devis calculée comme le serveur la calcule (produit simple :
    // pas d'option, pas d'add-on, pas de remise, taxe 0 %, frais de moyen 0).
    acceptedQuoteKey: pricingQuoteKey({
      productSlug: 'plan-test',
      options: [],
      addonIds: [],
      paymentMethodId: 'pm-virement',
      feeType: 'NONE',
      feePercent: null,
      feeFixedCents: null,
      currency: 'USD',
      activePriceHtCents: 4900,
      promoPriceHtCents: null,
      taxRatePercent: 0,
      installationFeeCents: 0,
      amountHtCents: 4900,
      taxAmountCents: 0,
      amountTtcCents: 4900,
    }),
  });
  const catalogue = (over: Record<string, unknown> = {}) => ({
    packId: null,
    provisionModuleId: 'pm-github',
    moduleParams: { repoUrl: 'https://github.com/example-org/guide.git' },
    provisionModule: { actions: ['CREATE_APP', 'CONFIGURE_DNS', 'GENERATE_SSL'] },
    pack: null,
    ...over,
  });
  /** Aucune écriture métier ne doit avoir eu lieu (ni commande, ni paiement). */
  const aucuneEcriture = () => {
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(mockPrisma.order.create).not.toHaveBeenCalled();
    expect(mockPrisma.invoice.create).not.toHaveBeenCalled();
    expect(mockPrisma.user.create).not.toHaveBeenCalled();
    expect(mockPrisma.customer.create).not.toHaveBeenCalled();
    expect(mockWallet.applyWithClient).not.toHaveBeenCalled();
  };

  /**
   * A6 — le refus est observé comme une RÉPONSE HTTP : la ConflictException
   * NestJS correspond au statut 409. L'assertion porte sur le STATUT (et non
   * seulement sur la classe d'exception) : c'est le comportement observable par
   * le client qui est vérifié ici.
   */
  const expect409 = async (run: Promise<unknown>) => {
    const error = await run.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getStatus()).toBe(409);
  };

  it('C3 OFF — produit SANS pack alors que la méthode crée une application ⇒ 409 (A4)', async () => {
    mockProducts.findPublicBySlug.mockResolvedValue(produit(null));
    mockPrisma.product.findUnique.mockResolvedValue(catalogue());

    await expect409(service.checkoutGuest(dto(), '1.2.3.4'));
    aucuneEcriture();
  });

  it("C3 OFF — chaîne d'hébergement incomplète (pack sans serveur) ⇒ 409", async () => {
    mockProducts.findPublicBySlug.mockResolvedValue(produit('pack-1'));
    mockPrisma.product.findUnique.mockResolvedValue(
      catalogue({
        packId: 'pack-1',
        pack: { ...packComplet, deploymentModule: { id: 'mod-b', server: null } },
      }),
    );

    await expect409(service.checkoutGuest(dto(), '1.2.3.4'));
    aucuneEcriture();
  });

  it('C3 OFF — chaîne complète MAIS dépôt absent ⇒ 409 (contrat de dépôt)', async () => {
    mockProducts.findPublicBySlug.mockResolvedValue(produit('pack-1'));
    mockPrisma.product.findUnique.mockResolvedValue(
      catalogue({ packId: 'pack-1', pack: packComplet, moduleParams: {} }),
    );

    await expect409(service.checkoutGuest(dto(), '1.2.3.4'));
    aucuneEcriture();
  });

  it('C3 OFF — dépôt NON EXPLOITABLE (protocole non http(s)) ⇒ 409 (cohérence avec le diagnostic catalogue)', async () => {
    // Même validateur que l'administration : une URL non vide mais inexploitable
    // est un produit `broken` au diagnostic — le checkout ne doit pas l'accepter.
    mockProducts.findPublicBySlug.mockResolvedValue(produit('pack-1'));
    mockPrisma.product.findUnique.mockResolvedValue(
      catalogue({
        packId: 'pack-1',
        pack: packComplet,
        moduleParams: { repoUrl: 'git@github.com:exemple-org/guide.git' },
      }),
    );

    await expect409(service.checkoutGuest(dto(), '1.2.3.4'));
    aucuneEcriture();
  });

  it('C3 OFF — produit provisionnable ⇒ le garde laisse passer (transaction atteinte)', async () => {
    mockProducts.findPublicBySlug.mockResolvedValue(produit('pack-1'));
    mockPrisma.product.findUnique.mockResolvedValue(
      catalogue({ packId: 'pack-1', pack: packComplet }),
    );

    await expect(service.checkoutGuest(dto(), '1.2.3.4')).rejects.toThrow('TX-SENTINELLE');
    expect(mockPrisma.$transaction).toHaveBeenCalled();
  });

  it('C3 ON — produit SANS pack ⇒ 409 (fail-closed), aucune écriture', async () => {
    process.env.HOSTING_C3_ENABLED = 'true';
    mockProducts.findPublicBySlug.mockResolvedValue(produit(null));
    mockPrisma.product.findUnique.mockResolvedValue(catalogue());

    await expect409(service.checkoutGuest(dto(), '1.2.3.4'));
    aucuneEcriture();
  });

  it('C3 ON — dépôt NON EXPLOITABLE ⇒ 409, aucune écriture', async () => {
    process.env.HOSTING_C3_ENABLED = 'true';
    mockProducts.findPublicBySlug.mockResolvedValue(produit('pack-1'));
    mockPrisma.product.findUnique.mockResolvedValue(
      catalogue({
        packId: 'pack-1',
        pack: packComplet,
        moduleParams: { repoUrl: 'ftp://exemple.test/guide.git' },
      }),
    );

    await expect409(service.checkoutGuest(dto(), '1.2.3.4'));
    aucuneEcriture();
  });

  it('C3 ON — produit provisionnable ⇒ le garde laisse passer (transaction atteinte)', async () => {
    process.env.HOSTING_C3_ENABLED = 'true';
    mockProducts.findPublicBySlug.mockResolvedValue(produit('pack-1'));
    mockPrisma.product.findUnique.mockResolvedValue(
      catalogue({ packId: 'pack-1', pack: packComplet }),
    );

    await expect(service.checkoutGuest(dto(), '1.2.3.4')).rejects.toThrow('TX-SENTINELLE');
    expect(mockPrisma.$transaction).toHaveBeenCalled();
  });

  // CHANTIER C — un virement bancaire SANS coordonnées saisies n'est PAS
  // proposé au client (liste publique des moyens) : le gate serveur refuse
  // donc la commande AVANT toute écriture (aucune commande, aucun paiement,
  // aucun moyen de règlement ouvert).
  it('CHANTIER C — virement SANS coordonnées bancaires ⇒ 400, aucune écriture', async () => {
    mockPrisma.paymentMethod.findFirst.mockResolvedValue({
      id: 'pm-virement',
      name: 'Virement bancaire',
      type: 'BANK_TRANSFER',
      feeType: 'NONE',
      feePercent: null,
      feeFixedCents: null,
      config: null,
    });
    mockProducts.findPublicBySlug.mockResolvedValue(produit('pack-1'));
    mockPrisma.product.findUnique.mockResolvedValue(
      catalogue({ packId: 'pack-1', pack: packComplet }),
    );

    const error = await service.checkoutGuest(dto(), '1.2.3.4').then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getStatus()).toBe(400);
    aucuneEcriture();
  });
});

// Phase 4 — multi-domaines : `resolveSubdomainAndRoot` (choix de la racine au checkout).
// Le checkout sélectionne la racine des sous-domaines en alignant CloudflareService.
//resolveEffectiveRoot : requestedDomainId éligible → persisté ; sinon défaut
// plateforme / racine unique / ambiguïté. `requestedDomainId` ressortant sera persisté
// sur l'Order (item 12) et entre dans la clé d'idempotence (tests ci-dessus).
describe('CheckoutService — resolveSubdomainAndRoot (Phase 4, choix racine)', () => {
  const mockPrisma = {
    domain: { findMany: jest.fn() },
    cloudflareSetting: { findFirst: jest.fn() },
    paymentMethod: { findFirst: jest.fn() },
    order: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    customer: { findUnique: jest.fn() },
  };
  const mockProducts = {};
  const mockAudit = {};
  const mockLimiter = {};
  const mockMail = {};
  const mockProvisioning = {};
  const mockCloudflare = { checkSubdomainAvailability: jest.fn() };

  let service: CheckoutService;

  const product = (allowedDomainIds: string[]) => ({
    id: 'p1',
    slug: 'premium',
    freeSubdomainRule: {
      id: 'r1',
      allowedDomainIds,
      minLength: 3,
      maxLength: 40,
      rejectPattern: null,
    },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service = new CheckoutService(
      mockPrisma as never,
      mockProducts as never,
      mockAudit as never,
      mockLimiter as never,
      mockMail as never,
      mockProvisioning as never,
      mockCloudflare as never,
      { resolveTracking: jest.fn(), operational: jest.fn().mockResolvedValue(false) } as never,
      { applyWithClient: jest.fn() } as never,
      { assertEnabled: jest.fn(), capabilities: jest.fn() } as never,
      { requireValidFqdn: jest.fn(), checkAvailability: jest.fn(), findConflictInTx: jest.fn(), conflict: jest.fn(), messageFor: jest.fn() } as never,
    );
  });

  const resolve = (p: unknown, dto: unknown) =>
    (
      service as unknown as {
        resolveSubdomainAndRoot: (p: unknown, d: unknown) => Promise<{
          requestedSubdomain: string | null;
          requestedDomainId: string | null;
        }>;
      }
    ).resolveSubdomainAndRoot(p, dto);

  it('produit sans FreeSubdomainRule → rien (requestedSubdomain null, requestedDomainId null)', async () => {
    await expect(resolve({ id: 'p0' }, {})).resolves.toEqual({
      requestedSubdomain: null,
      requestedDomainId: null,
    });
  });

  it('choix racine (requestedDomainId) éligible → CE requestedDomainId ressort pour la persistence (item 12)', async () => {
    mockPrisma.domain.findMany.mockResolvedValue([
      { id: 'dom-a', name: 'example.test' },
      { id: 'dom-b', name: 'example.invalid' },
    ]);
    mockCloudflare.checkSubdomainAvailability.mockResolvedValue({
      available: true,
      fqdn: 'monapp.example.test',
    });
    const out = await resolve(product(['dom-a', 'dom-b']), {
      requestedDomainId: 'dom-a',
      subdomain: 'monapp',
    });
    expect(out).toEqual({ requestedSubdomain: 'monapp', requestedDomainId: 'dom-a' });
    expect(mockCloudflare.checkSubdomainAvailability).toHaveBeenCalledWith('monapp', 'dom-a');
  });

  it('racine UNIQUE éligible sans choix → requestedDomainId null (le provisioning figera ; défaut non arbitraire)', async () => {
    mockPrisma.domain.findMany.mockResolvedValue([{ id: 'dom-a', name: 'example.test' }]);
    mockCloudflare.checkSubdomainAvailability.mockResolvedValue({
      available: true,
      fqdn: 'monapp.example.test',
    });
    const out = await resolve(product(['dom-a']), { subdomain: 'monapp' });
    expect(out.requestedDomainId).toBeNull();
    expect(out.requestedSubdomain).toBe('monapp');
  });

  it('choix racine hors éligibles → rejet BadRequest (#7), jamais de fallback', async () => {
    mockPrisma.domain.findMany.mockResolvedValue([{ id: 'dom-a', name: 'example.test' }]);
    await expect(resolve(product(['dom-a']), { requestedDomainId: 'dom-z', subdomain: 'monapp' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('plusieurs éligibles, aucun choix, pas de défaut plateforme → ambiguïté (BadRequest, #10)', async () => {
    mockPrisma.domain.findMany.mockResolvedValue([
      { id: 'dom-a', name: 'example.test' },
      { id: 'dom-b', name: 'example.invalid' },
    ]);
    mockPrisma.cloudflareSetting.findFirst.mockResolvedValue({ rootDomainId: null });
    await expect(resolve(product(['dom-a', 'dom-b']), { subdomain: 'monapp' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('défaut PLATEFORME (rootDomainId éligible) → requestedDomainId reste null, sous-domaine vérifié sous cette racine', async () => {
    mockPrisma.domain.findMany.mockResolvedValue([
      { id: 'dom-a', name: 'example.test' },
      { id: 'dom-b', name: 'example.invalid' },
    ]);
    mockPrisma.cloudflareSetting.findFirst.mockResolvedValue({ rootDomainId: 'dom-b' });
    mockCloudflare.checkSubdomainAvailability.mockResolvedValue({
      available: true,
      fqdn: 'monapp.example.invalid',
    });
    const out = await resolve(product(['dom-a', 'dom-b']), { subdomain: 'monapp' });
    expect(out.requestedDomainId).toBeNull();
    expect(mockCloudflare.checkSubdomainAvailability).toHaveBeenCalledWith('monapp', 'dom-b');
  });
});
