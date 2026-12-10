/**
 * Journal d'audit — PLANIFICATION DES CHARGEMENTS (module PUR, testable).
 *
 * Pourquoi ce module existe : la page `/manager/journal` s'est chargée à vide
 * parce que son effet React dépendait de `[resourceType, action]` alors que
 * le CORPS de l'effet testait `phase === 'ready'`. Au montage, `phase` vaut
 * encore `'loading'` (la session admin est asynchrone) : l'appel API n'était
 * donc jamais déclenché. Les événements n'apparaissaient qu'APRÈS une
 * modification du type de ressource — exactement le symptôme observé.
 *
 * Ce module déplace la DÉCISION de chargement hors de la page : la page
 * n'a plus qu'à appliquer le plan. Il garantit aussi :
 *  - un chargement initial EXACTEMENT une fois à l'ouverture (sans
 *    interaction utilisateur) ;
 *  - AUCUNE requête redondante (même filtres + même page = aucun nouvel
 *    appel) ;
 *  - un plan vide tant que la session n'est pas prête ou sans jeton
 *    (fail-closed : jamais d'appel avec un token vide).
 *
 * Module sans React et sans I/O : il se teste avec `node:assert`
 * (cf. `apps/web/scripts/audit-log-tests.mjs`).
 */

export type SessionPhase = 'loading' | 'denied' | 'ready';

/** Filtres du journal (valeurs vides = « tous »). */
export interface AuditFilters {
  resourceType: string;
  action: string;
}

/** Filtres par défaut = aucun filtre (les événements par défaut). */
export const DEFAULT_AUDIT_FILTERS: AuditFilters = {
  resourceType: '',
  action: '',
};

/** Requête d'audit réellement envoyée à l'API. */
export interface AuditLoadRequest {
  page: number;
  perPage: number;
  resourceType?: string;
  action?: string;
}

/** État de planification mémorisé entre deux rendus. */
export interface AuditPlanState {
  /** Clé de la DERNIÈRE requête effectivement émise (null = aucune). */
  lastKey: string | null;
}

/** Entrées du planificateur. */
export interface AuditPlanInput {
  phase: SessionPhase;
  token: string;
  filters: AuditFilters;
  page: number;
  perPage: number;
  /** Rafraîchissement manuel : ré-émet la requête même si la clé est identique. */
  force?: boolean;
}

/** Résultat du planificateur. */
export interface AuditPlan {
  state: AuditPlanState;
  /** Requête à exécuter, ou `null` = ne rien faire (aucun appel redondant). */
  request: AuditLoadRequest | null;
}

/** Clé d'identité d'une requête : filtres + page + taille de page. */
export function auditRequestKey(
  filters: AuditFilters,
  page: number,
  perPage: number,
): string {
  return JSON.stringify([
    filters.resourceType ?? '',
    filters.action ?? '',
    page,
    perPage,
  ]);
}

/** État initial (aucune requête émise). */
export function initialAuditPlanState(): AuditPlanState {
  return { lastKey: null };
}

/**
 * Décide — de façon PURA et testable — si une requête d'audit doit partir.
 *
 * Règles :
 *  - session non prête (`loading`/`denied`) ou jeton vide → AUCUN appel ;
 *  - même clé que la dernière requête émise → AUCUN appel (pas de boucle,
 *    pas de requête redondante) sauf `force` (rafraîchissement manuel) ;
 *  - sinon → UNE requête, et la clé devient la nouvelle référence.
 */
export function planAuditLoad(
  state: AuditPlanState,
  input: AuditPlanInput,
): AuditPlan {
  if (input.phase !== 'ready' || !input.token) {
    return { state, request: null };
  }
  const key = auditRequestKey(input.filters, input.page, input.perPage);
  if (!input.force && state.lastKey === key) {
    return { state, request: null };
  }
  return {
    state: { lastKey: key },
    request: {
      page: input.page,
      perPage: input.perPage,
      ...(input.filters.resourceType
        ? { resourceType: input.filters.resourceType }
        : {}),
      ...(input.filters.action ? { action: input.filters.action } : {}),
    },
  };
}
