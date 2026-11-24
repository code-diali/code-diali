export const PAYMENT_SEED_ALLOW_ENV = 'PAYMENT_SEED_ALLOW_TEST_METHODS';
export const PAYMENT_SEED_EXPECTED_DATABASE_ENV = 'PAYMENT_SEED_EXPECTED_DATABASE';

const TEST_DATABASE_NAME = /(?:^|[_-])(test|recette|staging|e2e|dev)(?:[_-]|$)/i;
const PRODUCTIVE_DATABASE_NAME = /(?:^|[_-])(prod|production|live)(?:[_-]|$)/i;

/**
 * Garde fail-closed du seed payment-only.
 *
 * L'opérateur doit confirmer explicitement l'usage de méthodes TEST et la
 * connexion doit pointer vers une base dont le nom est manifestement réservé
 * à un environnement non productif. Le nom seul n'est jamais une preuve
 * suffisante : l'opt-in explicite est également obligatoire.
 */
export function assertPaymentSeedConfiguration(
  allowTestMethods: string | undefined,
  expectedDatabase: string | undefined,
): void {
  if (allowTestMethods !== 'true') {
    throw new Error(
      `${PAYMENT_SEED_ALLOW_ENV} must be exactly "true" to create synthetic payment methods.`,
    );
  }

  const expected = expectedDatabase?.trim();
  if (!expected) {
    throw new Error(
      `${PAYMENT_SEED_EXPECTED_DATABASE_ENV} is required (exact expected PostgreSQL database name).`,
    );
  }

  if (!TEST_DATABASE_NAME.test(expected) || PRODUCTIVE_DATABASE_NAME.test(expected)) {
    throw new Error(
      `Refusing synthetic payment methods: database name "${expected}" is not manifestly a test environment.`,
    );
  }
}

/** Vérifie l'identité SQL après connexion, avant toute écriture métier. */
export function assertPaymentSeedDatabaseIdentity(
  expectedDatabase: string,
  actualDatabase: string | undefined,
): void {
  if (!actualDatabase || actualDatabase !== expectedDatabase) {
    throw new Error(
      `Database identity mismatch: expected ${expectedDatabase}, connected to ${actualDatabase ?? 'unknown'}.`,
    );
  }
}
