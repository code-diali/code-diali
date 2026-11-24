import { BadRequestException } from '@nestjs/common';
import { RATE, SaRateLimiter } from '../auth/rate-limiter';
import { StoreSubdomainController } from './store-subdomain.controller';

// Phase 4 — multi-domaines : le check public /store/subdomain/check doit résoudre la
// racine de la MÊME façon que CloudflareService.resolveEffectiveRoot (priorité
// effective/requested → défaut plateforme → intersection allowedDomainIds∩ACTIVE,
// 1=utilisée / >1=ambigüité sans choix / 0=erreur). AUCUN fallback arbitraire
// (`allowedDomainIds[0]`, premier ACTIVE). Vérifie items 18/19 + [7]/[10].
describe('StoreSubdomainController.check — Phase 4 (multi-domaines)', () => {
  const mockPrisma = {
    product: { findUnique: jest.fn() },
    domain: { findMany: jest.fn() },
    cloudflareSetting: { findFirst: jest.fn() },
  };
  const mockCloudflare = { checkSubdomainAvailability: jest.fn() };

  let controller: StoreSubdomainController;

  const dto = (over: Record<string, unknown> = {}) => ({
    productSlug: 'premium',
    subdomain: 'monapp',
    ...over,
  });

  const rule = (allowedDomainIds: string[]) => ({
    minLength: 3,
    maxLength: 40,
    rejectPattern: null,
    reservedPrefixes: [],
    allowedDomainIds,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new StoreSubdomainController(
      mockPrisma as never,
      mockCloudflare as never,
      new SaRateLimiter(),
    );
  });

  it('produit sans FreeSubdomainRule → BadRequest (pas de sous-domaine)', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({ freeSubdomainRule: null });
    await expect(controller.check('203.0.113.10', dto())).rejects.toBeInstanceOf(BadRequestException);
  });

  it('racine explicite (requestedDomainId) éligible → check sur CE domaine (#5/#18)', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({
      freeSubdomainRule: rule(['dom-a', 'dom-b']),
    });
    mockPrisma.domain.findMany.mockResolvedValue([
      { id: 'dom-a', name: 'codediali.com' },
      { id: 'dom-b', name: 'example.invalid' },
    ]);
    mockCloudflare.checkSubdomainAvailability.mockResolvedValue({
      available: true,
      fqdn: 'monapp.codediali.com',
    });
    const out = await controller.check('203.0.113.10', dto({ requestedDomainId: 'dom-a' }));
    expect(mockCloudflare.checkSubdomainAvailability).toHaveBeenCalledWith('monapp', 'dom-a');
    expect(out.available).toBe(true);
    expect(out.reason).toBeUndefined();
  });

  it('racine explicitement hors whitelist → invalid, AUCUN check, AUCUN fallback (#7)', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({
      freeSubdomainRule: rule(['dom-a']),
    });
    mockPrisma.domain.findMany.mockResolvedValue([{ id: 'dom-a', name: 'codediali.com' }]);
    const out = await controller.check('203.0.113.10', dto({ requestedDomainId: 'dom-z' }));
    expect(out).toEqual({ available: false, fqdn: 'monapp.…', reason: 'invalid' });
    expect(mockCloudflare.checkSubdomainAvailability).not.toHaveBeenCalled();
  });

  it('défaut PLATEFORME (rootDomainId éligible) → utilisé sans demander de choix (#1/#19)', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({
      freeSubdomainRule: rule(['dom-a', 'dom-b']),
    });
    mockPrisma.domain.findMany.mockResolvedValue([
      { id: 'dom-a', name: 'codediali.com' },
      { id: 'dom-b', name: 'example.invalid' },
    ]);
    mockPrisma.cloudflareSetting.findFirst.mockResolvedValue({ rootDomainId: 'dom-b' });
    mockCloudflare.checkSubdomainAvailability.mockResolvedValue({
      available: true,
      fqdn: 'monapp.example.invalid',
    });
    const out = await controller.check('203.0.113.10', dto());
    expect(mockCloudflare.checkSubdomainAvailability).toHaveBeenCalledWith('monapp', 'dom-b');
    expect(out.available).toBe(true);
  });

  it('plusieurs racines éligibles, aucun choix ni défaut → ambiguïté (invalid), jamais de pick (#10)', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({
      freeSubdomainRule: rule(['dom-a', 'dom-b']),
    });
    mockPrisma.domain.findMany.mockResolvedValue([
      { id: 'dom-a', name: 'codediali.com' },
      { id: 'dom-b', name: 'example.invalid' },
    ]);
    mockPrisma.cloudflareSetting.findFirst.mockResolvedValue({ rootDomainId: null });
    const out = await controller.check('203.0.113.10', dto());
    expect(out.available).toBe(false);
    expect(out.reason).toBe('invalid');
    expect(mockCloudflare.checkSubdomainAvailability).not.toHaveBeenCalled();
  });

  it('racine UNIQUE éligible → utilisée sans ambiguïté (le [0] est prouvé unique)', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({ freeSubdomainRule: rule(['dom-a']) });
    mockPrisma.domain.findMany.mockResolvedValue([{ id: 'dom-a', name: 'codediali.com' }]);
    mockPrisma.cloudflareSetting.findFirst.mockResolvedValue({ rootDomainId: null });
    mockCloudflare.checkSubdomainAvailability.mockResolvedValue({
      available: true,
      fqdn: 'monapp.codediali.com',
    });
    const out = await controller.check('203.0.113.10', dto());
    expect(mockCloudflare.checkSubdomainAvailability).toHaveBeenCalledWith('monapp', 'dom-a');
    expect(out.available).toBe(true);
  });

  it('aucune racine éligible → invalid (#10)', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({ freeSubdomainRule: rule(['dom-a']) });
    mockPrisma.domain.findMany.mockResolvedValue([]);
    const out = await controller.check('203.0.113.10', dto());
    expect(out.available).toBe(false);
    expect(out.reason).toBe('invalid');
    expect(mockCloudflare.checkSubdomainAvailability).not.toHaveBeenCalled();
  });

  it('allowedDomainIds=[] ⇒ toutes les racines ACTIVE (le findMany ne filtre pas par id)', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({ freeSubdomainRule: rule([]) });
    mockPrisma.domain.findMany.mockResolvedValue([{ id: 'dom-a', name: 'codediali.com' }]);
    mockCloudflare.checkSubdomainAvailability.mockResolvedValue({
      available: true,
      fqdn: 'monapp.codediali.com',
    });
    await controller.check('203.0.113.10', dto());
    const where = mockPrisma.domain.findMany.mock.calls[0][0].where;
    expect(where.id).toBeUndefined(); // pas de filtre whitelist
    expect(where.status).toBe('ACTIVE');
  });

  it('sous-domaine déjà pris derrière la racine explicite → reason taken', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({
      freeSubdomainRule: rule(['dom-a']),
    });
    mockPrisma.domain.findMany.mockResolvedValue([{ id: 'dom-a', name: 'codediali.com' }]);
    mockCloudflare.checkSubdomainAvailability.mockResolvedValue({
      available: false,
      fqdn: 'monapp.codediali.com',
    });
    const out = await controller.check('203.0.113.10', dto({ requestedDomainId: 'dom-a' }));
    expect(out).toEqual({ available: false, fqdn: 'monapp.codediali.com', reason: 'taken' });
  });

  // V1 (M10) — chaque appel public déclenche une requête LIVE Cloudflare :
  // sans throttle, un visiteur anonyme consomme le quota API et énumère.
  it('rate-limit par IP : au-delà de la limite → 429 SANS appel Cloudflare ; une autre IP n’est pas pénalisée', async () => {
    mockPrisma.product.findUnique.mockResolvedValue({ freeSubdomainRule: rule([]) });
    mockPrisma.domain.findMany.mockResolvedValue([{ id: 'dom-a', name: 'codediali.com' }]);
    mockCloudflare.checkSubdomainAvailability.mockResolvedValue({
      available: true,
      fqdn: 'monapp.codediali.com',
    });
    for (let i = 0; i < RATE.subdomainCheck.limit; i++) {
      await controller.check('198.51.100.7', dto());
    }
    await expect(controller.check('198.51.100.7', dto())).rejects.toMatchObject({
      status: 429,
    });
    // Jamais d'appel provider au-delà de la limite.
    expect(mockCloudflare.checkSubdomainAvailability).toHaveBeenCalledTimes(
      RATE.subdomainCheck.limit,
    );
    // Bucket PAR IP : un autre visiteur n'est pas pénalisé.
    await expect(controller.check('198.51.100.8', dto())).resolves.toMatchObject({
      available: true,
    });
  });
});