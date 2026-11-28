import {
  classifyCatalogProduct,
  summarizeCatalogLinkage,
  type CatalogLinkageResult,
  type CatalogProductSnapshot,
} from './catalog-linkage';

const server = {
  panelProvider: 'COOLIFY',
  apiBaseUrl: 'https://coolify.exemple/api/v1',
  apiTokenEnc: 'enc:jeton',
};

/** Produit complet : chaîne Product→Pack→Module→Server + dépôt configuré. */
const produitComplet: CatalogProductSnapshot = {
  name: 'Produit de démonstration',
  moduleParams: { repoUrl: 'https://github.com/example-org/guide.git' },
  pack: { name: 'Starter', deploymentModule: { server } },
  category: { recommendedPack: { id: 'pack-1' } },
  provisionModule: { actions: ['CREATE_APP', 'CONFIGURE_DNS'] },
};

describe('catalog-linkage — contrat de dépôt par produit', () => {
  it('produit complet avec dépôt ⇒ ok', () => {
    const r = classifyCatalogProduct(produitComplet);
    expect(r.status).toBe('ok');
    expect(r.repoRequired).toBe(true);
    expect(r.repoConfigured).toBe(true);
  });

  it('méthode SANS CREATE_APP ⇒ dépôt NON exigé : l’absence est légitime (ok)', () => {
    const r = classifyCatalogProduct({
      ...produitComplet,
      moduleParams: {},
      provisionModule: { actions: ['CONFIGURE_DNS'] },
    });
    expect(r.status).toBe('ok');
    expect(r.repoRequired).toBe(false);
    expect(r.repoConfigured).toBe(false);
  });

  it('CREATE_APP sans dépôt ⇒ pending (non provisionnable) — PAS « corrompu »', () => {
    const r = classifyCatalogProduct({ ...produitComplet, moduleParams: {} });
    expect(r.status).toBe('pending');
    expect(r.reason).toMatch(/NON PROVISIONNABLE/i);
    expect(r.reason).not.toMatch(/CORROMPU/i);
    expect(r.hints.join(' ')).toMatch(/DEFAULT_REPO_URL/);
  });

  it('repoUrl whitespace ⇒ pending (clé présente mais vide = non configuré)', () => {
    const r = classifyCatalogProduct({ ...produitComplet, moduleParams: { repoUrl: '   ' } });
    expect(r.status).toBe('pending');
    expect(r.repoConfigured).toBe(false);
  });

  it('repoUrl non textuelle ⇒ broken (moduleParams corrompu)', () => {
    const r = classifyCatalogProduct({ ...produitComplet, moduleParams: { repoUrl: 42 } });
    expect(r.status).toBe('broken');
    expect(r.reason).toMatch(/CORROMPU/i);
  });

  it('moduleParams non-objet ⇒ broken', () => {
    const r = classifyCatalogProduct({ ...produitComplet, moduleParams: 'pas-un-objet' });
    expect(r.status).toBe('broken');
    expect(r.reason).toMatch(/CORROMPU/i);
  });

  it('chaîne cassée : pack sans module / module sans serveur / serveur incomplet ⇒ broken', () => {
    expect(classifyCatalogProduct({ ...produitComplet, pack: null }).status).toBe('broken');
    expect(
      classifyCatalogProduct({
        ...produitComplet,
        pack: { name: 'Starter', deploymentModule: { server: null } },
      }).status,
    ).toBe('broken');
    expect(
      classifyCatalogProduct({
        ...produitComplet,
        pack: {
          name: 'Starter',
          deploymentModule: { server: { ...server, apiTokenEnc: null } },
        },
      }).status,
    ).toBe('broken');
    expect(
      classifyCatalogProduct({
        ...produitComplet,
        pack: {
          name: 'Starter',
          deploymentModule: { server: { ...server, panelProvider: 'PORTAINER' } },
        },
      }).status,
    ).toBe('broken');
  });

  it('catégorie sans pack recommandé ⇒ broken (produit non proposable en boutique)', () => {
    const r = classifyCatalogProduct({ ...produitComplet, category: { recommendedPack: null } });
    expect(r.status).toBe('broken');
    expect(r.hints.join(' ')).toMatch(/catégorie/i);
  });
});

describe('catalog-linkage — synthèse et code de sortie', () => {
  const verdict = (status: 'ok' | 'pending' | 'broken'): CatalogLinkageResult => ({
    name: 'p',
    status,
    reason: '',
    hints: [],
    repoRequired: true,
    repoConfigured: true,
  });

  it('tout conforme ⇒ exit 0', () => {
    const s = summarizeCatalogLinkage([verdict('ok'), verdict('ok')]);
    expect(s).toMatchObject({ total: 2, ok: 2, pending: 0, broken: 0, exitCode: 0 });
  });

  it('un produit non provisionnable ⇒ exit 1 (la chaîne n’est pas opérationnelle)', () => {
    const s = summarizeCatalogLinkage([verdict('ok'), verdict('pending')]);
    expect(s).toMatchObject({ ok: 1, pending: 1, broken: 0, exitCode: 1 });
  });

  it('un produit cassé ⇒ exit 1', () => {
    const s = summarizeCatalogLinkage([verdict('broken')]);
    expect(s).toMatchObject({ ok: 0, pending: 0, broken: 1, exitCode: 1 });
  });
});

// A3 — EXIGENCE DE PACK : la chaîne d'hébergement (pack → module → serveur) et
// la catégorie ne sont exigées que pour les produits qui CRÉENT une
// application. « Managed WP » et « Installation Fees » n'ont pas de pack : ils
// ne doivent donc PAS être signalés « cassés » (sinon le seed catalogue
// échoue à tort sur un catalogue parfaitement valide).
describe('catalog-linkage — exigence de pack (A3)', () => {
  const sansPack = {
    name: 'Managed WP',
    moduleParams: {},
    pack: null,
    category: null,
    provisionModule: { actions: ['CONFIGURE_DNS', 'GENERATE_SSL'] },
  };

  it('Managed WP (sans pack, sans CREATE_APP) ⇒ ok — aucun pack n’est exigé', () => {
    const r = classifyCatalogProduct(sansPack);
    expect(r.status).toBe('ok');
    expect(r.repoRequired).toBe(false);
    expect(r.reason).toMatch(/aucune chaîne d’hébergement/i);
  });

  it('Installation Fees (sans pack, sans CREATE_APP) ⇒ ok', () => {
    const r = classifyCatalogProduct({ ...sansPack, name: 'Installation Fees' });
    expect(r.status).toBe('ok');
  });

  it('produit qui crée une application MAIS sans pack ⇒ broken (chaîne absente)', () => {
    const r = classifyCatalogProduct({
      ...sansPack,
      provisionModule: { actions: ['CREATE_APP'] },
    });
    expect(r.status).toBe('broken');
    expect(r.reason).toMatch(/CHAÎNE D’HÉBERGEMENT ABSENTE/i);
  });

  it('catégorie absente alors que le produit crée une application ⇒ broken', () => {
    const r = classifyCatalogProduct({
      ...produitComplet,
      category: null,
    });
    expect(r.status).toBe('broken');
    expect(r.hints.join(' ')).toMatch(/catégorie/i);
  });

  it('repoUrl non exploitable (protocole non http(s)) ⇒ broken', () => {
    const r = classifyCatalogProduct({
      ...produitComplet,
      moduleParams: { repoUrl: 'git@github.com:example-org/guide.git' },
    });
    expect(r.status).toBe('broken');
    expect(r.reason).toMatch(/INVALIDE/i);
  });

  it('catalogue mixte (Managed WP + Installation Fees + hébergement conforme) ⇒ exit 0', () => {
    const s = summarizeCatalogLinkage([
      classifyCatalogProduct(sansPack),
      classifyCatalogProduct({ ...sansPack, name: 'Installation Fees' }),
      classifyCatalogProduct(produitComplet),
    ]);
    expect(s).toMatchObject({ total: 3, ok: 3, pending: 0, broken: 0, exitCode: 0 });
  });
});
