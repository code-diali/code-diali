import { BadRequestException, ConflictException } from '@nestjs/common';
import { ClientWalletController } from './client-wallet.controller';

/**
 * GO Q8 (item 8) — création de recharge par virement :
 *  - ÉCHEC de création → le justificatif n'étant référencé par aucune ligne,
 *    il est nettoyé (removeProof) puis l'erreur est re-propagée ;
 *  - RÉUSSITE de création puis ÉCHEC d'audit → la recharge ET son justificatif
 *    sont désormais RÉFÉRENCÉS : on ne les supprime JAMAIS (l'échec d'audit est
 *    seulement journalisé, le dépôt a réellement eu lieu).
 *
 * V1 (M1) — gate serveur « recharge par virement » (interrupteur admin) :
 * le refus arrive AVANT toute écriture (fichier justificatif inclus) ; les
 * recharges PENDING déjà créées restent, elles, validables par l'admin.
 */
describe('ClientWalletController — Q8 (preuve référencée jamais supprimée)', () => {
  const user = { sub: 'u1', email: 'alice@example.com', role: 'USER' } as never;
  const dto = { amountCents: 2500 };
  const file = {
    originalname: 'virement.pdf',
    mimetype: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4'),
  };

  let wallet: {
    ensureOwnedCustomer: jest.Mock;
    persistProof: jest.Mock;
    createRecharge: jest.Mock;
    removeProof: jest.Mock;
  };
  let audit: { record: jest.Mock };
  let paymentSettings: {
    assertEnabled: jest.Mock;
    assertTransferConfigured: jest.Mock;
    capabilities: jest.Mock;
    activeTransferMethod: jest.Mock;
  };
  let controller: ClientWalletController;

  beforeEach(() => {
    wallet = {
      ensureOwnedCustomer: jest.fn().mockResolvedValue({ id: 'c1', email: 'alice@example.com', walletBalanceCents: 0 }),
      persistProof: jest.fn().mockReturnValue({ fileName: 'proof-x.pdf', path: 'proof-x.pdf', mime: 'application/pdf' }),
      createRecharge: jest.fn().mockResolvedValue({
        id: 'rc1',
        reference: 'RCH-ABCDEF0123',
        amountCents: 2500,
        status: 'PENDING',
        createdAt: new Date('2026-10-05'),
        proofFileName: 'proof-x.pdf',
      }),
      removeProof: jest.fn(),
    };
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    paymentSettings = {
      assertEnabled: jest.fn().mockResolvedValue(undefined),
      assertTransferConfigured: jest.fn().mockResolvedValue(undefined),
      capabilities: jest.fn().mockResolvedValue({
        walletPaymentEnabled: true,
        cardOrderPaymentEnabled: false,
        cardTopupEnabled: true,
        bankTransferTopupEnabled: true,
      }),
      activeTransferMethod: jest.fn().mockResolvedValue({
        id: 'vir-1',
        name: 'Virement bancaire',
        type: 'BANK_TRANSFER',
        config: {
          beneficiary: 'CODE DIALI',
          bankName: 'Banque',
          iban: 'FR00 0000 0000',
        },
      }),
    };
    controller = new ClientWalletController(
      wallet as never,
      {} as never,
      audit as never,
      paymentSettings as never,
    );
  });

  it('création OK + audit ÉCHEC → 201 renvoyé, justificatif JAMAIS supprimé', async () => {
    audit.record.mockRejectedValue(new Error('audit PG indisponible'));

    const out = await controller.createRecharge(user, dto as never, file as never);

    expect(out.reference).toBe('RCH-ABCDEF0123');
    expect(wallet.createRecharge).toHaveBeenCalledTimes(1);
    // GO Q8 : AUCUNE suppression du justificatif déjà référencé.
    expect(wallet.removeProof).not.toHaveBeenCalled();
  });

  it('création ÉCHECEE → justificatif nettoyé (non référencé) + erreur propagée', async () => {
    wallet.createRecharge.mockRejectedValue(new Error('DB down'));

    await expect(
      controller.createRecharge(user, dto as never, file as never),
    ).rejects.toThrow('DB down');
    expect(wallet.removeProof).toHaveBeenCalledWith('proof-x.pdf');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('justificatif absent → 400 avant toute écriture', async () => {
    await expect(
      controller.createRecharge(user, dto as never, undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(wallet.persistProof).not.toHaveBeenCalled();
    expect(wallet.createRecharge).not.toHaveBeenCalled();
  });

  // V1 (M1) — le gate « recharge par virement » est un GATE SERVEUR : un
  // appel API direct subit le même refus que le bouton masqué, AVANT toute
  // écriture (justificatif jamais persisté, aucune ligne créée).
  it('interrupteur désactivé → 409 PAYMENT_METHOD_DISABLED AVANT toute écriture', async () => {
    paymentSettings.assertEnabled.mockRejectedValue(
      new ConflictException({
        message: 'Recharge du portefeuille par virement est désactivé par l’administrateur.',
        code: 'PAYMENT_METHOD_DISABLED',
        capability: 'bankTransferTopup',
      }),
    );

    await expect(
      controller.createRecharge(user, dto as never, file as never),
    ).rejects.toMatchObject({ status: 409 });
    expect(paymentSettings.assertEnabled).toHaveBeenCalledWith('bankTransferTopup');
    // AUCUNE écriture : pas de justificatif sur disque, pas de ligne, pas d'audit.
    expect(wallet.persistProof).not.toHaveBeenCalled();
    expect(wallet.ensureOwnedCustomer).not.toHaveBeenCalled();
    expect(wallet.createRecharge).not.toHaveBeenCalled();
    expect(wallet.removeProof).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('interrupteur activé (défaut V1) → le dépôt suit le parcours normal (gate consulté une fois)', async () => {
    const out = await controller.createRecharge(user, dto as never, file as never);
    expect(out.reference).toBe('RCH-ABCDEF0123');
    expect(paymentSettings.assertEnabled).toHaveBeenCalledWith('bankTransferTopup');
    expect(wallet.createRecharge).toHaveBeenCalledTimes(1);
  });

  // ── V1 M1 : coordonnées bancaires réelles + référence client ──────────────
  it('coordonnées bancaires NON configurées → 409 BANK_TRANSFER_NOT_CONFIGURED AVANT toute écriture', async () => {
    paymentSettings.assertTransferConfigured.mockRejectedValue(
      new ConflictException({
        message:
          'La recharge par virement n’est pas encore configurée : les coordonnées bancaires doivent être saisies par l’administrateur.',
        code: 'BANK_TRANSFER_NOT_CONFIGURED',
        capability: 'bankTransferTopup',
      }),
    );

    await expect(
      controller.createRecharge(user, dto as never, file as never),
    ).rejects.toMatchObject({ status: 409 });
    expect(paymentSettings.assertTransferConfigured).toHaveBeenCalledTimes(1);
    // AUCUNE écriture : ni justificatif sur disque, ni ligne, ni audit, ni solde.
    expect(wallet.persistProof).not.toHaveBeenCalled();
    expect(wallet.ensureOwnedCustomer).not.toHaveBeenCalled();
    expect(wallet.createRecharge).not.toHaveBeenCalled();
    expect(wallet.removeProof).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('la référence DÉCLARÉE PAR LE CLIENT est transmise au service (aucun crédit pour autant)', async () => {
    await controller.createRecharge(
      user,
      { ...dto, clientBankRef: 'VIR-CLIENT-01' } as never,
      file as never,
    );
    expect(wallet.createRecharge).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({
        amountCents: 2500,
        clientBankRef: 'VIR-CLIENT-01',
      }),
    );
    // Le dépôt reste PENDING : la référence client n'accorde AUCUN crédit.
    expect(wallet.createRecharge.mock.calls[0][1].proof).not.toBeNull();
  });

  it('GET topup/bank-details → coordonnées ADMIN exposées au client (fail-closed si non configuré)', async () => {
    const ok = await controller.topupBankDetails();
    expect(ok.enabled).toBe(true);
    expect(ok.configured).toBe(true);
    expect(ok.method?.id).toBe('vir-1');
    expect(ok.reason).toBeNull();

    paymentSettings.activeTransferMethod.mockResolvedValue(null);
    const ko = await controller.topupBankDetails();
    expect(ko.configured).toBe(false);
    expect(ko.method).toBeNull();
    expect(ko.reason).toContain('coordonnées bancaires');
  });
});
