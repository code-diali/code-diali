/**
 * Seed PAYMENT-ONLY explicite pour un environnement de test.
 *
 * Objectif : rétablir la liste publique des moyens de paiement lorsque la
 * table `PaymentMethod` est vide, sans initialiser la vitrine, les produits,
 * les taxes ou le provisionnement.
 *
 * Gardes :
 * - l'opt-in `PAYMENT_SEED_ALLOW_TEST_METHODS=true` est obligatoire ;
 * - la base cible DOIT être annoncée explicitement, porter un nom manifestement
 *   réservé à un environnement de test, et correspondre exactement à
 *   `current_database()` ;
 * - seuls les moyens ABSENTS sont créés ; un moyen existant n'est jamais
 *   réactivé ni réécrit (décision admin préservée) ;
 * - les coordonnées sont fictives et explicitement identifiées TEST ;
 * - aucun appel à un prestataire de paiement n'est effectué.
 *
 * Usage API : PAYMENT_SEED_ALLOW_TEST_METHODS=true PAYMENT_SEED_EXPECTED_DATABASE=... pnpm db:seed:payments
 * Usage ops : ./scripts/ops.sh seed-payments -e PAYMENT_SEED_ALLOW_TEST_METHODS=true -e PAYMENT_SEED_EXPECTED_DATABASE=...
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { seedMissingPaymentMethods, TEST_PAYMENT_METHODS } from './payment-methods.seed';
import {
  assertPaymentSeedConfiguration,
  assertPaymentSeedDatabaseIdentity,
  PAYMENT_SEED_ALLOW_ENV,
  PAYMENT_SEED_EXPECTED_DATABASE_ENV,
} from './payment-seed.guard';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  assertPaymentSeedConfiguration(
    process.env[PAYMENT_SEED_ALLOW_ENV],
    process.env[PAYMENT_SEED_EXPECTED_DATABASE_ENV],
  );
  const expectedDatabase = process.env[PAYMENT_SEED_EXPECTED_DATABASE_ENV]!.trim();

  const rows = await prisma.$queryRaw<Array<{ database: string }>>`
    SELECT current_database()::text AS database
  `;
  const actualDatabase = rows[0]?.database;
  assertPaymentSeedDatabaseIdentity(expectedDatabase, actualDatabase);

  await seedMissingPaymentMethods(prisma, TEST_PAYMENT_METHODS);

  const methods = await prisma.paymentMethod.findMany({
    where: { name: { in: TEST_PAYMENT_METHODS.map((method) => method.name) } },
    orderBy: { displayOrder: 'asc' },
    select: { name: true, type: true, isActive: true },
  });

  console.log(
    `Payment methods ensured in database=${actualDatabase} (count=${methods.length}, active=${methods.filter((method) => method.isActive).length}).`,
  );
  for (const method of methods) {
    console.log(
      `  - ${method.name} | type=${method.type} | active=${method.isActive}`,
    );
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
