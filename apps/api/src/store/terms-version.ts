/**
 * V1 (M4) — version des conditions générales de vente acceptées au checkout.
 *
 * Chaque commande enregistre `Order.termsAcceptedAt` (horodatage) ET
 * `Order.termsVersion` (cette valeur) : le consentement est prouvable et
 * relié au texte accepté.
 *
 * ⚠ RÈGLE : cette valeur DOIT être mise à jour à chaque publication d'une
 * nouvelle version des CGV (page /cgv). Tant que `status` vaut `'draft'`,
 * AUCUNE commande payante ne peut être vendue comme définitive : le texte
 * n'est pas juridiquement opposable (blocage maintenu, plan V1 Phase 4 /
 * GO H — cf. `docs/AUDIT-COMMERCIALISATION-CODE-DIALI.md`, ANO-P1-02).
 *
 * INVARIANT (vérifié par `terms-version.spec.ts` et au chargement du module) :
 *   - `status === 'published'` ⇒ `publishedAt` renseigné ET version sans
 *     « draft »/« brouillon » ;
 *   - `status === 'draft'`     ⇒ `publishedAt === null`.
 *
 * La version affichée côté Web doit rester identique : elle est dupliquée dans
 * `apps/web/src/lib/legal.ts` et un test de contrat casse la suite en cas de
 * divergence (le Web ne peut pas importer ce module Nest).
 */

export type TermsStatus = 'draft' | 'published';

export interface TermsDescriptor {
  /** Identifiant versionné du texte (ex. `cgv-2026-10-draft`). */
  readonly version: string;
  /** `draft` = texte non définitif ; `published` = version opposable. */
  readonly status: TermsStatus;
  /** Date de publication (ISO 8601) — `null` tant que le texte est un brouillon. */
  readonly publishedAt: string | null;
  /** Libellé affichable, jamais « définitif » quand `status` vaut `draft`. */
  readonly label: string;
}

/** Descripteur courant des CGV. À éditer en un seul endroit. */
export const TERMS: TermsDescriptor = {
  version: 'cgv-2026-10-draft',
  status: 'draft',
  publishedAt: null,
  label: 'Brouillon — en cours de validation',
};

/** Version consignée sur chaque commande (`Order.termsVersion`). */
export const TERMS_VERSION = TERMS.version;

/** Vrai si le texte en vigueur est une version publiée (opposable). */
export function isTermsPublished(terms: TermsDescriptor = TERMS): boolean {
  return terms.status === 'published';
}

/**
 * Vérifie la cohérence d'un descripteur de CGV.
 *
 * Objectif : rendre IMPOSSIBLE la présentation d'un brouillon comme un texte
 * définitif (version « draft » marquée publiée, ou publication sans date).
 * Lève une erreur explicite — jamais un `true` silencieux.
 */
export function assertTermsConsistent(terms: TermsDescriptor = TERMS): void {
  const looksLikeDraft = /draft|brouillon/i.test(terms.version);

  if (terms.status === 'published') {
    if (terms.publishedAt === null) {
      throw new Error(
        `CGV incohérentes : version « ${terms.version} » publiée sans date de publication.`,
      );
    }
    if (looksLikeDraft) {
      throw new Error(
        `CGV incohérentes : version « ${terms.version} » ne peut pas être publiée (marqueur brouillon).`,
      );
    }
    if (!/^\d{4}-\d{2}-\d{2}/.test(terms.publishedAt)) {
      throw new Error(
        `CGV incohérentes : date de publication « ${terms.publishedAt} » non ISO 8601.`,
      );
    }
    return;
  }

  if (terms.publishedAt !== null) {
    throw new Error(
      `CGV incohérentes : version « ${terms.version} » au statut brouillon porte une date de publication.`,
    );
  }
}

// Échoue au démarrage plutôt que de servir un état incohérent (fail-closed).
assertTermsConsistent();
