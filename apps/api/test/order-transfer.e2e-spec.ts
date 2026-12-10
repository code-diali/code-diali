import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as cookieParser from 'cookie-parser';
import * as bcrypt from 'bcryptjs';
import * as fs from 'node:fs';
import * as path from 'node:path';
import request = require('supertest');
import { OrderStatus, PaymentMethodType, Role } from '@prisma/client';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';
import { GlobalPrefix } from './../src/config/constants';
import { SaRateLimiter } from './../src/auth/rate-limiter';
import { MailTransportFactory } from './../src/mail/mail-transport.factory';
import {
  PanelTransport,
  PanelTransportFactory,
} from './../src/servers/panel-transport.factory';

// Sweep (timer) OFF : aucune ligne de ce test ne dépend du sweep.
process.env.ORDER_SWEEP_ENABLED = 'false';
// Simulateur de recette OFF : aucun paiement n'est simulé ici.
delete process.env.PAYMENT_SIMULATOR_ENABLED;

/**
 * ChANTIER C — règlement d'une commande par VIREMENT BANCAIRE (e2e).
 *
 * Parcours complet, sur une base PostgreSQL réelle :
 *
 *  A. isolation + RBAC (401 anonyme, 403 client sur l'espace équipe,
 *     404 sur la commande d'un AUTRE compte — jamais 403 : aucune fuite) ;
 *  B. déclaration client : référence obligatoire, montant FIGÉ côté serveur,
 *     justificatif OPTIONNEL mais réel (magic bytes), AUCUN droit ouvert
 *     (la commande reste `PENDING_PAYMENT`), remplacement d'une déclaration
 *     en attente ;
 *  C. lecture équipe : liste des demandes en attente + détail SANS chemin
 *     disque ; REFUS = aucun droit ouvert, la commande reste payable ;
 *  D. ACCEPTATION atomique : la demande ET la commande sont confirmées dans
 *     la MÊME transaction, `bankRef` UNIQUE (un encaissement = une demande),
 *     double validation impossible (409) ;
 *  E. traçabilité : audit `payment.transfer.*` + historique client.
 *
 * Aucun réseau réel : MailTransportFactory + PanelTransportFactory stubbés.
 */
describe('Règlement d’une commande par virement bancaire (e2e, Chantier C)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let limiter: SaRateLimiter;

  const uid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  const adminEmail = `otadmin_${uid}@example.com`;
  const aliceEmail = `otalice_${uid}@example.com`;
  const bobEmail = `otbob_${uid}@example.com`;
  const password = 'password123';

  let adminToken = '';
  let aliceToken = '';
  let bobToken = '';

  let productId = '';
  let transferMethodId = '';
  let transferMethodName = '';
  let aliceCustomerId = '';
  let bobCustomerId = '';

  /** Commande d'Alice réglée par virement (PENDING_PAYMENT). */
  let aliceOrderId = '';
  /** Seconde commande d'Alice (unicité du `bankRef`). */
  let aliceOrder2Id = '';
  /** Commande d'Alice réglée par carte (aucune déclaration possible). */
  let aliceCardOrderId = '';
  /** Commande d'Alice déjà réglée (aucune déclaration possible). */
  let alicePaidOrderId = '';
  /** Commande de Bob (isolation). */
  let bobOrderId = '';

  const requestIds: string[] = [];
  const proofPaths: string[] = [];
  /** Commandes créées à la volée (tests d'unicité) — supprimées en fin de suite. */
  const extraOrderIds: string[] = [];

  const mailTransportStub = { sendMail: jest.fn().mockResolvedValue(undefined) };
  const mailFactoryStub = {
    create: jest.fn().mockReturnValue(mailTransportStub),
  };
  const fakePanelFactory: PanelTransportFactory = {
    create: (): PanelTransport => ({}) as PanelTransport,
  } as unknown as PanelTransportFactory;

  // Vrai PNG (1×1) : les tests vérifient la SIGNATURE, pas le nom de fichier.
  const PNG_1PX = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );

  async function login(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post(`/${GlobalPrefix}/auth/login`)
      .send({ email, password })
      .expect(201);
    return res.body.accessToken as string;
  }

  /** Commande créée en base (bypass checkout : fixtures déterministes). */
  async function createOrder(input: {
    customerId: string;
    email: string;
    paymentMethodId: string | null;
    paymentMethodName: string | null;
    status?: OrderStatus;
    amountCents?: number;
  }): Promise<string> {
    const amount = input.amountCents ?? 1500;
    const order = await prisma.order.create({
      data: {
        customerId: input.customerId,
        customerName: 'Client OT',
        customerEmail: input.email,
        productId,
        productName: `ot-produit-${uid}`,
        status: input.status ?? OrderStatus.PENDING_PAYMENT,
        amountHtCents: amount,
        taxAmountCents: 0,
        amountTtcCents: amount,
        currency: 'USD',
        paymentMethodId: input.paymentMethodId,
        paymentMethodName: input.paymentMethodName,
      },
    });
    return order.id;
  }

  /** Déclaration client (JSON, sans justificatif). */
  function declare(token: string, orderId: string, reference: string) {
    return request(app.getHttpServer())
      .post(`/${GlobalPrefix}/client/orders/${orderId}/transfer-requests`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reference });
  }

  /** Déclaration client AVEC justificatif (multipart). */
  function declareWithProof(
    token: string,
    orderId: string,
    reference: string,
    attach: { buffer: Buffer; filename: string; contentType?: string },
  ) {
    const req = request(app.getHttpServer())
      .post(`/${GlobalPrefix}/client/orders/${orderId}/transfer-requests`)
      .set('Authorization', `Bearer ${token}`)
      .field('reference', reference);
    req.attach('proof', attach.buffer, {
      filename: attach.filename,
      contentType: attach.contentType ?? 'image/png',
    });
    return req;
  }

  async function orderStatus(orderId: string): Promise<OrderStatus | null> {
    const row = await prisma.order.findUnique({
      where: { id: orderId },
      select: { status: true },
    });
    return row?.status ?? null;
  }

  // ── Boot + fixtures ────────────────────────────────────────────────────────
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransportFactory)
      .useValue(mailFactoryStub)
      .overrideProvider(PanelTransportFactory)
      .useValue(fakePanelFactory)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix(GlobalPrefix);
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
    limiter = moduleRef.get(SaRateLimiter);
    limiter.reset();

    const mkUser = async (email: string, role: Role, name: string) =>
      prisma.user.create({
        data: {
          email,
          name,
          passwordHash: await bcrypt.hash(password, 10),
          role,
        },
      });
    const alice = await mkUser(aliceEmail, Role.USER, 'Alice OT');
    const bob = await mkUser(bobEmail, Role.USER, 'Bob OT');
    await mkUser(adminEmail, Role.ADMIN, 'Admin OT');

    const aliceCustomer = await prisma.customer.create({
      data: { email: aliceEmail, name: 'Alice OT', userId: alice.id },
    });
    const bobCustomer = await prisma.customer.create({
      data: { email: bobEmail, name: 'Bob OT', userId: bob.id },
    });
    aliceCustomerId = aliceCustomer.id;
    bobCustomerId = bobCustomer.id;

    const product = await prisma.product.create({
      data: {
        name: `ot-produit-${uid}`,
        slug: `ot-produit-${uid}`,
        priceHtCents: 1500,
      },
    });
    productId = product.id;

    const transfer = await prisma.paymentMethod.create({
      data: {
        name: `Virement OT ${uid}`,
        type: PaymentMethodType.BANK_TRANSFER,
        isActive: true,
        config: {
          beneficiary: 'CODE DIALI',
          bankName: 'Banque OT',
          iban: 'FR00 0000 0000 0000 0000 0000 000',
        },
      },
    });
    transferMethodId = transfer.id;
    transferMethodName = transfer.name;

    // Une carte ACTIVE mais SANS prestataire (parcours carte désactivé par
    // défaut) : elle reste « en attente de configuration » côté client.
    const card = await prisma.paymentMethod.create({
      data: {
        name: `Carte OT ${uid}`,
        type: PaymentMethodType.CARD,
        isActive: true,
      },
    });

    aliceOrderId = await createOrder({
      customerId: aliceCustomerId,
      email: aliceEmail,
      paymentMethodId: transferMethodId,
      paymentMethodName: transferMethodName,
    });
    aliceOrder2Id = await createOrder({
      customerId: aliceCustomerId,
      email: aliceEmail,
      paymentMethodId: transferMethodId,
      paymentMethodName: transferMethodName,
      amountCents: 2500,
    });
    aliceCardOrderId = await createOrder({
      customerId: aliceCustomerId,
      email: aliceEmail,
      paymentMethodId: card.id,
      paymentMethodName: card.name,
    });
    alicePaidOrderId = await createOrder({
      customerId: aliceCustomerId,
      email: aliceEmail,
      paymentMethodId: transferMethodId,
      paymentMethodName: transferMethodName,
      status: OrderStatus.PAID,
    });
    bobOrderId = await createOrder({
      customerId: bobCustomerId,
      email: bobEmail,
      paymentMethodId: transferMethodId,
      paymentMethodName: transferMethodName,
    });

    adminToken = await login(adminEmail);
    aliceToken = await login(aliceEmail);
    bobToken = await login(bobEmail);
  });

  beforeEach(() => {
    limiter.reset();
  });

  afterAll(async () => {
    await prisma.orderTransferRequest
      .deleteMany({ where: { id: { in: requestIds } } })
      .catch(() => {});
    await prisma.order
      .deleteMany({
        where: {
          id: {
            in: [
              aliceOrderId,
              aliceOrder2Id,
              aliceCardOrderId,
              alicePaidOrderId,
              bobOrderId,
              ...extraOrderIds,
            ],
          },
        },
      })
      .catch(() => {});
    await prisma.auditLog
      .deleteMany({
        where: {
          OR: [
            {
              action: { startsWith: 'payment.transfer.' },
              actorEmail: { in: [adminEmail, aliceEmail] },
            },
            {
              action: 'auth.login',
              actorEmail: { in: [adminEmail, aliceEmail, bobEmail] },
            },
          ],
        },
      })
      .catch(() => {});
    await prisma.customer
      .deleteMany({ where: { email: { in: [aliceEmail, bobEmail] } } })
      .catch(() => {});
    await prisma.user
      .deleteMany({ where: { email: { in: [adminEmail, aliceEmail, bobEmail] } } })
      .catch(() => {});
    await prisma.paymentMethod
      .deleteMany({ where: { name: { endsWith: uid } } })
      .catch(() => {});
    await prisma.product
      .deleteMany({ where: { name: `ot-produit-${uid}` } })
      .catch(() => {});
    const dir = path.resolve(process.cwd(), 'storage', 'order-transfer-proofs');
    for (const p of proofPaths) {
      try {
        fs.unlinkSync(path.join(dir, path.basename(p)));
      } catch {
        /* déjà absent */
      }
    }
    delete process.env.ORDER_SWEEP_ENABLED;
    await app.close();
  });

  // ── A — isolation & RBAC ──────────────────────────────────────────────────
  describe('A — isolation & RBAC', () => {
    it('A1 — 401 anonyme sur les endpoints client et équipe', async () => {
      await request(app.getHttpServer())
        .get(`/${GlobalPrefix}/client/orders/${aliceOrderId}/transfer-requests`)
        .expect(401);
      await request(app.getHttpServer())
        .get(`/${GlobalPrefix}/store/admin/order-transfer-requests`)
        .expect(401);
      await request(app.getHttpServer())
        .post(`/${GlobalPrefix}/store/admin/order-transfer-requests/inexistant/accept`)
        .send({ bankRef: 'BANK-1' })
        .expect(401);
    });

    it('A2 — 403 : un client ne peut pas administrer les demandes', async () => {
      await request(app.getHttpServer())
        .get(`/${GlobalPrefix}/store/admin/order-transfer-requests`)
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(403);
    });

    it('A3 — 404 : la commande d’un AUTRE compte est invisible (jamais 403)', async () => {
      await declare(bobToken, aliceOrderId, `VIR-BOB-${uid}`).expect(404);
      await request(app.getHttpServer())
        .get(`/${GlobalPrefix}/client/orders/${aliceOrderId}/transfer-requests`)
        .set('Authorization', `Bearer ${bobToken}`)
        .expect(404);
      // Rien n'a été créé du côté d'Alice.
      expect(
        await prisma.orderTransferRequest.count({ where: { orderId: aliceOrderId } }),
      ).toBe(0);
    });
  });

  // ── B — déclaration client ─────────────────────────────────────────────────
  describe('B — déclaration du virement (aucun droit ouvert)', () => {
    it('B1 — déclaration valide → PENDING, montant figé, commande NON réglée', async () => {
      const res = await declare(aliceToken, aliceOrderId, `VIR-A-${uid}`).expect(201);
      requestIds.push(res.body.id);
      expect(res.body.status).toBe('PENDING');
      // Le montant est FIGÉ côté serveur (le client ne l'influence pas).
      expect(res.body.amountCents).toBe(1500);
      expect(res.body.currency).toBe('USD');
      expect(res.body.orderId).toBe(aliceOrderId);
      expect(res.body.bankRef).toBeNull();
      // Aucun droit ouvert : la commande reste en attente de règlement.
      expect(await orderStatus(aliceOrderId)).toBe(OrderStatus.PENDING_PAYMENT);
    });

    it('B2 — référence invalide → 400, rien n’est créé', async () => {
      await declare(aliceToken, aliceOrder2Id, 'x').expect(400);
      expect(
        await prisma.orderTransferRequest.count({ where: { orderId: aliceOrder2Id } }),
      ).toBe(0);
    });

    it('B3 — commande NON réglée par virement → 400 ; commande déjà réglée → 409', async () => {
      await declare(aliceToken, aliceCardOrderId, `VIR-CARTE-${uid}`).expect(400);
      await declare(aliceToken, alicePaidOrderId, `VIR-PAYEE-${uid}`).expect(409);
      expect(
        await prisma.orderTransferRequest.count({
          where: { orderId: { in: [aliceCardOrderId, alicePaidOrderId] } },
        }),
      ).toBe(0);
    });

    it('B4 — justificatif réel (PNG) : stocké hors public, jamais de chemin exposé', async () => {
      const res = await declareWithProof(
        aliceToken,
        aliceOrder2Id,
        `VIR-PROOF-${uid}`,
        { buffer: PNG_1PX, filename: 'virement.png' },
      ).expect(201);
      requestIds.push(res.body.id);
      // Le nom STOCKÉ est ALÉATOIRE (`proof-<hex>.<ext>`) : le nom d'origine
      // du client n'est JAMAIS réutilisé (aucune traversée de chemin possible)
      // et rien ne trahit le nom qu'il avait choisi.
      expect(res.body.proofFileName).not.toBe('virement.png');
      expect(res.body.proofFileName).toMatch(/^proof-[0-9a-f]{16}\.png$/);
      expect(res.body.proofFileName).not.toContain('/');
      expect(res.body.proofFileName).not.toContain('\\');

      const row = await prisma.orderTransferRequest.findUniqueOrThrow({
        where: { id: res.body.id },
      });
      expect(row.proofPath).toBeTruthy();
      expect(row.proofMime).toBe('image/png');
      proofPaths.push(row.proofPath!);

      const storageDir = path.resolve(process.cwd(), 'storage', 'order-transfer-proofs');
      expect(fs.existsSync(path.join(storageDir, path.basename(row.proofPath!)))).toBe(true);
      // Q8 — JAMAIS dans un répertoire public (jamais servi par le web).
      expect(
        fs.existsSync(
          path.join(
            path.resolve(process.cwd(), 'public', 'order-transfer-proofs'),
            path.basename(row.proofPath!),
          ),
        ),
      ).toBe(false);
      // Le chemin disque n'est JAMAIS renvoyé au client.
      expect(res.body.proofPath).toBeUndefined();
      expect(res.body.proofMime).toBeUndefined();
    });

    it('B5 — justificatif FAUX (contenu non signé) → 400, aucune demande créée', async () => {
      const before = await prisma.orderTransferRequest.count({
        where: { orderId: bobOrderId },
      });
      await declareWithProof(bobToken, bobOrderId, `VIR-FAUX-${uid}`, {
        buffer: Buffer.from('ceci nest pas une image'),
        filename: 'faux.png',
      }).expect(400);
      expect(
        await prisma.orderTransferRequest.count({ where: { orderId: bobOrderId } }),
      ).toBe(before);
    });

    it('B6 — une nouvelle déclaration REMPLACE la demande en attente', async () => {
      const list = await request(app.getHttpServer())
        .get(`/${GlobalPrefix}/client/orders/${aliceOrderId}/transfer-requests`)
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      expect(list.body.length).toBe(1);
      const firstId = list.body[0].id;

      const res = await declare(aliceToken, aliceOrderId, `VIR-A2-${uid}`).expect(201);
      requestIds.push(res.body.id);
      expect(res.body.id).not.toBe(firstId);

      const first = await prisma.orderTransferRequest.findUniqueOrThrow({
        where: { id: firstId },
      });
      expect(first.status).toBe('REJECTED');
      expect(first.comment).toBeTruthy();
      // La commande n'est toujours pas réglée.
      expect(await orderStatus(aliceOrderId)).toBe(OrderStatus.PENDING_PAYMENT);
    });
  });

  // ── C — lecture équipe & refus ────────────────────────────────────────────
  describe('C — lecture équipe & refus (aucun droit ouvert)', () => {
    it('C1 — liste admin : demandes en attente + détail SANS chemin disque', async () => {
      const list = await request(app.getHttpServer())
        .get(`/${GlobalPrefix}/store/admin/order-transfer-requests`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(list.body.total).toBeGreaterThan(0);
      const item = list.body.items.find(
        (i: { orderId: string }) => i.orderId === aliceOrderId,
      );
      expect(item).toBeTruthy();
      expect(item.customer.email).toBe(aliceEmail);
      expect(item.order.status).toBe(OrderStatus.PENDING_PAYMENT);
      expect(item.proofPath).toBeUndefined();

      const detail = await request(app.getHttpServer())
        .get(`/${GlobalPrefix}/store/admin/order-transfer-requests/${item.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(detail.body.id).toBe(item.id);
      expect(detail.body.proofPath).toBeUndefined();
    });

    it('C2 — refus : motif conservé, commande TOUJOURS payable, re-refus → 409', async () => {
      const declared = await declare(bobToken, bobOrderId, `VIR-BOB-${uid}`).expect(201);
      requestIds.push(declared.body.id);

      await request(app.getHttpServer())
        .post(`/${GlobalPrefix}/store/admin/order-transfer-requests/${declared.body.id}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ comment: 'Référence introuvable sur le relevé.' })
        .expect(201);

      const row = await prisma.orderTransferRequest.findUniqueOrThrow({
        where: { id: declared.body.id },
      });
      expect(row.status).toBe('REJECTED');
      expect(row.comment).toBe('Référence introuvable sur le relevé.');
      expect(row.adminActorEmail).toBe(adminEmail);
      // Aucun droit ouvert : la commande reste payable.
      expect(await orderStatus(bobOrderId)).toBe(OrderStatus.PENDING_PAYMENT);

      // Re-refus : 409.
      await request(app.getHttpServer())
        .post(`/${GlobalPrefix}/store/admin/order-transfer-requests/${declared.body.id}/reject`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ comment: 'encore' })
        .expect(409);

      // Après un refus, le client peut corriger et redéclarer.
      const again = await declare(bobToken, bobOrderId, `VIR-BOB2-${uid}`).expect(201);
      requestIds.push(again.body.id);
      expect(again.body.status).toBe('PENDING');
    });
  });

  // ── D — acceptation atomique ───────────────────────────────────────────────
  describe('D — acceptation (règlement confirmé, atomique)', () => {
    it('D1 — référence de rapprochement OBLIGATOIRE', async () => {
      const declared = await declare(aliceToken, aliceOrderId, `VIR-D-${uid}`).expect(201);
      requestIds.push(declared.body.id);
      await request(app.getHttpServer())
        .post(`/${GlobalPrefix}/store/admin/order-transfer-requests/${declared.body.id}/accept`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(400);
      // La demande reste en attente (aucun demi-état).
      const row = await prisma.orderTransferRequest.findUniqueOrThrow({
        where: { id: declared.body.id },
      });
      expect(row.status).toBe('PENDING');
    });

    it('D2 — acceptation → demande ACCEPTED + commande PAYÉE (une seule fois)', async () => {
      const declared = await declare(aliceToken, aliceOrderId, `VIR-D2-${uid}`).expect(201);
      requestIds.push(declared.body.id);
      const bankRef = `BANK-${uid}`;
      const res = await request(app.getHttpServer())
        .post(`/${GlobalPrefix}/store/admin/order-transfer-requests/${declared.body.id}/accept`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ bankRef, comment: 'Encaissement constaté.' })
        .expect(201);
      expect(res.body.status).toBe('ACCEPTED');
      expect(res.body.bankRef).toBe(bankRef);
      expect(res.body.orderStatus).toBe(OrderStatus.PAID);
      expect(res.body.alreadyConfirmed).toBe(false);

      const row = await prisma.orderTransferRequest.findUniqueOrThrow({
        where: { id: declared.body.id },
      });
      expect(row.status).toBe('ACCEPTED');
      expect(row.bankRef).toBe(bankRef);
      expect(row.adminActorEmail).toBe(adminEmail);
      expect(row.decidedAt).toBeTruthy();
      expect(await orderStatus(aliceOrderId)).toBe(OrderStatus.PAID);

      // Double validation : 409 (aucun droit ouvert une seconde fois).
      await request(app.getHttpServer())
        .post(`/${GlobalPrefix}/store/admin/order-transfer-requests/${declared.body.id}/accept`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ bankRef: `${bankRef}-2` })
        .expect(409);
    });

    it('D3 — `bankRef` UNIQUE : un encaissement ne finance qu’une seule demande', async () => {
      const bankRef = `BANK-UNIQUE-${uid}`;
      // Deux commandes NEUVES : la commande du bloc D2 est déjà RÉGLÉE (une
      // commande réglée n'accepte plus de déclaration) et la commande du bloc B
      // porte déjà une demande en attente.
      const orderA = await createOrder({
        customerId: aliceCustomerId,
        email: aliceEmail,
        paymentMethodId: transferMethodId,
        paymentMethodName: transferMethodName,
        amountCents: 1700,
      });
      const orderB = await createOrder({
        customerId: aliceCustomerId,
        email: aliceEmail,
        paymentMethodId: transferMethodId,
        paymentMethodName: transferMethodName,
        amountCents: 1800,
      });
      extraOrderIds.push(orderA, orderB);

      const first = await declare(aliceToken, orderA, `VIR-U1-${uid}`).expect(201);
      requestIds.push(first.body.id);
      await request(app.getHttpServer())
        .post(`/${GlobalPrefix}/store/admin/order-transfer-requests/${first.body.id}/accept`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ bankRef })
        .expect(201);

      // Seconde commande, MÊME encaissement → refus + rollback complet.
      const second = await declare(aliceToken, orderB, `VIR-U2-${uid}`).expect(201);
      requestIds.push(second.body.id);
      await request(app.getHttpServer())
        .post(`/${GlobalPrefix}/store/admin/order-transfer-requests/${second.body.id}/accept`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ bankRef })
        .expect(409);

      const row = await prisma.orderTransferRequest.findUniqueOrThrow({
        where: { id: second.body.id },
      });
      expect(row.status).toBe('PENDING');
      expect(row.bankRef).toBeNull();
      // La commande reste payable (aucun demi-état committé).
      expect(await orderStatus(orderB)).toBe(OrderStatus.PENDING_PAYMENT);
    });
  });

  // ── E — traçabilité ───────────────────────────────────────────────────────
  describe('E — traçabilité', () => {
    it('E1 — audit : declare / accept / reject tracés avec l’acteur', async () => {
      const actions = await prisma.auditLog.findMany({
        where: {
          action: { startsWith: 'payment.transfer.' },
          actorEmail: { in: [adminEmail, aliceEmail] },
        },
        select: { action: true, actorEmail: true, resourceType: true },
      });
      const kinds = actions.map((a) => a.action);
      expect(kinds).toContain('payment.transfer.declare');
      expect(kinds).toContain('payment.transfer.accept');
      expect(kinds).toContain('payment.transfer.reject');
      for (const a of actions) {
        expect(a.resourceType).toBe('orderTransferRequest');
      }
    });

    it('E2 — historique client : les décisions sont visibles, sans chemin disque', async () => {
      const res = await request(app.getHttpServer())
        .get(`/${GlobalPrefix}/client/orders/${aliceOrderId}/transfer-requests`)
        .set('Authorization', `Bearer ${aliceToken}`)
        .expect(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(0);
      for (const item of res.body) {
        expect(item.proofPath).toBeUndefined();
        expect(['PENDING', 'ACCEPTED', 'REJECTED']).toContain(item.status);
      }
      const accepted = res.body.find(
        (i: { status: string }) => i.status === 'ACCEPTED',
      );
      expect(accepted).toBeTruthy();
      expect(accepted.bankRef).toBeTruthy();
    });
  });
});
