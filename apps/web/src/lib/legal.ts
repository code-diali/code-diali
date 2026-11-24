/**
 * Registre des documents légaux publics — CODE DIALI.
 *
 * Ce fichier est la source de vérité CÔTÉ WEB pour :
 *  - les liens de pied de page (`<LegalLinks />`) ;
 *  - le statut affiché de chaque document (brouillon / publié) ;
 *  - la liste des informations juridiques encore manquantes.
 *
 * ⚠ La version des CGV est DUPLIQUÉE depuis
 * `apps/api/src/store/terms-version.ts` (le Web ne peut pas importer un module
 * Nest). Un test de contrat côté API
 * (`apps/api/src/store/terms-version.spec.ts`) vérifie que `TERMS_VERSION` et
 * `TERMS_STATUS` sont identiques des deux côtés : toute divergence casse la
 * suite de tests. Ne jamais modifier l'un sans l'autre.
 *
 * ⚠ Tant que `TERMS_STATUS === 'draft'`, aucun écran ne doit présenter ces
 * textes comme définitifs ni comme validés par un juriste.
 */

export type LegalStatus = 'draft' | 'published';

export interface LegalDocument {
  /** Route publique du document. */
  href: string;
  /** Titre complet (h1 de la page). */
  title: string;
  /** Libellé court pour les liens de pied de page. */
  shortTitle: string;
  status: LegalStatus;
  version: string;
  /** Date de révision du brouillon (ISO 8601) — pas une date de publication. */
  updatedAt: string;
  /** Objet du document, en une phrase. */
  summary: string;
}

/** Doit rester identique à `TERMS_VERSION` (apps/api/src/store/terms-version.ts). */
export const TERMS_VERSION = 'cgv-2026-10-draft';

/** Doit rester identique à `TERMS.status` (apps/api/src/store/terms-version.ts). */
export const TERMS_STATUS: LegalStatus = 'draft';

/** Date de révision de la présente série de brouillons. */
export const LEGAL_DRAFT_DATE = '2026-10-28';

/** Libellé unique des avertissements « brouillon ». */
export const DRAFT_LABEL = 'Brouillon — non validé juridiquement';

/** Vrai si le document n'est pas une version opposable. */
export function isDraft(status: LegalStatus): boolean {
  return status === 'draft';
}

export const LEGAL_DOCS: readonly LegalDocument[] = [
  {
    href: '/cgv',
    title: 'Conditions générales de vente',
    shortTitle: 'CGV',
    status: TERMS_STATUS,
    version: TERMS_VERSION,
    updatedAt: LEGAL_DRAFT_DATE,
    summary: 'Règles applicables aux commandes et aux services hébergés.',
  },
  {
    href: '/confidentialite',
    title: 'Politique de confidentialité',
    shortTitle: 'Confidentialité',
    status: 'draft',
    version: 'confidentialite-2026-10-draft',
    updatedAt: LEGAL_DRAFT_DATE,
    summary: 'Traitement des données personnelles et exercice de vos droits.',
  },
  {
    href: '/mentions-legales',
    title: 'Mentions légales',
    shortTitle: 'Mentions légales',
    status: 'draft',
    version: 'mentions-legales-2026-10-draft',
    updatedAt: LEGAL_DRAFT_DATE,
    summary: 'Identification de l’éditeur et de l’hébergeur du site.',
  },
  {
    href: '/cookies',
    title: 'Politique de cookies et de stockage local',
    shortTitle: 'Cookies',
    status: 'draft',
    version: 'cookies-2026-10-draft',
    updatedAt: LEGAL_DRAFT_DATE,
    summary: 'Cookies strictement nécessaires et stockage local du navigateur.',
  },
] as const;

/**
 * Informations indispensables qui NE PEUVENT PAS être inventées.
 *
 * Chaque entrée doit être fournie par le responsable de la publication avant
 * qu’un document puisse passer au statut `published`. Les pages concernées
 * affichent un marqueur explicite `[À COMPLÉTER : …]` au même endroit.
 */
export interface MissingLegalInfo {
  /** Identifiant stable (utilisable dans un suivi). */
  id: string;
  /** Information attendue. */
  label: string;
  /** Document(s) où l’information apparaît. */
  usedIn: readonly string[];
  /** Pourquoi elle est obligatoire / utile. */
  why: string;
}

export const MISSING_LEGAL_INFORMATION: readonly MissingLegalInfo[] = [
  {
    id: 'raison-sociale',
    label: 'Raison sociale et dénomination commerciale',
    usedIn: ['/mentions-legales', '/cgv', '/confidentialite'],
    why: 'Identification de l’éditeur et du cocontractant.',
  },
  {
    id: 'forme-juridique',
    label: 'Forme juridique (SARL, SAS, SA, auto-entrepreneur, etc.)',
    usedIn: ['/mentions-legales'],
    why: 'Mention légale obligatoire.',
  },
  {
    id: 'capital-social',
    label: 'Montant du capital social (si applicable)',
    usedIn: ['/mentions-legales'],
    why: 'Mention légale obligatoire pour les sociétés.',
  },
  {
    id: 'siege-social',
    label: 'Adresse complète du siège social',
    usedIn: ['/mentions-legales', '/cgv', '/confidentialite'],
    why: 'Identification, juridiction compétente, contact légal.',
  },
  {
    id: 'immatriculation',
    label: 'Numéro d’immatriculation (RCS, registre du commerce local ou équivalent)',
    usedIn: ['/mentions-legales'],
    why: 'Mention légale obligatoire.',
  },
  {
    id: 'tva',
    label: 'Numéro de TVA intracommunautaire ou identifiant fiscal équivalent',
    usedIn: ['/mentions-legales', '/cgv'],
    why: 'Facturation et mention légale.',
  },
  {
    id: 'directeur-publication',
    label: 'Nom du directeur de la publication',
    usedIn: ['/mentions-legales'],
    why: 'Mention légale obligatoire.',
  },
  {
    id: 'contact-legal',
    label: 'Adresse e-mail et numéro de téléphone de contact légal',
    usedIn: ['/mentions-legales', '/cgv', '/confidentialite'],
    why: 'Exercice des droits et réclamations.',
  },
  {
    id: 'hebergeur',
    label: 'Nom, adresse et téléphone de l’hébergeur du site',
    usedIn: ['/mentions-legales'],
    why: 'Mention légale obligatoire.',
  },
  {
    id: 'mediateur',
    label: 'Médiateur de la consommation compétent (nom et coordonnées)',
    usedIn: ['/cgv'],
    why: 'Obligation d’information du consommateur.',
  },
  {
    id: 'retractation',
    label: 'Délai et modalités du droit de rétractation applicable',
    usedIn: ['/cgv'],
    why: 'Information précontractuelle du consommateur.',
  },
  {
    id: 'durees-conservation',
    label: 'Durées de conservation des données, par catégorie',
    usedIn: ['/confidentialite'],
    why: 'Obligation RGPD (minimisation et limitation de conservation).',
  },
  {
    id: 'destinataires',
    label: 'Destinataires et sous-traitants des données (hébergement, e-mail, paiement)',
    usedIn: ['/confidentialite'],
    why: 'Information RGPD sur les destinataires.',
  },
  {
    id: 'transferts',
    label: 'Transferts hors UE éventuels et garanties associées',
    usedIn: ['/confidentialite'],
    why: 'Information RGPD sur les transferts.',
  },
  {
    id: 'dpo',
    label: 'Coordonnées du délégué à la protection des données (si désigné)',
    usedIn: ['/confidentialite'],
    why: 'Point de contact RGPD.',
  },
  {
    id: 'autorite-controle',
    label: 'Autorité de contrôle compétente (CNIL ou équivalent local)',
    usedIn: ['/confidentialite'],
    why: 'Information sur le droit de réclamation.',
  },
  {
    id: 'droit-applicable',
    label: 'Droit applicable et juridiction compétente',
    usedIn: ['/cgv'],
    why: 'Clause contractuelle essentielle.',
  },
  {
    id: 'sla',
    label: 'Engagements de disponibilité, sauvegardes et réversibilité',
    usedIn: ['/cgv'],
    why: 'Conditions du service d’hébergement.',
  },
  {
    id: 'resiliation',
    label: 'Modalités de résiliation et de suppression de compte',
    usedIn: ['/cgv', '/confidentialite'],
    why: 'Droit de résiliation et sort des données.',
  },
  {
    id: 'date-entree-vigueur',
    label: 'Date d’entrée en vigueur de la version publiée des CGV',
    usedIn: ['/cgv'],
    why: 'Opposabilité de la version acceptée (Order.termsVersion).',
  },
] as const;

/** Informations manquantes pour un document donné. */
export function missingInfoFor(href: string): readonly MissingLegalInfo[] {
  return MISSING_LEGAL_INFORMATION.filter((i) => i.usedIn.includes(href));
}
