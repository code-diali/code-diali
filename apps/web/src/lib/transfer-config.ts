/**
 * ChANTIER C — lecture de la configuration PUBLIQUE d'un moyen de virement.
 *
 * UNE seule implémentation côté web (checkout, confirmation, espace client) :
 * les coordonnées affichées au client sont celles du moyen de paiement
 * configuré par l'administration (jamais un IBAN inventé, jamais une valeur
 * en dur dans l'IHM).
 *
 * Miroir exact de `transferLinesFromConfig` côté API (mêmes libellés, mêmes
 * clés écartées : `referenceNote`/`note` sont remplacées par la référence
 * normalisée = numéro de facture).
 */

/** Types de moyen de paiement par virement (déclaration possible). */
export function isTransferMethodType(type: string | undefined | null): boolean {
  return type === 'BANK_TRANSFER' || type === 'MANUAL_TRANSFER';
}

/**
 * Coordonnées/instructions lisibles d'une config de virement (une ligne par
 * entrée). Une config vide ⇒ aucune ligne (le moyen n'est pas exploitable).
 */
export function transferLines(config: unknown): string[] {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return [];
  const labels: Record<string, string> = {
    bankName: 'Banque',
    beneficiary: 'Bénéficiaire',
    iban: 'IBAN',
    ibanLabel: 'IBAN',
    bic: 'BIC',
    instructions: 'Instructions',
    details: 'Détails',
    coords: 'Coordonnées',
    text: 'Information',
  };
  const out: string[] = [];
  for (const [k, v] of Object.entries(config as Record<string, unknown>)) {
    if (k === 'referenceNote' || k === 'note') continue;
    if (typeof v !== 'string' || !v.trim()) continue;
    out.push(`${labels[k] ?? k} : ${v.trim()}`);
  }
  return out;
}

/**
 * RECHARGE DU PORTEFEUILLE PAR VIREMENT — vue « coordonnées bancaires »
 * renvoyée par `GET /client/wallet/topup/bank-details`.
 *
 * Elle décrit deux choses distinctes :
 *  - `enabled` : le parcours de recharge par virement est-il activé par l'admin ?
 *  - `configured` : des coordonnées bancaires RÉELLES sont-elles saisies ?
 *
 * Fail-closed : sans lecture réussie (null) OU sans coordonnées, le client ne
 * peut pas déposer de recharge — l'IHM ne propose jamais un virement sans
 * destination (le serveur refuse de toute façon, avant toute écriture).
 */
export interface TopupBankDetailsLike {
  enabled: boolean;
  configured: boolean;
  method?: { id?: string; name?: string; type?: string; config?: unknown } | null;
  reason?: string | null;
}

/** Lignes de coordonnées à afficher au client (vide ⇒ rien à afficher). */
export function topupBankLines(details: TopupBankDetailsLike | null | undefined): string[] {
  if (!details || !details.configured || !details.method) return [];
  return transferLines(details.method.config);
}

/**
 * Message expliquant pourquoi le dépôt est impossible, ou `null` si le dépôt
 * peut être proposé (parcours activé ET coordonnées configurées).
 */
export function topupUnavailableMessage(
  details: TopupBankDetailsLike | null | undefined,
): string | null {
  if (!details) {
    return 'Impossible de vérifier les coordonnées bancaires de la recharge — réessayez.';
  }
  if (!details.enabled) {
    return details.reason ?? 'La recharge par virement est momentanément désactivée.';
  }
  if (!details.configured) {
    return (
      details.reason ??
      'La recharge par virement n’est pas encore configurée (coordonnées bancaires absentes).'
    );
  }
  return null;
}

/**
 * Référence de virement DÉCLARÉE PAR LE CLIENT — même contrat que le serveur
 * (3 à 64 caractères après trim). Vide ⇒ pas de référence (champ facultatif).
 */
export function topupClientRefError(ref: string): string | null {
  const trimmed = (ref ?? '').trim();
  if (!trimmed) return null;
  if (trimmed.length < 3) {
    return 'La référence de virement doit comporter au moins 3 caractères.';
  }
  if (trimmed.length > 64) {
    return 'La référence de virement ne peut pas dépasser 64 caractères.';
  }
  return null;
}
