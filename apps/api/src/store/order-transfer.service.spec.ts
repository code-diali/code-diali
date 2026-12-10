import {
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import {
  OrderStatus,
  OrderTransferRequestStatus,
  PaymentMethodType,
  Prisma,
  Role,
} from '@prisma/client';
import { OrderTransferService } from './order-transfer.service';

/**
 * ChANTIER C — règlement d'une commande par virement bancaire.
 *
 * Ces tests verrouillent les INVARIANTS du parcours :
 *  - la DÉCLARATION n'ouvre AUCUN droit (montant FIGÉ côté serveur, commande
 *    inchangée, une seule demande PENDING à la fois) ;
 *  - l'ACCEPTATION est atomique (verrou + CAS sur la demande + confirmation de
 *    la commande dans la MÊME transaction) et idempotente (une double
 *    validation n'ouvre jamais deux fois les droits) ;
 *  - un REFUS n'ouvre jamais aucun droit (la commande reste payable) ;
 *  - l'isolation est stricte (une commande d'un autre compte est invisible).
 */
describe('OrderTransferService (virement bancaire de commande)', () => {
  const USER = {
    sub: 'user-1',
    email: 'client@example.com',
    role: Role.USER,
  };
  const ADMIN = {
    sub: 'admin-1',
    email: 'admin@example.com',
    role: Role.ADMIN,
  };

  const order = {
    id: 'ord-1',
    status: OrderStatus.PENDING_PAYMENT,
    customerId: 'cus-1',
    amountTtcCents: 12_300,
    currency: 'USD',
    paymentMethod: {
      id: 'pm-1',
      type: PaymentMethodType.BANK_TRANSFER,
      name: 'Virement bancaire',
    },
  };

  let prisma: {
    order: { findFirst: jest.Mock };
    orderTransferRequest: {
      findMany: jest.Mock;
      findUnique: jest.Mock;
      updateMany: jest.Mock;
      create: jest.Mock;
      count: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let tx: {
    orderTransferRequest: {
      findMany: jest.Mock;
      findUnique: jest.Mock;
      updateMany: jest.Mock;
      create: jest.Mock;
    };
    $queryRaw: jest.Mock;
  };
  let checkout: {
    confirmOrderWithin: jest.Mock;
    afterConfirmOrderPaid: jest.Mock;
  };
  let audit: { record: jest.Mock };
  let service: OrderTransferService;

  beforeEach(() => {
    prisma = {
      order: { findFirst: jest.fn() },
      orderTransferRequest: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        create: jest.fn(),
        count: jest.fn(),
      },
      $transaction: jest.fn(),
    };
    tx = {
      orderTransferRequest: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        create: jest.fn(),
      },
      $queryRaw: jest.fn(),
    };
    // La transaction est exécutée « à plat » sur le mock `tx` : ce qui compte
    // ici, c'est l'ORDRE des opérations et l'absence d'écriture après un
    // échec (le ROLLBACK réel est couvert par le e2e PostgreSQL de la CI).
    prisma.$transaction.mockImplementation(async (fn: (t: unknown) => unknown) => fn(tx));
    checkout = {
      confirmOrderWithin: jest.fn(async () => ({
        alreadyConfirmed: false,
        order: {
          id: order.id,
          status: OrderStatus.PAID,
          customerEmail: USER.email,
          customerName: 'Client',
          requestedSubdomain: null,
          amountTtcCents: order.amountTtcCents,
        },
        subscriptionAction: null,
        userId: USER.sub,
        renewal: false,
      })),
      afterConfirmOrderPaid: jest.fn(async () => undefined),
    };
    audit = { record: jest.fn(async () => undefined) };
    service = new OrderTransferService(
      prisma as never,
      checkout as never,
      audit as never,
    );
  });
  // ── Déclaration (client) ────────────────────────────────────────────────
  describe('declare', () => {
    it('refuse une commande qui n’appartient pas au compte (404, pas de fuite)', async () => {
      prisma.order.findFirst.mockResolvedValue(null);
      await expect(
        service.declare(USER, 'ord-x', { reference: 'REF-123' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuse une commande réglée par un moyen qui n’est pas un virement (400)', async () => {
      prisma.order.findFirst.mockResolvedValue({
        ...order,
        paymentMethod: { id: 'pm-2', type: PaymentMethodType.CARD, name: 'Carte' },
      });
      await expect(
        service.declare(USER, order.id, { reference: 'REF-123' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuse une commande déjà réglée (409)', async () => {
      prisma.order.findFirst.mockResolvedValue({
        ...order,
        status: OrderStatus.PAID,
      });
      await expect(
        service.declare(USER, order.id, { reference: 'REF-123' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('refuse une référence trop courte (400)', async () => {
      prisma.order.findFirst.mockResolvedValue(order);
      await expect(
        service.declare(USER, order.id, { reference: '  ' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('FIGE le montant de la commande (le client ne dicte pas le montant)', async () => {
      prisma.order.findFirst.mockResolvedValue(order);
      tx.orderTransferRequest.findMany.mockResolvedValue([]);
      tx.orderTransferRequest.updateMany.mockResolvedValue({ count: 0 });
      tx.orderTransferRequest.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'tr-1',
        ...data,
        status: OrderTransferRequestStatus.PENDING,
        proofFileName: null,
        bankRef: null,
        adminActorEmail: null,
        decidedAt: null,
        comment: null,
        createdAt: new Date('2026-12-12T00:00:00Z'),
      }));

      const res = await service.declare(USER, order.id, { reference: '  REF-123  ' });

      expect(tx.orderTransferRequest.create).toHaveBeenCalledTimes(1);
      const data = tx.orderTransferRequest.create.mock.calls[0][0].data;
      expect(data.reference).toBe('REF-123');
      expect(data.amountCents).toBe(12_300);
      expect(data.currency).toBe('USD');
      expect(data.orderId).toBe(order.id);
      expect(res.status).toBe(OrderTransferRequestStatus.PENDING);
      // La commande n'est PAS touchée par la déclaration (aucun droit ouvert).
      expect(prisma.order.findFirst).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'payment.transfer.declare' }),
      );
    });

    it('remplace la demande PENDING précédente (une seule demande en attente)', async () => {
      prisma.order.findFirst.mockResolvedValue(order);
      tx.orderTransferRequest.findMany.mockResolvedValue([
        { id: 'tr-old', proofPath: 'proof-old.png' },
      ]);
      tx.orderTransferRequest.updateMany.mockResolvedValue({ count: 1 });
      tx.orderTransferRequest.create.mockResolvedValue({
        id: 'tr-new',
        orderId: order.id,
        reference: 'REF-2',
        amountCents: 12_300,
        currency: 'USD',
        status: OrderTransferRequestStatus.PENDING,
        proofFileName: null,
        bankRef: null,
        adminActorEmail: null,
        decidedAt: null,
        comment: null,
        createdAt: new Date(),
      });

      await service.declare(USER, order.id, { reference: 'REF-2' });

      expect(tx.orderTransferRequest.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { orderId: order.id, status: OrderTransferRequestStatus.PENDING },
          data: expect.objectContaining({
            status: OrderTransferRequestStatus.REJECTED,
          }),
        }),
      );
    });
  });
  // ── Acceptation (équipe) ─────────────────────────────────────────────────
  describe('accept', () => {
    beforeEach(() => {
      tx.$queryRaw
        .mockResolvedValueOnce([
          { id: 'tr-1', orderId: order.id, status: OrderTransferRequestStatus.PENDING },
        ])
        .mockResolvedValueOnce([{ id: order.id, status: OrderStatus.PENDING_PAYMENT }]);
      tx.orderTransferRequest.updateMany.mockResolvedValue({ count: 1 });
    });

    it('exige une référence de rapprochement bancaire (400)', async () => {
      await expect(
        service.accept('tr-1', ADMIN, { bankRef: 'ab' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(checkout.confirmOrderWithin).not.toHaveBeenCalled();
    });

    it('confirme la commande dans la MÊME transaction (verrou + CAS + confirmation)', async () => {
      const res = await service.accept('tr-1', ADMIN, {
        bankRef: 'ENC-2026-001',
        comment: 'Encaissement constaté',
      });

      // Verrou sur la demande puis sur la commande (FOR UPDATE).
      expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
      // CAS de la demande : PENDING → ACCEPTED.
      expect(tx.orderTransferRequest.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'tr-1', status: OrderTransferRequestStatus.PENDING },
          data: expect.objectContaining({
            status: OrderTransferRequestStatus.ACCEPTED,
            bankRef: 'ENC-2026-001',
            adminActorId: ADMIN.sub,
            adminActorEmail: ADMIN.email,
          }),
        }),
      );
      // Confirmation serveur de la commande : MÊME transaction (tx), donc un
      // échec ROLLBACK la demande ET la commande ensemble.
      expect(checkout.confirmOrderWithin).toHaveBeenCalledTimes(1);
      expect(checkout.confirmOrderWithin).toHaveBeenCalledWith(
        tx,
        order.id,
        expect.objectContaining({ source: 'admin-transfer', actorId: ADMIN.sub }),
      );
      // Effets post-commit (email/provisioning) : APRÈS le commit seulement.
      expect(checkout.afterConfirmOrderPaid).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(OrderTransferRequestStatus.ACCEPTED);
      expect(res.alreadyConfirmed).toBe(false);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'payment.transfer.accept' }),
      );
    });

    it('refuse une demande déjà traitée (409) — AUCUN droit ouvert', async () => {
      tx.$queryRaw.mockReset();
      tx.$queryRaw.mockResolvedValueOnce([
        { id: 'tr-1', orderId: order.id, status: OrderTransferRequestStatus.ACCEPTED },
      ]);
      await expect(
        service.accept('tr-1', ADMIN, { bankRef: 'ENC-2026-002' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(checkout.confirmOrderWithin).not.toHaveBeenCalled();
    });

    it('refuse une commande déjà réglée (409) — pas d’encaissement double', async () => {
      tx.$queryRaw.mockReset();
      tx.$queryRaw
        .mockResolvedValueOnce([
          { id: 'tr-1', orderId: order.id, status: OrderTransferRequestStatus.PENDING },
        ])
        .mockResolvedValueOnce([{ id: order.id, status: OrderStatus.PAID }]);
      await expect(
        service.accept('tr-1', ADMIN, { bankRef: 'ENC-2026-003' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(checkout.confirmOrderWithin).not.toHaveBeenCalled();
    });

    it('refuse une validation concurrente (CAS à 0) — AUCUN droit ouvert', async () => {
      tx.orderTransferRequest.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.accept('tr-1', ADMIN, { bankRef: 'ENC-2026-004' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(checkout.confirmOrderWithin).not.toHaveBeenCalled();
    });

    it('refuse un encaissement déjà utilisé sur une autre demande (P2002 → 409)', async () => {
      const p2002 = new Prisma.PrismaClientKnownRequestError('unique', {
        code: 'P2002',
        clientVersion: '6.2.1',
        meta: { target: ['bankRef'] },
      });
      tx.orderTransferRequest.updateMany.mockRejectedValue(p2002);
      await expect(
        service.accept('tr-1', ADMIN, { bankRef: 'ENC-DUPLIQUEE' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(checkout.confirmOrderWithin).not.toHaveBeenCalled();
    });
  });
  // ── Refus (équipe) ───────────────────────────────────────────────────────
  describe('reject', () => {
    it('refuse la demande sans JAMAIS ouvrir de droit', async () => {
      prisma.orderTransferRequest.updateMany.mockResolvedValue({ count: 1 });
      await service.reject('tr-1', ADMIN, { comment: 'Aucun encaissement reçu' });

      expect(prisma.orderTransferRequest.updateMany).toHaveBeenCalledWith({
        where: { id: 'tr-1', status: OrderTransferRequestStatus.PENDING },
        data: expect.objectContaining({
          status: OrderTransferRequestStatus.REJECTED,
          comment: 'Aucun encaissement reçu',
          adminActorId: ADMIN.sub,
          adminActorEmail: ADMIN.email,
        }),
      });
      // AUCUNE confirmation de commande, AUCUN mouvement de fonds.
      expect(checkout.confirmOrderWithin).not.toHaveBeenCalled();
      expect(checkout.afterConfirmOrderPaid).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'payment.transfer.reject' }),
      );
    });

    it('refuse une demande déjà traitée (409)', async () => {
      prisma.orderTransferRequest.updateMany.mockResolvedValue({ count: 0 });
      prisma.orderTransferRequest.findUnique.mockResolvedValue({
        status: OrderTransferRequestStatus.ACCEPTED,
      });
      await expect(
        service.reject('tr-1', ADMIN, { comment: 'x' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(checkout.confirmOrderWithin).not.toHaveBeenCalled();
    });

    it('404 sur une demande inexistante', async () => {
      prisma.orderTransferRequest.updateMany.mockResolvedValue({ count: 0 });
      prisma.orderTransferRequest.findUnique.mockResolvedValue(null);
      await expect(
        service.reject('tr-missing', ADMIN, {}),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ── Isolation (client) ───────────────────────────────────────────────────
  describe('listForOrder', () => {
    it('renvoie 404 sur une commande d’un autre compte (aucune fuite)', async () => {
      prisma.order.findFirst.mockResolvedValue(null);
      await expect(service.listForOrder(USER, 'ord-x')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.orderTransferRequest.findMany).not.toHaveBeenCalled();
    });

    it('liste les déclarations de MA commande', async () => {
      prisma.order.findFirst.mockResolvedValue(order);
      prisma.orderTransferRequest.findMany.mockResolvedValue([]);
      const res = await service.listForOrder(USER, order.id);
      expect(res).toEqual([]);
      expect(prisma.orderTransferRequest.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { orderId: order.id } }),
      );
    });
  });
});
