import { PaymentMethodType, PrismaClient } from '@prisma/client';
import {
  seedMissingPaymentMethods,
  STORE_PAYMENT_METHODS,
  TEST_PAYMENT_METHODS,
} from '../../prisma/payment-methods.seed';
import {
  assertPaymentSeedConfiguration,
  assertPaymentSeedDatabaseIdentity,
} from '../../prisma/payment-seed.guard';

type SeedRow = {
  id: string;
  name: string;
  type: PaymentMethodType;
  isActive: boolean;
  displayOrder: number;
  config: unknown;
};

describe('seed payment-only — gardes fail-closed', () => {
  it('requires an explicit test-methods opt-in', () => {
    expect(() =>
      assertPaymentSeedConfiguration(undefined, 'cdiali_test'),
    ).toThrow('must be exactly "true"');
    expect(() =>
      assertPaymentSeedConfiguration('false', 'cdiali_test'),
    ).toThrow('must be exactly "true"');
    expect(() =>
      assertPaymentSeedConfiguration('true', 'cdiali_test'),
    ).not.toThrow();
  });

  it('requires an expected database with an explicit test marker', () => {
    expect(() =>
      assertPaymentSeedConfiguration('true', undefined),
    ).toThrow('is required');
    expect(() =>
      assertPaymentSeedConfiguration('true', 'cdiali_prod'),
    ).toThrow('not manifestly a test environment');
    expect(() =>
      assertPaymentSeedConfiguration('true', 'prod_test'),
    ).toThrow('not manifestly a test environment');
    expect(() =>
      assertPaymentSeedConfiguration('true', 'icode_host_pro_wallet_e2e'),
    ).not.toThrow();
    expect(() =>
      assertPaymentSeedConfiguration('true', 'cdiali_test'),
    ).not.toThrow();
  });

  it('requires the connected database identity to match exactly', () => {
    expect(() => assertPaymentSeedDatabaseIdentity('cdiali_test', 'cdiali_test')).not.toThrow();
    expect(() => assertPaymentSeedDatabaseIdentity('cdiali_test', 'cdiali_prod')).toThrow(
      'Database identity mismatch',
    );
    expect(() => assertPaymentSeedDatabaseIdentity('cdiali_test', undefined)).toThrow(
      'Database identity mismatch',
    );
  });
});

describe('seed payment-only', () => {
  function makePrisma() {
    const rows = new Map<string, SeedRow>();
    let sequence = 0;
    const createMany = jest.fn(async (args: {
      data: Omit<SeedRow, 'id'>[];
      skipDuplicates: boolean;
    }) => {
      expect(args.skipDuplicates).toBe(true);
      let count = 0;
      for (const data of args.data) {
        if (rows.has(data.name)) continue;
        rows.set(data.name, { id: `method-${++sequence}`, ...data });
        count += 1;
      }
      return { count };
    });

    return {
      prisma: {
        paymentMethod: { createMany },
      } as unknown as Pick<PrismaClient, 'paymentMethod'>,
      rows,
      createMany,
    };
  }

  it('is idempotent and creates only the three synthetic test methods', async () => {
    const { prisma, rows, createMany } = makePrisma();

    await seedMissingPaymentMethods(prisma, TEST_PAYMENT_METHODS);
    const firstIds = [...rows.values()].map((row) => row.id);

    await seedMissingPaymentMethods(prisma, TEST_PAYMENT_METHODS);

    expect(rows.size).toBe(3);
    expect([...rows.values()].map((row) => row.id)).toEqual(firstIds);
    expect(createMany).toHaveBeenCalledTimes(2);
    expect(
      rows.get('Virement bancaire (TEST)')?.type,
    ).toBe(PaymentMethodType.BANK_TRANSFER);
    expect(rows.get('Virement bancaire (TEST)')?.isActive).toBe(true);
    expect(rows.get('Transfert direct (TEST)')?.isActive).toBe(true);
    expect(
      rows.get('Carte bancaire (TEST — désactivée)')?.isActive,
    ).toBe(false);
  });

  it('never updates an existing method, so an admin decision stays untouched', async () => {
    const { prisma, rows, createMany } = makePrisma();
    rows.set('Virement bancaire (TEST)', {
      id: 'existing-method',
      name: 'Virement bancaire (TEST)',
      type: PaymentMethodType.BANK_TRANSFER,
      isActive: false,
      displayOrder: 99,
      config: { custom: 'preserve-me' },
    });

    await seedMissingPaymentMethods(prisma, TEST_PAYMENT_METHODS);

    expect(rows.get('Virement bancaire (TEST)')).toEqual({
      id: 'existing-method',
      name: 'Virement bancaire (TEST)',
      type: PaymentMethodType.BANK_TRANSFER,
      isActive: false,
      displayOrder: 99,
      config: { custom: 'preserve-me' },
    });
    expect(createMany).toHaveBeenCalledTimes(1);
  });

  it('creates commercial reference methods inactive and without bank coordinates', async () => {
    const { prisma, rows, createMany } = makePrisma();

    await seedMissingPaymentMethods(prisma, STORE_PAYMENT_METHODS);

    expect(rows.size).toBe(3);
    expect([...rows.values()].every((row) => row.isActive === false)).toBe(true);
    expect(
      [...rows.values()].every((row) => {
        const config = row.config as { configurationRequired?: boolean };
        return config.configurationRequired === true;
      }),
    ).toBe(true);
    for (const row of rows.values()) {
      const config = row.config as Record<string, unknown>;
      expect(config).not.toHaveProperty('iban');
      expect(config).not.toHaveProperty('bic');
      expect(config).not.toHaveProperty('bankName');
      expect(config).not.toHaveProperty('beneficiary');
    }
    expect(createMany).toHaveBeenCalledTimes(1);
  });
});
