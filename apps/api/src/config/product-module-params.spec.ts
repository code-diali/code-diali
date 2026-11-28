import {
  mergeModuleParams,
  normalizeRepoUrl,
  validateRepoUrl,
} from './product-module-params';

describe('product-module-params — contrat canonique de repoUrl', () => {
  it('normalisation : espaces de bord retirés, vide ⇒ null (non configuré)', () => {
    expect(normalizeRepoUrl('  https://github.com/example-org/x.git ')).toBe(
      'https://github.com/example-org/x.git',
    );
    expect(normalizeRepoUrl('   ')).toBeNull();
    expect(normalizeRepoUrl('')).toBeNull();
    expect(normalizeRepoUrl(undefined)).toBeNull();
  });

  it('validation : URL http(s) absolue acceptée', () => {
    expect(validateRepoUrl('https://github.com/example-org/x.git')).toEqual({
      ok: true,
      value: 'https://github.com/example-org/x.git',
    });
    expect(validateRepoUrl('http://exemple.test/app').ok).toBe(true);
  });

  it('validation : URL invalide REJETÉE (jamais de dépôt inventé)', () => {
    expect(validateRepoUrl('github.com/example-org/x').ok).toBe(false);
    expect(validateRepoUrl('ftp://exemple.test/x').ok).toBe(false);
    expect(validateRepoUrl('https://exa mple.test/x').ok).toBe(false);
    expect(validateRepoUrl('').ok).toBe(false);
  });
});

describe('product-module-params — fusion admin', () => {
  it('URL valide ⇒ stockée nettoyée, autres clés préservées', () => {
    const { params, error } = mergeModuleParams(
      { branch: 'main', buildPack: 'nixpacks' },
      { repoUrl: '  https://github.com/example-org/x.git  ' },
    );
    expect(error).toBeUndefined();
    expect(params).toEqual({
      branch: 'main',
      buildPack: 'nixpacks',
      repoUrl: 'https://github.com/example-org/x.git',
    });
  });

  it('champ vidé ⇒ la CLÉ repoUrl est SUPPRIMÉE (jamais de chaîne vide)', () => {
    const { params, error } = mergeModuleParams(
      { repoUrl: 'https://github.com/example-org/x.git', branch: 'main' },
      { repoUrl: '' },
    );
    expect(error).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(params, 'repoUrl')).toBe(false);
    expect(params.branch).toBe('main');
  });

  it('URL invalide ⇒ ERREUR et AUCUNE écriture (la configuration précédente reste)', () => {
    const before = { repoUrl: 'https://github.com/example-org/x.git' };
    const { params, error } = mergeModuleParams(before, { repoUrl: 'pas-une-url' });
    expect(error).toBeTruthy();
    expect(params.repoUrl).toBe('https://github.com/example-org/x.git');
  });

  it('repoUrl absent du patch ⇒ valeur existante conservée', () => {
    const { params, error } = mergeModuleParams(
      { repoUrl: 'https://github.com/example-org/x.git' },
      { branch: 'develop' },
    );
    expect(error).toBeUndefined();
    expect(params.repoUrl).toBe('https://github.com/example-org/x.git');
    expect(params.branch).toBe('develop');
  });

  it('autres clés : comportement historique conservé (chaîne vide ⇒ null)', () => {
    const { params } = mergeModuleParams({ buildPack: 'nixpacks' }, { buildPack: '' });
    expect(params.buildPack).toBeNull();
  });
});
