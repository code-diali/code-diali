import { PaymentMethodType } from '@prisma/client';

/**
 * DISPONIBILITÉ RÉELLE d'un moyen de paiement (module PUR, testable).
 *
 * POURQUOI CE MODULE EXISTE : le checkout affichait « Aucun moyen de
 * paiement n'est actuellement actif » alors que des moyens étaient
 * « activés » côté administration. La cause : un moyen est
 * `isActive = true` (côté admin) SANS être réellement UTILISABLE par le
 * client — typiquement un virement bancaire dont les coordonnées bancaires
 * n'ont pas été saisies (l'admin a seulement.flipé l'activation), ou dont la
 * `config` porte encore le marqueur `configurationRequired` du seed.
 *
 * Un moyen « actif mais incomplet » ne peut pas être proposé au client :
 * il le ferait commander sans jamais pouvoir régler. La règle est donc
 * partagée entre l'API (liste publique, gate du checkout) et l'IHM
 * (état admin) pour qu'un seul verdict existe.
 *
 * RÈGLES :
 *  - CARTE : jamais utilisable sans prestataire réel résolvable (le
 *    simulateur de recette ne rend PAS la carte « disponible » au client ;
 *    c'est le contrôle `cardAvailable` de `PaymentSettingsService` qui
 *    tranche, hors de ce module) ;
 *  - VIREMENT / TRANSFERT : il faut des coordonnées RÉELLES (IBAN, ou
 *    bénéficiaire + banque) et pas de marqueur « non configuré » ;
 *  - les autres types : `isActive` suffit (leur configuration est déjà
 *    portée par d'autres règles métier).
 */

/** Clés de `config` acceptées pour l'IBAN / coordonnées bancaires. */
const IBAN_KEYS = ['iban', 'ibanLabel'] as const;
/** Clés de `config` acceptées pour le bénéficiaire. */
const BENEFICIARY_KEYS = ['beneficiary'] as const;
/** Clés de `config` acceptées pour le nom de la banque. */
const BANK_KEYS = ['bankName'] as const;

/** Extrait une chaîne non vide d'un objet `config` libre. */
function readString(config: PrismaConfig, keys: readonly string[]): string | null {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  const rec = config as Record<string, unknown>;
  for (const key of keys) {
    const value = rec[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** Type minimal du `config` JSON (aucune dépendance Prisma nécessaire). */
export type PrismaConfig = unknown;

/** Le `config` porte-t-il le marqueur « coordonnées non saisies » ? */
export function isUnconfiguredMarker(config: PrismaConfig): boolean {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return false;
  const rec = config as Record<string, unknown>;
  return rec.configurationRequired === true;
}

/**
 * Les coordonnées bancaires sont-elles SUFFISANTES pour un virement ?
 * IBAN seul, ou bénéficiaire + banque : sans l'un de ces deux ensembles,
 * le client ne peut pas payer.
 */
export function hasTransferCoordinates(config: PrismaConfig): boolean {
  if (isUnconfiguredMarker(config)) return false;
  const iban = readString(config, IBAN_KEYS);
  if (iban) return true;
  const beneficiary = readString(config, BENEFICIARY_KEYS);
  const bank = readString(config, BANK_KEYS);
  return Boolean(beneficiary && bank);
}

/** Types de moyen qui exigent des coordonnées bancaires. */
export function isTransferMethodType(type: PaymentMethodType | string): boolean {
  return (
    type === PaymentMethodType.BANK_TRANSFER ||
    type === PaymentMethodType.MANUAL_TRANSFER
  );
}

/**
 * Un moyen de paiement est-il réellement UTILISABLE par un client ?
 *
 * @param method   moyen de paiement (type + activation + config publique)
 * @param cardAvailable  disponibilité technique de la carte (prestataire)
 */
export function isUsablePaymentMethod(
  method: {
    type: PaymentMethodType | string;
    isActive: boolean;
    config: PrismaConfig;
  },
  cardAvailable: boolean,
): boolean {
  if (!method.isActive) return false;
  if (method.type === PaymentMethodType.CARD) return cardAvailable;
  if (isTransferMethodType(method.type)) return hasTransferCoordinates(method.config);
  return true;
}

/**
 * Moyen de paiement PUBLIC (entrée de la vue du tunnel checkout).
 */
export interface PublicPaymentMethodInput {
  id: string;
  name: string;
  type: PaymentMethodType | string;
  isActive: boolean;
  config: PrismaConfig;
  feeType?: string | null;
  feePercent?: number | null;
  feeFixedCents?: number | null;
}

/**
 * Vue PUBLIQUE d'un moyen de paiement (jamais de secret, jamais d'IBAN caché
 * pour un moyen non opérationnel).
 */
export interface PublicPaymentMethodView {
  id: string;
  name: string;
  type: string;
  config: PrismaConfig;
  feeType: string | null;
  feePercent: number | null;
  feeFixedCents: number | null;
  /**
   * true = moyen VISIBLE mais NON sélectionnable (« en attente de
   * configuration ») : il ne bloque JAMAIS les autres moyens (virement,
   * solde) et ne peut jamais être choisi par le client.
   */
  pending: boolean;
  /** Raison PUBLIQUE de l'attente (jamais de secret) — `null` si utilisable. */
  pendingReason: string | null;
}

/**
 * VUE PUBLIQUE d'un moyen de paiement pour le tunnel checkout.
 *
 * TROIS CAS (une seule règle, partagée par l'API et l'IHM) :
 *  1. moyen UTILISABLE → exposé normalement (sélectionnable) ;
 *  2. CARTE non opérationnelle → exposée PENDANT : visible, explicitement
 *     « en attente de configuration », NON sélectionnable — le client comprend
 *     pourquoi la carte n'est pas proposée, et le virement / le solde restent
 *     utilisables (la carte ne bloque JAMAIS le checkout) ;
 *  3. tout AUTRE moyen inutilisable (virement sans coordonnées bancaires) →
 *     MASQUÉ : le proposer ferait commander sans pouvoir régler.
 *
 * @param method moyen lu en base (jamais de `configEnc`)
 * @param card   `usable` = parcours carte opérationnel ; `providerAvailable`
 *               = un prestataire de carte est réellement résolvable
 */
export function publicPaymentMethodView(
  method: PublicPaymentMethodInput,
  card: { usable: boolean; providerAvailable: boolean },
): PublicPaymentMethodView | null {
  const base = {
    id: method.id,
    name: method.name,
    type: String(method.type),
    feeType: method.feeType ?? null,
    feePercent: method.feePercent ?? null,
    feeFixedCents: method.feeFixedCents ?? null,
  };
  if (
    isUsablePaymentMethod(
      { type: method.type, isActive: method.isActive, config: method.config },
      card.usable,
    )
  ) {
    return { ...base, config: method.config, pending: false, pendingReason: null };
  }
  if (method.type !== PaymentMethodType.CARD) return null;
  return {
    ...base,
    // Un moyen en attente n'expose AUCUNE configuration (rien à afficher,
    // rien à divulguer) : seule la raison publique est renvoyée.
    config: null,
    pending: true,
    pendingReason: card.providerAvailable
      ? 'le parcours « paiement par carte » n’est pas encore activé pour les commandes'
      : 'aucun fournisseur de carte n’est intégré — le paiement par carte n’est pas encore disponible',
  };
}

/**
 * VUE PUBLIQUE d'un moyen de virement réellement exploitable (coordonnées
 * bancaires réelles + moyen actif). Aucune clé secrète : c'est exactement la
 * même configuration que celle déjà exposée au client par
 * `GET /store/payment-methods` (les secrets carte vivent dans `configEnc`).
 */
export interface TransferMethodView {
  id: string;
  name: string;
  type: string;
  config: PrismaConfig;
}

/**
 * CHOIX du moyen de virement affiché au client (source UNIQUE des
 * coordonnées bancaires, pour le checkout ET pour la recharge du portefeuille).
 *
 * RÈGLE : le PREMIER moyen de virement ACTIF dont les coordonnées sont
 * RÉELLES (IBAN, ou bénéficiaire + banque — cf. `hasTransferCoordinates`).
 * Un moyen sans coordonnées, inactif ou marqué « configurationRequired » est
 * IGNORÉ : l'afficher au client serait lui proposer un virement impossible.
 */
export function pickTransferMethod(
  methods: readonly {
    id: string;
    name: string;
    type: PaymentMethodType | string;
    isActive: boolean;
    config: PrismaConfig;
  }[],
): TransferMethodView | null {
  for (const m of methods) {
    if (!m.isActive) continue;
    if (!isTransferMethodType(m.type)) continue;
    if (!hasTransferCoordinates(m.config)) continue;
    return { id: m.id, name: m.name, type: String(m.type), config: m.config };
  }
  return null;
}

/**
 * Verdict lisible pour l'ADMIN (aucun secret, jamais d'IBAN complet).
 * Explique pourquoi un moyen activé reste « en attente de configuration ».
 */
export function adminAvailabilityLabel(
  method: {
    type: PaymentMethodType | string;
    isActive: boolean;
    config: PrismaConfig;
  },
  cardAvailable: boolean,
): { usable: boolean; reason: string | null } {
  if (!method.isActive) {
    return {
      usable: false,
      reason: 'Désactivé : ce moyen n’est jamais proposé au client.',
    };
  }
  if (method.type === PaymentMethodType.CARD) {
    return cardAvailable
      ? { usable: true, reason: null }
      : {
          usable: false,
          reason:
            'En attente de configuration : aucun fournisseur de carte n’est intégré — le moyen reste visible ici mais n’est jamais proposé au client.',
        };
  }
  if (isTransferMethodType(method.type)) {
    return hasTransferCoordinates(method.config)
      ? { usable: true, reason: null }
      : {
          usable: false,
          reason:
            'En attente de configuration : les coordonnées bancaires (IBAN, ou bénéficiaire + banque) doivent être saisies avant d’activer ce moyen.',
        };
  }
  return { usable: true, reason: null };
}
