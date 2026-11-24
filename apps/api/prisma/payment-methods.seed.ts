import { PaymentMethodType, Prisma, PrismaClient } from '@prisma/client';

/**
 * Définitions CANONIQUES des moyens de paiement.
 *
 * `STORE_PAYMENT_METHODS` est repris par le seed boutique historique.
 * `TEST_PAYMENT_METHODS` est réservé à la remise en état d'un environnement
 * de test : les libellés et coordonnées sont explicitement fictifs et ne
 * peuvent pas être confondus avec des instructions bancaires réelles.
 */
export interface PaymentMethodSeed {
  name: string;
  type: PaymentMethodType;
  isActive: boolean;
  displayOrder: number;
  config: Prisma.InputJsonValue;
}

export const STORE_PAYMENT_METHODS: readonly PaymentMethodSeed[] = [
  {
    name: 'Virement bancaire',
    type: PaymentMethodType.BANK_TRANSFER,
    // Référence neutre : l'admin doit saisir les coordonnées bancaires réelles
    // puis activer explicitement le moyen. Aucun faux IBAN n'est exposé.
    isActive: false,
    displayOrder: 1,
    config: {
      configurationRequired: true,
      note: 'MOYEN NON CONFIGURÉ — renseignez les coordonnées réelles puis activez-le explicitement depuis l’administration.',
    },
  },
  {
    name: 'Transfert direct',
    type: PaymentMethodType.MANUAL_TRANSFER,
    isActive: false,
    displayOrder: 2,
    config: {
      configurationRequired: true,
      instructions: 'MOYEN NON CONFIGURÉ — renseignez les instructions réelles puis activez-le explicitement depuis l’administration.',
    },
  },
  {
    name: 'Carte bancaire',
    type: PaymentMethodType.CARD,
    isActive: false,
    displayOrder: 3,
    config: {
      configurationRequired: true,
      note: 'MOYEN NON CONFIGURÉ — configurez un prestataire et les clés API avant toute activation.',
    },
  },
] as const;

/** Moyens synthétiques pour une base de test isolée — aucun paiement réel. */
export const TEST_PAYMENT_METHODS: readonly PaymentMethodSeed[] = [
  {
    name: 'Virement bancaire (TEST)',
    type: PaymentMethodType.BANK_TRANSFER,
    isActive: true,
    displayOrder: 1,
    config: {
      bankName: 'Banque fictive de test',
      beneficiary: 'CODE DIALI — COMPTE DE TEST',
      iban: 'FR00 0000 0000 0000 0000 0000 000',
      bic: 'TESTFRPP',
      details:
        'MODE TEST — coordonnées fictives. Ne jamais effectuer de virement réel.',
      referenceNote:
        'MODE TEST — utilisez uniquement une référence synthétique dans la procédure de recette.',
    },
  },
  {
    name: 'Transfert direct (TEST)',
    type: PaymentMethodType.MANUAL_TRANSFER,
    isActive: true,
    displayOrder: 2,
    config: {
      instructions:
        'MODE TEST — aucun transfert réel ne doit être effectué. Ce moyen valide uniquement le parcours de recette.',
    },
  },
  {
    name: 'Carte bancaire (TEST — désactivée)',
    type: PaymentMethodType.CARD,
    isActive: false,
    displayOrder: 3,
    config: {
      note: 'MODE TEST — carte volontairement désactivée ; aucun prestataire n’est appelé.',
    },
  },
] as const;

/**
 * Crée uniquement les moyens ABSENTS.
 *
 * Contrary to the historical store seed, an existing row is never updated:
 * re-running the repair MUST NOT reactivate or overwrite an administrator's
 * deliberate change. The unique `name` remains the idempotency key.
 */
export async function seedMissingPaymentMethods(
  prisma: Pick<PrismaClient, 'paymentMethod'>,
  methods: readonly PaymentMethodSeed[] = TEST_PAYMENT_METHODS,
): Promise<void> {
  await prisma.paymentMethod.createMany({
    data: methods.map((method) => ({
      name: method.name,
      type: method.type,
      isActive: method.isActive,
      displayOrder: method.displayOrder,
      config: method.config,
    })),
    // PostgreSQL ignore les doublons de la contrainte unique `name`.
    // Une ligne existante n'est jamais UPDATE : ni réactivation, ni
    // réécriture de config, ni changement de `updatedAt`.
    skipDuplicates: true,
  });
}
