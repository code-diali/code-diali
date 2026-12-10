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
