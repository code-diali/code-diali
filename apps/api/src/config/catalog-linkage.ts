/**
 * AUTO-VÉRIFICATION de la chaîne de liaison du catalogue (seed catalogue).
 *
 * Module PUR (aucune E/S, aucun Prisma, aucun réseau) : la classification d'un
 * produit est calculée à partir d'un instantané de ses relations, puis consommée
 * par `prisma/seed-catalog.ts` (affichage + code de sortie) et par ses tests.
 *
 * Trois états DISTINCTS — la distinction est le cœur du correctif :
 *  - `ok`      : chaîne complète ET dépôt configuré (ou inutile pour ce produit).
 *  - `pending` : chaîne complète, mais le produit ne peut PAS être provisionné
 *                en l'état : sa méthode exige CREATE_APP et aucune URL de dépôt
 *                n'est configurée. Ce n'est PAS un produit « corrompu » : c'est
 *                une configuration facultative AU NIVEAU DE LA PLATEFORME mais
 *                OBLIGATOIRE AU NIVEAU DU PRODUIT (l'exploitation la fournit via
 *                `DEFAULT_REPO_URL` ou via l'administration).
 *  - `broken`  : VRAIE erreur de configuration (maillon manquant, serveur
 *                inexistant/incomplet, catégorie sans pack, `moduleParams`
 *                corrompu) : bloquant, la chaîne de liaison est fausse.
 *
 * Règle de contrat appliquée : l'URL de dépôt est EXIGÉE uniquement si la
 * méthode de provisioning du produit crée une application (CREATE_APP). Un
 * produit dont le parcours ne crée pas d'application (DNS/SSL seuls) reste
 * valide SANS dépôt — l'absence y est légitime.
 *
 * Règle d'EXIGENCE DE PACK (A3) : la chaîne d'hébergement (Pack → Module →
 * Serveur) et la catégorie ne sont EXIGÉES que pour les produits qui créent
 * une application. Un produit qui n'exige aucun pack (Managed WP, Installation
 * Fees) n'est donc PAS « cassé » : aucun pack ne lui est inventé. En revanche,
 * une relation DÉCLARÉE (pack ou catégorie) reste contrôlée strictement, et un
 * produit qui doit créer une application SANS chaîne complète reste « cassé ».
 */

import { isUsableRepoUrl } from './seed-product-contract';
import { isDeploymentPanelProvider } from '../servers/panel-provider';

/** Action de provisioning qui materialise une application (donc un dépôt). */
export const CREATE_APP_ACTION = 'CREATE_APP';

export type CatalogLinkageStatus = 'ok' | 'pending' | 'broken';

export interface CatalogServerSnapshot {
  panelProvider?: string | null;
  apiBaseUrl?: string | null;
  apiTokenEnc?: string | null;
}

/** Instantané minimal d'un produit + de ses relations (lu par le seed). */
export interface CatalogProductSnapshot {
  name: string;
  moduleParams?: unknown;
  pack?: {
    name?: string | null;
    deploymentModule?: { server?: CatalogServerSnapshot | null } | null;
  } | null;
  category?: { recommendedPack?: unknown } | null;
  /** Relation Prisma `Product.provisionModule` (la MÉTHODE de provisioning). */
  provisionModule?: { actions?: unknown } | null;
}

export interface CatalogLinkageResult {
  name: string;
  status: CatalogLinkageStatus;
  /** Diagnostic principal (une ligne, affichable tel quel). */
  reason: string;
  /** Actions correctives (affichées sous le diagnostic). */
  hints: string[];
  /** La méthode du produit exige-t-elle la création d'une application ? */
  repoRequired: boolean;
  /** Une URL de dépôt exploitable est-elle configurée ? */
  repoConfigured: boolean;
}

/** La méthode de provisioning crée-t-elle une application (donc exige un dépôt) ? */
export function actionsRequireApp(actions: unknown): boolean {
  return Array.isArray(actions) && actions.includes(CREATE_APP_ACTION);
}

/**
 * Classe un produit du catalogue. Fonction PURE : mêmes entrées ⇒ même verdict.
 */
export function classifyCatalogProduct(product: CatalogProductSnapshot): CatalogLinkageResult {
  const repoRequired = actionsRequireApp(product.provisionModule?.actions);
  const base = { name: product.name, repoRequired, repoConfigured: false, hints: [] as string[] };

  // ── `moduleParams` : doit être un objet ; une valeur mal typée est CORROMPUE
  const params = product.moduleParams;
  if (params !== null && params !== undefined && (typeof params !== 'object' || Array.isArray(params))) {
    return { ...base, status: 'broken', reason: 'moduleParams CORROMPU ✗ (objet attendu)' };
  }
  const record = (params ?? {}) as Record<string, unknown>;
  const rawRepo = record.repoUrl;
  if (rawRepo !== undefined && rawRepo !== null && typeof rawRepo !== 'string') {
    return { ...base, status: 'broken', reason: 'moduleParams CORROMPU ✗ (repoUrl non textuelle)' };
  }
  const repoConfigured = typeof rawRepo === 'string' && rawRepo.trim().length > 0;
  if (repoConfigured && !isUsableRepoUrl(rawRepo)) {
    // Un dépôt non exploitable (protocole non http(s), hôte absent) est une
    // VRAIE erreur : le diagnostic doit la nommer, pas la tolérer.
    return {
      ...base,
      status: 'broken',
      reason: 'repoUrl INVALIDE ✗ (URL http(s) attendue)',
      repoConfigured,
    };
  }

  const hints: string[] = [];

  // ── Chaîne d'hébergement (Pack → Module → Serveur) ────────────────────
  // EXIGÉE uniquement si le produit crée une application (CREATE_APP). Un
  // produit qui n'exige aucun pack (Managed WP, Installation Fees) n'est PAS
  // « cassé » : on ne lui invente pas de pack (A3). En revanche, un pack
  // DÉCLARÉ est contrôlé strictement (maillon manquant ⇒ vraie erreur).
  const pack = product.pack ?? null;
  const deploymentModule = pack?.deploymentModule ?? null;
  if (pack) {
    if (!deploymentModule) {
      return { ...base, status: 'broken', reason: 'PACK SANS MODULE ✗', repoConfigured };
    }
    const server = deploymentModule.server ?? null;
    if (!server) {
      return { ...base, status: 'broken', reason: 'MODULE SANS SERVEUR ✗', repoConfigured };
    }
    if (!isDeploymentPanelProvider(server.panelProvider)) {
      return {
        ...base,
        status: 'broken',
        reason: `SERVEUR NON COMPATIBLE ✗ (panelProvider=${server.panelProvider ?? 'inconnu'})`,
        repoConfigured,
      };
    }
    if (!server.apiBaseUrl) {
      return {
        ...base,
        status: 'broken',
        reason: 'SERVEUR INCOMPLET ✗ (apiBaseUrl absente)',
        repoConfigured,
      };
    }
    if (!server.apiTokenEnc) {
      return {
        ...base,
        status: 'broken',
        reason: 'SERVEUR INCOMPLET ✗ (jeton API absent)',
        repoConfigured,
      };
    }
  } else if (repoRequired) {
    // Le produit doit créer une application MAIS n'a aucun pack : aucune
    // application ne pourra jamais être créée ⇒ vraie anomalie de câblage.
    return {
      ...base,
      status: 'broken',
      reason: 'CHAÎNE D’HÉBERGEMENT ABSENTE ✗ (aucun pack rattaché au produit)',
      repoConfigured,
    };
  }

  // ── Catégorie (vitrine) : exigée pour un produit vendu ; une catégorie
  //    DÉCLARÉE doit pointer vers un pack recommandé.
  const category = product.category ?? null;
  if (category) {
    if (!category.recommendedPack) {
      hints.push('catégorie SANS pack recommandé ✗ (le produit ne peut pas être proposé en boutique)');
      return { ...base, status: 'broken', reason: 'CHAÎNE INCOMPLÈTE ✗', hints, repoConfigured };
    }
  } else if (repoRequired) {
    hints.push('catégorie absente ✗ (le produit ne peut pas être proposé en boutique)');
    return { ...base, status: 'broken', reason: 'CHAÎNE INCOMPLÈTE ✗', hints, repoConfigured };
  }

  if (repoRequired && !repoConfigured) {
    hints.push(
      'renseigner l’URL du dépôt de ce produit : variable DEFAULT_REPO_URL à l’installation ' +
        'ou champ « Application par défaut » dans l’administration',
    );
    return {
      ...base,
      status: 'pending',
      reason: 'repoUrl ABSENT — produit NON PROVISIONNABLE en l’état',
      hints,
      repoConfigured,
    };
  }
  return {
    ...base,
    status: 'ok',
    reason: repoRequired
      ? 'chaîne complète'
      : 'configuration conforme — aucune chaîne d’hébergement requise (produit sans création d’application)',
    hints,
    repoConfigured,
  };
}

export interface CatalogLinkageSummary {
  total: number;
  ok: number;
  pending: number;
  broken: number;
  /**
   * 0 = aucun produit bloqué ; 1 = au moins un produit CORROMPU (vraie erreur)
   * ou non provisionnable (dépôt manquant sur un produit qui crée une app).
   */
  exitCode: 0 | 1;
}

/** Agrège les verdicts par produit et calcule le code de sortie du seed. */
export function summarizeCatalogLinkage(results: CatalogLinkageResult[]): CatalogLinkageSummary {
  const ok = results.filter((r) => r.status === 'ok').length;
  const pending = results.filter((r) => r.status === 'pending').length;
  const broken = results.filter((r) => r.status === 'broken').length;
  return {
    total: results.length,
    ok,
    pending,
    broken,
    exitCode: broken + pending > 0 ? 1 : 0,
  };
}
