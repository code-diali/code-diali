/**
 * CHANTIER C — sélection des moyens de paiement (tunnel checkout).
 *
 * RÈGLE UNIQUE : un moyen « en attente de configuration » (carte sans
 * prestataire, par exemple) reste VISIBLE pour expliquer au client pourquoi
 * il n'est pas proposé, mais il n'est JAMAIS sélectionnable et ne bloque
 * JAMAIS les autres voies de règlement (virement bancaire, solde du
 * portefeuille).
 *
 * Module PUR (aucune dépendance React) → testable par le script
 * `scripts/payment-methods-tests.mjs` (même patron que `form-dirty-tests.mjs`).
 */

/** Forme minimale d'un moyen de paiement PUBLIC (vue `GET /store/payment-methods`). */
export interface PublicPaymentMethodLike {
  id: string;
  name: string;
  type: string;
  /** true = moyen visible mais NON sélectionnable. */
  pending?: boolean;
  /** Raison publique de l'attente (jamais de secret). */
  pendingReason?: string | null;
}

/** Un moyen est-il sélectionnable par le client ? */
export function isSelectablePaymentMethod(method: PublicPaymentMethodLike): boolean {
  return method.pending !== true;
}

/**
 * Sépare les moyens UTILISABLES des moyens « en attente de configuration ».
 * Un moyen en attente ne disparaît pas de l'écran : il est affiché à part.
 */
export function splitPaymentMethods<T extends PublicPaymentMethodLike>(
  methods: readonly T[] | null | undefined,
): { usable: T[]; pending: T[] } {
  const usable: T[] = [];
  const pending: T[] = [];
  for (const m of methods ?? []) {
    if (isSelectablePaymentMethod(m)) usable.push(m);
    else pending.push(m);
  }
  return { usable, pending };
}

/**
 * Moyen sélectionné par défaut : le choix courant s'il est toujours
 * UTILISABLE, sinon le PREMIER moyen utilisable, sinon `''` (aucun moyen).
 * Un moyen « en attente de configuration » ne peut JAMAIS être présélectionné.
 */
export function defaultPaymentMethodId<T extends PublicPaymentMethodLike>(
  methods: readonly T[] | null | undefined,
  current?: string | null,
): string {
  const { usable } = splitPaymentMethods(methods);
  if (current && usable.some((m) => m.id === current)) return current;
  return usable[0]?.id ?? '';
}

/**
 * Libellé public d'un moyen « en attente de configuration » (une seule
 * formulation, partagée par toutes les pages).
 */
export function pendingPaymentLabel(method: PublicPaymentMethodLike): string {
  const reason = typeof method.pendingReason === 'string' ? method.pendingReason.trim() : '';
  return reason
    ? `En attente de configuration — ${reason}`
    : 'En attente de configuration';
}