/**
 * CONTRAT D'IDENTITÉ ET DE DÉPÔT DES PRODUITS PILOTÉS PAR LES SEEDS.
 *
 * Module PUR (aucune E/S, aucun Prisma, aucun réseau) : il porte
 *
 *  ① l'IDENTITÉ canonique des produits que les DEUX seeds pilotent, afin
 *     qu'ils convergent sur la MÊME ligne (clé primaire = SLUG, unique en base) ;
 *  ② la RÈGLE DE FUSION des `moduleParams` : le seed n'écrase JAMAIS une
 *     configuration administrée valide, il n'applique ses valeurs par défaut
 *     que pour les clés réellement ABSENTES ;
 *  ③ le PLAN D'ÉCRITURE minimal : un seed ne réécrit que ce qui diffère
 *     (nom, pack, type, params, configuration) — un seed rejoué ne change donc
 *     rien et ne « rembobine » jamais une décision d'administration.
 *
 * Règles de dépôt (contrat par famille) :
 *  - `repoPolicy: 'imposed'`  → le dépôt fait partie du CONTRAT FONCTIONNEL du
 *    produit (démonstration statique, backend Node) : le seed le réimpose ;
 *  - `repoPolicy: 'default'`  → le dépôt est une valeur de DÉPART (produits
 *    « guide ») : la valeur valide configurée par l'administration est
 *    PRÉSERVÉE, la valeur par défaut ne sert qu'en cas d'absence.
 */

/** Slug canonique du produit de démonstration « 1 clic » (clé primaire). */
export const DEPLOY_GITHUB_APP_SLUG = 'deploy-github-app';

/**
 * Nom canonique du produit de démonstration « 1 clic ».
 * Choix fondé sur l'état réel documenté de l'exploitation
 * (`docs/kb-creation-apps-github.md` : « Deploy my GitHub App », slug
 * `deploy-github-app`) : le renommage est donc évité sur l'installation
 * existante, et le seed catalogue s'aligne sur cette identité.
 */
export const DEPLOY_GITHUB_APP_NAME = 'Deploy my GitHub App';

/**
 * Noms historiques du MÊME produit (seed catalogue d'origine). Ce sont des
 * ALIAS de RÉSOLUTION : ils servent à retrouver une ligne existante, jamais à
 * créer une seconde ligne.
 */
export const DEPLOY_GITHUB_APP_LEGACY_NAMES = ['GitHub App Deploy'];

/**
 * Classification commune des produits d'hébergement (A8) : les deux seeds
 * utilisent désormais la MÊME valeur — plus de divergence `generic`/`Hosting`.
 */
export const HOSTING_PRODUCT_KIND = 'Hosting';

/** Classification harmonisée entre les deux seeds (A8). */
export const DEPLOY_GITHUB_APP_KIND = HOSTING_PRODUCT_KIND;

/** Pack canonique (déterministe) du produit de démonstration « 1 clic ». */
export const DEPLOY_GITHUB_APP_PACK_NAME = 'Go App';

/** Contrat de dépôt de la famille « démonstration statique » (servi BRUT). */
export const DEPLOY_GITHUB_APP_REPO_URL = 'https://github.com/octocat/Hello-World.git';
export const DEPLOY_GITHUB_APP_BRANCH = 'master';
export const DEPLOY_GITHUB_APP_BUILD_PACK = 'static';
export const DEPLOY_GITHUB_APP_PUBLISH_DIRECTORY = null;
export const DEPLOY_GITHUB_APP_IS_STATIC = true;
export const DEPLOY_GITHUB_APP_APP_NAME = 'deploy-github-app';

/** Contrat de dépôt de la famille « backend Node » (runtime serveur). */
export const API_NODE_STARTER_REPO_URL = 'https://github.com/heroku/nodejs-getting-started.git';

/**
 * Textes de présentation du produit de démonstration « 1 clic ».
 *
 * A1/A2 — PARTAGE OBLIGATOIRE : les deux seeds écrivent la MÊME ligne, donc
 * ils doivent déclarer les MÊMES textes. Sinon chaque rejeu « restaure » le
 * texte de l'autre seed (OSCILLATION observée en base réelle le 23/11/2026 :
 * `shortDescription` basculait entre les deux seeds à chaque exécution).
 */
export const DEPLOY_GITHUB_APP_SLOGON =
  'Déployez votre application GitHub en un clic — sous-domaine gratuit inclus.';
export const DEPLOY_GITHUB_APP_SHORT_DESCRIPTION =
  'Connectez un dépôt GitHub public : nous déployons votre app sur notre infrastructure et vous recevez un sous-domaine gratuit immédiatement accessible.';

/** Politique de dépôt d'un produit piloté par un seed. */
export type RepoPolicy = 'imposed' | 'default';

/** Valeurs par défaut d'un `moduleParams` de produit. */
export interface SeedModuleParamsDefaults {
  repoUrl?: string | null;
  branch?: string | null;
  buildPack?: string | null;
  publishDirectory?: string | null;
  isStatic?: boolean | null;
  appName?: string | null;
}

/** Résultat de la fusion seed ↔ administration. */
export interface SeedModuleParamsMerge {
  /** `moduleParams` canoniques (clé `repoUrl` absente si non configurée). */
  params: Record<string, unknown>;
  /** Clés dont la valeur ADMINISTRÉE a été conservée. */
  preserved: string[];
  /** Clés pour lesquelles la valeur par défaut du seed a été appliquée. */
  applied: string[];
  /** Clés invalides côté administration (valeur conservée, signalée). */
  invalid: string[];
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** URL de dépôt exploitable : http(s) absolu + hôte (même contrat que l'admin). */
export function isUsableRepoUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}


/**
 * Fusionne les valeurs par défaut d'un seed avec les `moduleParams` existants.
 *
 * - Le dépôt suit la politique du produit (`imposed` / `default`) ;
 * - les AUTRES clés ne reçoivent leur valeur par défaut que si elles sont
 *   ABSENTES (une valeur administrée — y compris `null` = « consciously
 *   cleared » — est conservée) ;
 * - les clés supplémentaires gérées par l'administration sont conservées ;
 * - le résultat est stable : une seconde exécution ne change rien.
 */
export function mergeSeedModuleParams(input: {
  existing: unknown;
  defaults: SeedModuleParamsDefaults;
  repoPolicy: RepoPolicy;
  /** `true` ⇒ le CONTRAT FONCTIONNEL du produit est réimposé (dépôt, branche,
   *  build, publication, appName) : le seed garantit ainsi les trois familles
   *  (démonstration statique, backend Node, guide). */
  imposeContract?: boolean;
}): SeedModuleParamsMerge {
  const { defaults, repoPolicy, imposeContract = false } = input;
  const existing = isPlainObject(input.existing) ? input.existing : {};
  const merged: Record<string, unknown> = { ...existing };
  const preserved: string[] = [];
  const applied: string[] = [];
  const invalid: string[] = [];

  // ── Dépôt ──────────────────────────────────────────────────────────────
  const existingRepo = existing.repoUrl;
  const hasRepoKey = Object.prototype.hasOwnProperty.call(existing, 'repoUrl');
  const defaultRepo = typeof defaults.repoUrl === 'string' ? defaults.repoUrl.trim() : '';

  if (repoPolicy === 'imposed') {
    // Contrat fonctionnel du produit : le seed réimpose son dépôt.
    if (defaultRepo) {
      if (merged.repoUrl !== defaultRepo) merged.repoUrl = defaultRepo;
      applied.push('repoUrl');
    } else if (hasRepoKey) {
      delete merged.repoUrl;
      applied.push('repoUrl');
    }
  } else {
    const current = typeof existingRepo === 'string' ? existingRepo.trim() : '';
    if (current && isUsableRepoUrl(current)) {
      // Configuration administrée VALIDE ⇒ PRÉSERVÉE (jamais écrasée).
      preserved.push('repoUrl');
    } else if (current) {
      // Valeur administrée INVALIDE : signalée, conservée (jamais effacée).
      invalid.push('repoUrl');
    } else if (defaultRepo && isUsableRepoUrl(defaultRepo)) {
      merged.repoUrl = defaultRepo;
      applied.push('repoUrl');
    } else if (hasRepoKey) {
      // Clé présente mais vide ⇒ non configurée ⇒ clé retirée (jamais de '').
      delete merged.repoUrl;
    }
  }

  // ── Autres clés fonctionnelles ─────────────────────────────────────────
  for (const key of ['branch', 'buildPack', 'publishDirectory', 'isStatic', 'appName'] as const) {
    const fallback = defaults[key];
    if (fallback === undefined) continue;
    const present = Object.prototype.hasOwnProperty.call(merged, key);
    if (imposeContract) {
      // Contrat fonctionnel du produit : la valeur du seed fait foi.
      if (fallback === null) {
        if (present) delete merged[key];
      } else if (merged[key] !== fallback) {
        merged[key] = fallback;
      }
      applied.push(key);
      continue;
    }
    if (present) {
      preserved.push(key);
      continue;
    }
    if (fallback === null) {
      // Valeur « absente » explicite (ex. dépôt servi BRUT) : la clé reste
      // absente — aucune clé `null` inventée.
      continue;
    }
    merged[key] = fallback;
    applied.push(key);
  }

  return { params: merged, preserved, applied, invalid };
}

/** Identité canonique d'un produit piloté par un seed. */
export interface SeedProductIdentity {
  /** Clé primaire stable et unique (URL publique + clé d'unicité en base). */
  slug: string;
  /** Nom canonique (identité boutique). */
  name: string;
  /** Alias historiques : servent à RÉSOUDRE une ligne existante. */
  legacyNames?: string[];
}

/** Valeurs fonctionnelles imposées par un seed pour un produit. */
export interface SeedProductValues {
  kind?: string;
  status?: string;
  hidden?: boolean;
  categoryId?: string | null;
  packId?: string | null;
  provisionModuleId?: string | null;
  priceHtCents?: number | null;
  billingCycle?: string;
  slogan?: string | null;
  shortDescription?: string | null;
  displayOrder?: number;
  color?: string;
  allowEditConfig?: boolean;
  installationFeeCents?: number;
  taxRateId?: string | null;
  freePlan?: boolean;
  /** Valeurs par défaut des `moduleParams`. */
  moduleParams?: SeedModuleParamsDefaults;
  /** Politique de dépôt du produit. */
  repoPolicy?: RepoPolicy;
  /** `true` ⇒ le contrat fonctionnel du produit est réimposé par le seed. */
  imposeContract?: boolean;
}

/** État courant d'un produit (lu en base) — champs comparables. */
export interface ExistingSeedProduct {
  id: string;
  name: string;
  slug: string | null;
  kind?: string;
  status?: string;
  hidden?: boolean;
  categoryId?: string | null;
  packId?: string | null;
  provisionModuleId?: string | null;
  priceHtCents?: number | null;
  billingCycle?: string;
  slogan?: string | null;
  shortDescription?: string | null;
  displayOrder?: number;
  color?: string | null;
  allowEditConfig?: boolean;
  installationFeeCents?: number;
  taxRateId?: string | null;
  freePlan?: boolean;
  moduleParams?: unknown;
}

/** Plan d'écriture d'un seed : création ou MISE À JOUR MINIMALE. */
export interface SeedProductPlan {
  action: 'create' | 'update';
  /** Champs à écrire (Prisma `data`). */
  data: Record<string, unknown>;
  /** Champs réellement modifiés (journalisation, preuve de stabilité). */
  changed: string[];
  /** Champs NON écrits car la cible est occupée par un autre produit (journalisés). */
  skipped: string[];
  /** `moduleParams` canoniques retenus. */
  moduleParams: Record<string, unknown>;
}

const sameValue = (a: unknown, b: unknown): boolean => a === b;

const sameJson = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Calcule le plan d'écriture d'un produit piloté par un seed.
 *
 * - produit absent ⇒ `create` avec l'identité et les valeurs du seed ;
 * - produit présent ⇒ `update` avec UNIQUEMENT les champs qui diffèrent :
 *   un seed rejoué n'écrit donc rien et ne renomme/récâble/restaure rien.
 */
export function planSeedProduct(input: {
  identity: SeedProductIdentity;
  values: SeedProductValues;
  existing: ExistingSeedProduct | null;
  /**
   * `false` ⇒ le nom canonique est DÉJÀ porté par un autre produit : le
   * renommage est alors OMIS (sinon violation P2002 sur `Product.name` @unique)
   * et signalé dans `skipped`. Cas legacy réel : deux lignes historiques
   * (l'une par slug, l'autre par nom canonique) issues de l'ancien upsert par
   * nom — le seed doit alors converger SANS détruire ni renommer à l'identique
   * l'autre produit (qui peut porter des commandes).
   */
  nameAvailable?: boolean;
}): SeedProductPlan {
  const { identity, values, existing } = input;
  const nameAvailable = input.nameAvailable ?? true;
  const merged = mergeSeedModuleParams({
    existing: existing?.moduleParams ?? null,
    defaults: values.moduleParams ?? {},
    repoPolicy: values.repoPolicy ?? 'default',
    imposeContract: values.imposeContract ?? false,
  });
  const moduleParams = merged.params;

  if (!existing) {
    return {
      action: 'create',
      changed: ['*'],
      skipped: [],
      moduleParams,
      data: {
        name: identity.name,
        slug: identity.slug,
        kind: values.kind,
        status: values.status,
        hidden: values.hidden,
        categoryId: values.categoryId,
        packId: values.packId,
        provisionModuleId: values.provisionModuleId,
        priceHtCents: values.priceHtCents,
        billingCycle: values.billingCycle,
        slogan: values.slogan,
        shortDescription: values.shortDescription,
        displayOrder: values.displayOrder,
        color: values.color,
        allowEditConfig: values.allowEditConfig,
        installationFeeCents: values.installationFeeCents,
        taxRateId: values.taxRateId,
        freePlan: values.freePlan,
        moduleParams,
      },
    };
  }

  const data: Record<string, unknown> = {};
  const changed: string[] = [];
  const skipped: string[] = [];

  if (existing.name !== identity.name) {
    if (nameAvailable) {
      data.name = identity.name;
      changed.push('name');
    } else {
      // Le nom canonique appartient déjà à un AUTRE produit : on ne renomme pas
      // (P2002) et on journalise — aucune donnée n'est détruite.
      skipped.push('name');
    }
  }
  if (existing.slug !== identity.slug) {
    data.slug = identity.slug;
    changed.push('slug');
  }
  const comparable: (keyof SeedProductValues)[] = [
    'kind',
    'status',
    'hidden',
    'categoryId',
    'packId',
    'provisionModuleId',
    'priceHtCents',
    'billingCycle',
    'slogan',
    'shortDescription',
    'displayOrder',
    'color',
    'allowEditConfig',
    'installationFeeCents',
    'taxRateId',
    'freePlan',
  ];
  for (const key of comparable) {
    const next = values[key];
    if (next === undefined) continue;
    if (sameValue(existing[key] as unknown, next)) continue;
    data[key] = next;
    changed.push(key);
  }
  if (!sameJson(existing.moduleParams ?? null, moduleParams)) {
    data.moduleParams = moduleParams;
    changed.push('moduleParams');
  }

  return { action: 'update', data, changed, skipped, moduleParams };
}
