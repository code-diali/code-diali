import {
  API_NODE_STARTER_REPO_URL,
  DEPLOY_GITHUB_APP_NAME,
  DEPLOY_GITHUB_APP_SLUG,
  mergeSeedModuleParams,
  planSeedProduct,
} from './seed-product-contract';

// A1/A2 — contrat d'identité et de fusion seed ↔ administration.
// Ces tests verrouillent les deux garanties qui manquaient :
//  (1) un seed rejoué n'écrit QUE ce qui diffère (stabilité, pas de
//      renommage/recâblage/restauration) ;
//  (2) une configuration ADMINISTRÉE valide n'est jamais écrasée par un seed.
describe('mergeSeedModuleParams — dépôt et paramètres administrés', () => {
  it('dépôt absent + valeur par défaut ⇒ la valeur par défaut est appliquée', () => {
    const out = mergeSeedModuleParams({
      existing: {},
      defaults: { repoUrl: 'https://github.com/example-org/guide.git', branch: 'main' },
      repoPolicy: 'default',
    });
    expect(out.params).toEqual({
      repoUrl: 'https://github.com/example-org/guide.git',
      branch: 'main',
    });
    expect(out.applied).toContain('repoUrl');
  });

  it('dépôt ADMINISTRÉ valide ⇒ PRÉSERVÉ (le seed ne l’écrase jamais)', () => {
    const out = mergeSeedModuleParams({
      existing: { repoUrl: 'https://github.com/example-org/admin.git' },
      defaults: { repoUrl: 'https://github.com/example-org/guide.git', branch: 'main' },
      repoPolicy: 'default',
    });
    expect(out.params.repoUrl).toBe('https://github.com/example-org/admin.git');
    expect(out.preserved).toContain('repoUrl');
    expect(out.applied).not.toContain('repoUrl');
  });

  it('dépôt administré ABSENT + aucune valeur par défaut ⇒ aucune clé repoUrl', () => {
    const out = mergeSeedModuleParams({ existing: {}, defaults: {}, repoPolicy: 'default' });
    expect(Object.prototype.hasOwnProperty.call(out.params, 'repoUrl')).toBe(false);
  });

  it('dépôt administré VIDE (chaîne) ⇒ clé retirée (jamais de chaîne vide)', () => {
    const out = mergeSeedModuleParams({
      existing: { repoUrl: '   ' },
      defaults: {},
      repoPolicy: 'default',
    });
    expect(Object.prototype.hasOwnProperty.call(out.params, 'repoUrl')).toBe(false);
  });

  it('dépôt administré INVALIDE ⇒ signalé et conservé (jamais effacé)', () => {
    const out = mergeSeedModuleParams({
      existing: { repoUrl: 'ftp://exemple.test/x' },
      defaults: { repoUrl: 'https://github.com/example-org/guide.git' },
      repoPolicy: 'default',
    });
    expect(out.params.repoUrl).toBe('ftp://exemple.test/x');
    expect(out.invalid).toContain('repoUrl');
  });

  it('politique « imposed » ⇒ le dépôt du contrat fonctionnel est réimposé', () => {
    const out = mergeSeedModuleParams({
      existing: { repoUrl: 'https://github.com/example-org/admin.git' },
      defaults: { repoUrl: 'https://github.com/octocat/Hello-World.git' },
      repoPolicy: 'imposed',
    });
    expect(out.params.repoUrl).toBe('https://github.com/octocat/Hello-World.git');
  });

  it('paramètres ADMINISTRÉS supplémentaires ⇒ conservés (aucune clé perdue)', () => {
    const out = mergeSeedModuleParams({
      existing: { repoUrl: 'https://github.com/example-org/admin.git', appName: 'mon-app' },
      defaults: { branch: 'main', buildPack: 'nixpacks' },
      repoPolicy: 'default',
    });
    expect(out.params).toEqual({
      repoUrl: 'https://github.com/example-org/admin.git',
      appName: 'mon-app',
      branch: 'main',
      buildPack: 'nixpacks',
    });
  });

  it('valeur administrée EXPLICITE (null) ⇒ conservée (les défauts ne « restaurent » rien)', () => {
    const out = mergeSeedModuleParams({
      existing: { publishDirectory: null },
      defaults: { publishDirectory: '/dist', branch: 'main' },
      repoPolicy: 'default',
    });
    expect(out.params.publishDirectory).toBeNull();
    expect(out.params.branch).toBe('main');
  });


describe('planSeedProduct — identité stable et écriture minimale', () => {
  const identity = {
    slug: DEPLOY_GITHUB_APP_SLUG,
    name: DEPLOY_GITHUB_APP_NAME,
    legacyNames: ['GitHub App Deploy'],
  };
  const values = {
    kind: 'Hosting',
    packId: 'pack-go',
    provisionModuleId: 'mod-b',
    moduleParams: {
      repoUrl: 'https://github.com/octocat/Hello-World.git',
      branch: 'master',
      buildPack: 'static',
      isStatic: true,
      appName: DEPLOY_GITHUB_APP_SLUG,
    },
    repoPolicy: 'imposed' as const,
  };

  it('produit absent ⇒ création avec slug + nom canoniques', () => {
    const plan = planSeedProduct({ identity, values, existing: null });
    expect(plan.action).toBe('create');
    expect(plan.data.slug).toBe(DEPLOY_GITHUB_APP_SLUG);
    expect(plan.data.name).toBe(DEPLOY_GITHUB_APP_NAME);
    expect(plan.data.kind).toBe('Hosting');
    expect((plan.data.moduleParams as Record<string, unknown>).buildPack).toBe('static');
  });

  it('ligne legacy (nom historique, slug absent) ⇒ ADOPTION, pas de doublon', () => {
    const plan = planSeedProduct({
      identity,
      values,
      existing: { id: 'p1', name: 'GitHub App Deploy', slug: null, kind: 'generic', packId: 'pack-go' },
    });
    expect(plan.action).toBe('update');
    expect(plan.data.name).toBe(DEPLOY_GITHUB_APP_NAME);
    expect(plan.data.slug).toBe(DEPLOY_GITHUB_APP_SLUG);
    expect(plan.data.kind).toBe('Hosting');
    expect(plan.changed).toEqual(expect.arrayContaining(['name', 'slug', 'kind']));
  });

  it('A1 (bis) — nom canonique DÉJÀ porté par un autre produit ⇒ renommage OMIS (P2002 évité), aucun champ détruit', () => {
    // Cas legacy réel : deux lignes (une par slug, une par nom canonique).
    // Renommer la ligne slug vers le nom canonique violerait `name` @unique.
    const plan = planSeedProduct({
      identity,
      values,
      existing: { id: 'p1', name: 'GitHub App Deploy', slug: DEPLOY_GITHUB_APP_SLUG, kind: 'generic' },
      nameAvailable: false,
    });
    expect(plan.action).toBe('update');
    expect(plan.data.name).toBeUndefined();
    expect(plan.changed).not.toContain('name');
    expect(plan.skipped).toContain('name');
    // Le reste du plan est intact : le seed converge quand même sur la ligne du
    // slug (ici le slug est déjà canonique ⇒ rien à écrire dessus) et corrige
    // les autres champs pilotés par le seed.
    expect(plan.data.slug).toBeUndefined();
    expect(plan.data.kind).toBe('Hosting');
    expect(plan.changed).toContain('kind');
  });

  it('produit déjà conforme ⇒ AUCUNE écriture (stabilité du rejeu)', () => {
    const plan = planSeedProduct({
      identity,
      values,
      existing: {
        id: 'p1',
        name: DEPLOY_GITHUB_APP_NAME,
        slug: DEPLOY_GITHUB_APP_SLUG,
        kind: 'Hosting',
        packId: 'pack-go',
        provisionModuleId: 'mod-b',
        moduleParams: values.moduleParams,
      },
    });
    expect(plan.action).toBe('update');
    expect(plan.data).toEqual({});
    expect(plan.changed).toEqual([]);
    expect(plan.skipped).toEqual([]);
  });

  it('rejeu après un changement ADMINISTRATIF ⇒ le seed ne restaure rien', () => {
    const adminParams = {
      repoUrl: 'https://github.com/octocat/Hello-World.git',
      branch: 'develop',
      buildPack: 'static',
      isStatic: true,
      appName: DEPLOY_GITHUB_APP_SLUG,
      customAdminKey: 'keep-me',
    };
    const plan = planSeedProduct({
      identity,
      values,
      existing: {
        id: 'p1',
        name: DEPLOY_GITHUB_APP_NAME,
        slug: DEPLOY_GITHUB_APP_SLUG,
        kind: 'Hosting',
        packId: 'pack-go',
        provisionModuleId: 'mod-b',
        moduleParams: adminParams,
      },
    });
    expect(plan.data).toEqual({});
    expect(plan.moduleParams).toEqual(adminParams);
  });

  it('produit « backend Node » ⇒ dépôt imposé du contrat fonctionnel', () => {
    const plan = planSeedProduct({
      identity: { slug: 'api-node-starter', name: 'API Node.js Starter' },
      values: {
        moduleParams: { repoUrl: API_NODE_STARTER_REPO_URL, branch: 'main' },
        repoPolicy: 'imposed',
      },
      existing: null,
    });
    expect((plan.data.moduleParams as Record<string, unknown>).repoUrl).toBe(
      API_NODE_STARTER_REPO_URL,
    );
  });
});

  it('fusion IDEMPOTENTE : la seconde fusion ne change rien', () => {
    const first = mergeSeedModuleParams({
      existing: { repoUrl: 'https://github.com/example-org/admin.git' },
      defaults: { repoUrl: 'https://github.com/example-org/guide.git', branch: 'main' },
      repoPolicy: 'default',
    });
    const second = mergeSeedModuleParams({
      existing: first.params,
      defaults: { repoUrl: 'https://github.com/example-org/guide.git', branch: 'main' },
      repoPolicy: 'default',
    });
    expect(second.params).toEqual(first.params);
    expect(second.applied).toEqual([]);
    expect(second.preserved).toEqual(expect.arrayContaining(['repoUrl', 'branch']));
  });
});
