/**
 * CONTRAT de représentation des `moduleParams` d'un produit (administration).
 *
 * Module PUR (aucune E/S, aucun Prisma) : la forme canonique et la validation
 * de l'URL de dépôt sont calculées ici, puis consommées par
 * `ProductsService.update()` et par ses tests.
 *
 * Représentation CANONIQUE de `repoUrl` (une seule forme, plus de « absent »
 * vs « chaîne vide » vs « null » qui coexistaient) :
 *
 *   - clé ABSENTE              → aucun dépôt configuré (« à compléter ») ;
 *   - clé = URL (non vide,     → dépôt configuré.
 *     nettoyée des espaces)      ;
 *   - toute autre valeur       → REJETÉE (400) : ce n'est ni une URL valide,
 *                                 ni une demande de suppression.
 *
 * Demander la suppression (champ vidé par l'administrateur) SUPPRIME la clé :
 * on n'enregistre JAMAIS une chaîne vide comme valeur de configuration.
 */

/** Clés whitelistées des `moduleParams` (miroir du DTO). */
export const MODULE_PARAMS_KEYS = [
  'repoUrl',
  'branch',
  'buildPack',
  'appName',
  'publishDirectory',
  'isStatic',
] as const;

export type ModuleParamsPatch = Partial<Record<(typeof MODULE_PARAMS_KEYS)[number], unknown>>;

export interface RepoUrlValidation {
  ok: boolean;
  /** URL nettoyée (sans espaces de bord) quand `ok`. */
  value?: string;
  /** Message lisible quand `!ok`. */
  reason?: string;
}

/** Nettoie une saisie : espaces de bord retirés ; vide ⇒ `null` (non configuré). */
export function normalizeRepoUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Une URL de dépôt exploitable doit être une URL HTTP(S) absolue, sans espace,
 * avec un hôte. Aucune normalisation d'URL n'est faite (aucune invention).
 */
export function validateRepoUrl(value: unknown): RepoUrlValidation {
  const normalized = normalizeRepoUrl(value);
  if (!normalized) {
    return { ok: false, reason: 'L’URL du dépôt est vide.' };
  }
  if (/\s/.test(normalized)) {
    return { ok: false, reason: 'L’URL du dépôt ne doit pas contenir d’espace.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return {
      ok: false,
      reason: 'L’URL du dépôt est invalide — format attendu : https://github.com/<organisation>/<depot>.git',
    };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: 'L’URL du dépôt doit commencer par http:// ou https://',
    };
  }
  if (!parsed.hostname) {
    return { ok: false, reason: 'L’URL du dépôt est sans hôte — format attendu : https://<hôte>/<chemin>' };
  }
  return { ok: true, value: normalized };
}

export interface MergedModuleParams {
  /** `moduleParams` canoniques (clé `repoUrl` absente si non configurée). */
  params: Record<string, unknown>;
  /** Message d'erreur si la saisie est invalide (à lever en 400 par l'appelant). */
  error?: string;
}

/**
 * Fusionne un patch d'administration dans les `moduleParams` existants.
 *
 * - `repoUrl` : valeur non vide ⇒ URL nettoyée et VALIDÉE ; valeur vide ⇒ la
 *   clé est SUPPRIMÉE (demande de suppression explicite) ; valeur invalide ⇒
 *   erreur (aucune écriture).
 * - autres clés : comportement historique conservé (`''` ⇒ `null`), afin de ne
 *   pas modifier les contrats des autres paramètres.
 */
export function mergeModuleParams(
  current: Record<string, unknown> | null | undefined,
  patch: ModuleParamsPatch,
): MergedModuleParams {
  const merged: Record<string, unknown> = { ...(current ?? {}) };

  if (Object.prototype.hasOwnProperty.call(patch, 'repoUrl')) {
    const raw = patch.repoUrl;
    if (raw === undefined) {
      // Non fourni : inchangé.
    } else if (raw === null || raw === '') {
      // Demande de suppression explicite : la clé disparaît (jamais de '').
      delete merged.repoUrl;
    } else {
      const validation = validateRepoUrl(raw);
      if (!validation.ok) {
        return { params: merged, error: validation.reason };
      }
      merged.repoUrl = validation.value;
    }
  }

  for (const key of MODULE_PARAMS_KEYS) {
    if (key === 'repoUrl') continue;
    if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
    const v = patch[key];
    if (v !== undefined) merged[key] = v === '' ? null : v;
  }

  return { params: merged };
}
