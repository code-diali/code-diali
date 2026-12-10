import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  OrderStatus,
  OrderTransferRequestStatus,
  PaymentMethodType,
  Prisma,
} from '@prisma/client';
import * as path from 'node:path';
import { AuditService } from '../audit/audit.service';
import { JwtPayload } from '../auth/types';
import { PrismaService } from '../prisma/prisma.service';
import {
  createProofStore,
  type ProofStore,
  type StoredProof,
} from '../common/proof-storage';
import { CheckoutService } from './checkout.service';

/**
 * ChANTIER C — règlement d'une commande par VIREMENT BANCAIRE.
 *
 * Le parcours complet (client → équipe) :
 *
 *  1. CLIENT : après avoir choisi le virement au checkout, il déclare son
 *     virement : RÉFÉRENCE bancaire (obligatoire) + JUSTIFICATIF (optionnel).
 *     La demande est `PENDING` (« en attente de vérification »). AUCUN droit
 *     n'est ouvert : la commande reste `PENDING_PAYMENT`.
 *  2. ÉQUIPE : elle consulte les demandes en attente, vérifie le montant, la
 *     référence et le justificatif, puis ACCEPTE ou REFUSE.
 *     - ACCEPTÉ → la commande est confirmée PAYÉE dans la MÊME transaction
 *       (CAS demande `PENDING → ACCEPTED` + CAS commande
 *       `PENDING_PAYMENT → PAID`) : une double validation ne peut JAMAIS
 *       ouvrir deux fois les droits ; le déclenchement normal du traitement
 *       de la commande s'ensuit.
 *     - REFUSÉ → AUCUN droit ouvert, AUCUN crédit ; le motif est conservé et
 *       la commande reste payable (le client peut corriger et redéclarer).
 *
 * INVARIANTS :
 *  - un virement n'est JAMAIS « payé automatiquement » : seul l'ACTE
 *    humain de l'équipe (`ACCEPTED`) confirme le règlement ;
 *  - `bankRef` (référence de rapprochement bancaire constatée) est UNIQUE :
 *    un même encaissement ne finance qu'une seule demande ;
 *  - le propriétaire STRICT de la commande est exigé côté client (404 sinon) ;
 *  - chaque décision est AUDITÉE (acteur, date, commentaire).
 */

/** Types de moyen de paiement par virement (déclaration possible). */
const TRANSFER_TYPES: PaymentMethodType[] = [
  PaymentMethodType.BANK_TRANSFER,
  PaymentMethodType.MANUAL_TRANSFER,
];

/**
 * Justificatif de virement (commande) : image ou PDF, 5 Mo maximum.
 * Stocké HORS de tout répertoire public (jamais servi par le web).
 */
const TRANSFER_PROOF_DIR = path.resolve(
  process.cwd(),
  'storage',
  'order-transfer-proofs',
);

/** Vue publique d'une demande (jamais de chemin disque, jamais de secret). */
export interface TransferRequestView {
  id: string;
  orderId: string;
  reference: string;
  amountCents: number;
  currency: string;
  status: OrderTransferRequestStatus;
  proofFileName: string | null;
  bankRef: string | null;
  adminActorEmail: string | null;
  decidedAt: Date | null;
  comment: string | null;
  createdAt: Date;
}

/** Résultat d'une acceptation (équipe). */
export interface AcceptTransferResult {
  id: string;
  orderId: string;
  status: OrderTransferRequestStatus;
  bankRef: string;
  /** Statut de la commande après confirmation (PAID, ou état déjà réglé). */
  orderStatus: OrderStatus;
  /** true = la commande était déjà réglée (aucun droit ouvert une seconde fois). */
  alreadyConfirmed: boolean;
}

const VIEW_SELECT = {
  id: true,
  orderId: true,
  reference: true,
  amountCents: true,
  currency: true,
  status: true,
  proofFileName: true,
  bankRef: true,
  adminActorEmail: true,
  decidedAt: true,
  comment: true,
  createdAt: true,
} satisfies Prisma.OrderTransferRequestSelect;

@Injectable()
export class OrderTransferService {
  /** Magasin de justificatifs (contenu réel vérifié, stockage hors web). */
  private readonly proofs: ProofStore = createProofStore({
    directory: TRANSFER_PROOF_DIR,
  });

  constructor(
    private readonly prisma: PrismaService,
    private readonly checkout: CheckoutService,
    private readonly audit: AuditService,
  ) {}

  // ── Justificatif ──────────────────────────────────────────────────────────

  /** Écrit le justificatif déposé par le client (contenu réel vérifié). */
  persistProof(file: {
    originalname: string;
    mimetype: string;
    buffer?: Buffer;
  }): StoredProof {
    return this.proofs.persist(file);
  }

  /** Supprime un justificatif orphelin (jamais appelé après un succès). */
  removeProof(proofPath: string | null | undefined): void {
    this.proofs.remove(proofPath);
  }

  /** Chemin ABSOLU de lecture d'un justificatif (admin uniquement). */
  proofAbsolutePath(proofPath: string): string {
    return this.proofs.absolutePath(proofPath);
  }

  /**
   * Propriétaire STRICT de la commande : le dossier lié au compte, ou — pour
   * un dossier invité non rattaché — le même email. Une commande d'un AUTRE
   * compte est INVISIBLE (404, jamais 403 : aucune fuite d'existence).
   */
  private ownedOrder(user: JwtPayload, orderId: string) {
    return this.prisma.order.findFirst({
      where: {
        id: orderId,
        customer: {
          OR: [
            { userId: user.sub },
            { AND: [{ email: user.email }, { userId: null }] },
          ],
        },
      },
      select: {
        id: true,
        status: true,
        customerId: true,
        amountTtcCents: true,
        currency: true,
        paymentMethod: { select: { id: true, type: true, name: true } },
      },
    });
  }

  /** La commande peut-elle recevoir une déclaration de virement ? */
  private assertTransferOrder(order: {
    id: string;
    status: OrderStatus;
    paymentMethod: { id: string; type: PaymentMethodType; name: string } | null;
  }): void {
    if (order.status !== OrderStatus.PENDING_PAYMENT) {
      throw new ConflictException(
        `Commande ${order.status} : plus aucune déclaration de virement n’est acceptée.`,
      );
    }
    if (
      !order.paymentMethod ||
      !TRANSFER_TYPES.includes(order.paymentMethod.type)
    ) {
      throw new BadRequestException(
        'Cette commande n’a pas été réglée par virement bancaire.',
      );
    }
  }

  /**
   * CLIENT — déclare son virement (référence obligatoire, justificatif
   * optionnel). Une seule demande PENDING à la fois par commande : un
   * redépôt remplace la demande en attente (et son éventuel justificatif).
   */
  async declare(
    user: JwtPayload,
    orderId: string,
    input: {
      reference: string;
      proof?: { fileName: string; path: string; mime: string } | null;
    },
  ): Promise<TransferRequestView> {
    const order = await this.ownedOrder(user, orderId);
    if (!order) throw new NotFoundException('Commande introuvable.');
    this.assertTransferOrder(order);

    const reference = input.reference?.trim() ?? '';
    if (reference.length < 3 || reference.length > 120) {
      throw new BadRequestException(
        'Référence de virement invalide (3 à 120 caractères).',
      );
    }

    const { created, orphans } = await this.prisma.$transaction(async (tx) => {
      // Une seule demande PENDING par commande : les anciennes demandes en
      // attente sont marquées REJECTED (motif explicite) avant le nouveau dépôt.
      const pending = await tx.orderTransferRequest.findMany({
        where: { orderId, status: OrderTransferRequestStatus.PENDING },
        select: { id: true, proofPath: true },
      });
      await tx.orderTransferRequest.updateMany({
        where: { orderId, status: OrderTransferRequestStatus.PENDING },
        data: {
          status: OrderTransferRequestStatus.REJECTED,
          decidedAt: new Date(),
          comment: 'Remplacée par une nouvelle déclaration de virement.',
        },
      });
      // Les justificatifs des demandes REMPLACÉES deviennent orphelins : ils
      // sont supprimés APRÈS le commit (jamais pendant la transaction). Les
      // justificatifs des demandes REFUSÉES par l'équipe sont CONSERVÉS (preuve).
      const orphans = pending
        .map((p) => p.proofPath)
        .filter((p): p is string => !!p);
      const row = await tx.orderTransferRequest.create({
        data: {
          orderId: order.id,
          customerId: order.customerId,
          reference,
          amountCents: order.amountTtcCents,
          currency: order.currency,
          proofFileName: input.proof?.fileName ?? null,
          proofPath: input.proof?.path ?? null,
          proofMime: input.proof?.mime ?? null,
        },
        select: VIEW_SELECT,
      });
      return { created: row, orphans };
    });

    // Nettoyage des justificatifs orphelins (hors transaction).
    for (const orphan of orphans) {
      this.proofs.remove(orphan);
    }

    await this.audit.record({
      actorId: user.sub,
      actorEmail: user.email,
      action: 'payment.transfer.declare',
      resourceType: 'orderTransferRequest',
      resourceId: created.id,
      details: {
        orderId: order.id,
        reference,
        amountCents: created.amountCents,
        currency: created.currency,
        proofProvided: !!input.proof,
      },
    });

    return created;
  }

  /** CLIENT — historique des déclarations de virement de sa commande. */
  async listForOrder(
    user: JwtPayload,
    orderId: string,
  ): Promise<TransferRequestView[]> {
    const order = await this.ownedOrder(user, orderId);
    if (!order) throw new NotFoundException('Commande introuvable.');
    return this.prisma.orderTransferRequest.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: 'desc' },
      select: VIEW_SELECT,
    });
  }

  /** ÉQUIPE — demandes de virement en attente (avec commande + client). */
  async listPending(input: {
    page?: number;
    perPage?: number;
  }): Promise<{
    items: Array<
      TransferRequestView & {
        customer: { id: string; email: string; name: string };
        order: {
          id: string;
          productName: string;
          status: OrderStatus;
          amountTtcCents: number;
          currency: string;
        };
      }
    >;
    total: number;
    page: number;
    perPage: number;
  }> {
    const page = Math.max(1, Math.trunc(input.page ?? 1));
    const perPage = Math.min(Math.max(1, Math.trunc(input.perPage ?? 20)), 200);
    const where: Prisma.OrderTransferRequestWhereInput = {
      status: OrderTransferRequestStatus.PENDING,
    };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.orderTransferRequest.count({ where }),
      this.prisma.orderTransferRequest.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        skip: (page - 1) * perPage,
        take: perPage,
        select: {
          ...VIEW_SELECT,
          customer: { select: { id: true, email: true, name: true } },
          order: {
            select: {
              id: true,
              productName: true,
              status: true,
              amountTtcCents: true,
              currency: true,
            },
          },
        },
      }),
    ]);
    return { items, total, page, perPage };
  }

  /** ÉQUIPE — détail d'une demande (commande + client + justificatif). */
  async detail(id: string) {
    const row = await this.prisma.orderTransferRequest.findUnique({
      where: { id },
      select: {
        ...VIEW_SELECT,
        proofPath: true,
        proofMime: true,
        customer: { select: { id: true, email: true, name: true } },
        order: {
          select: {
            id: true,
            productName: true,
            status: true,
            amountTtcCents: true,
            currency: true,
            paymentMethodName: true,
          },
        },
      },
    });
    if (!row) throw new NotFoundException('Demande de virement introuvable.');
    // Le chemin disque n'est JAMAIS renvoyé au client (il ne l'est qu'à
    // l'admin via le flux de téléchargement).
    const { proofPath, ...safe } = row;
    void proofPath;
    return safe;
  }

  /**
   * ÉQUIPE — justificatif d'une demande (chemin de LECTURE, jamais exposé au
   * client). `null` = aucun justificatif déposé (il est facultatif).
   */
  async proofForAdmin(
    id: string,
  ): Promise<{
    fileName: string;
    mime: string;
    absolutePath: string;
  } | null> {
    const row = await this.prisma.orderTransferRequest.findUnique({
      where: { id },
      select: { proofPath: true, proofFileName: true, proofMime: true },
    });
    if (!row) throw new NotFoundException('Demande de virement introuvable.');
    if (!row.proofPath) return null;
    return {
      fileName: row.proofFileName ?? 'justificatif-virement',
      mime: row.proofMime ?? 'application/octet-stream',
      absolutePath: this.proofs.absolutePath(row.proofPath),
    };
  }

  /**
   * ÉQUIPE — ACCEPTATION d'une demande de virement.
   *
   * ATOMICITÉ : la validation de la demande ET la confirmation de la commande
   * se produisent dans la MÊME transaction Prisma :
   *  1. verrou `FOR UPDATE` sur la demande (sérialise les validations
   *     concurrentes de la MÊME demande) ;
   *  2. verrou `FOR UPDATE` sur la commande + contrôle qu'elle est encore
   *     payable (`PENDING_PAYMENT`) — une commande déjà réglée n'est JAMAIS
   *     ré-ouverte (pas d'encaissement double) ;
   *  3. CAS `PENDING → ACCEPTED` (une seule validation possible) ;
   *  4. confirmation serveur de la commande (`PENDING_PAYMENT → PAID`, facture
   *     payée, abonnement, provisioning) — le MÊME corps transactionnel que
   *     tout autre règlement.
   *
   * En cas d'échec ANYWHERE dans cette transaction : ROLLBACK complet (la
   * demande reste `PENDING`, la commande reste `PENDING_PAYMENT`). Aucun
   * demi-état n'est jamais committé.
   *
   * `bankRef` est UNIQUE en base : un même encaissement bancaire ne peut
   * financer qu'une seule demande (P2002 → 409, transaction avortée).
   */
  async accept(
    id: string,
    admin: { sub: string; email: string },
    input: { bankRef: string; comment?: string | null },
  ): Promise<AcceptTransferResult> {
    const ref = input.bankRef?.trim() ?? '';
    if (ref.length < 3 || ref.length > 64) {
      throw new BadRequestException(
        'Référence de rapprochement bancaire requise (3 à 64 caractères).',
      );
    }
    const comment = input.comment?.trim() || null;

    let outcome: {
      orderId: string;
      alreadyConfirmed: boolean;
      orderStatus: OrderStatus;
      confirmed: Awaited<
        ReturnType<CheckoutService['confirmOrderWithin']>
      >;
    };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        // 1. Verrou sur la DEMANDE.
        const requests = await tx.$queryRaw<
          { id: string; orderId: string; status: OrderTransferRequestStatus }[]
        >`
          SELECT id, "orderId", status FROM "OrderTransferRequest"
          WHERE id = ${id} FOR UPDATE`;
        const request = requests[0];
        if (!request) {
          throw new NotFoundException('Demande de virement introuvable.');
        }
        if (request.status !== OrderTransferRequestStatus.PENDING) {
          throw new ConflictException(
            `Demande ${request.status} : déjà traitée (aucune double validation).`,
          );
        }

        // 2. Verrou sur la COMMANDE + état payable.
        const orders = await tx.$queryRaw<{ id: string; status: OrderStatus }[]>`
          SELECT id, status FROM "Order" WHERE id = ${request.orderId} FOR UPDATE`;
        const order = orders[0];
        if (!order) {
          throw new NotFoundException('Commande introuvable.');
        }
        if (order.status !== OrderStatus.PENDING_PAYMENT) {
          throw new ConflictException(
            `Commande ${order.status} : règlement déjà confirmé ou non payable — aucun droit ouvert.`,
          );
        }

        // 3. CAS de la demande : PENDING → ACCEPTED (UNE seule fois).
        const cas = await tx.orderTransferRequest.updateMany({
          where: { id, status: OrderTransferRequestStatus.PENDING },
          data: {
            status: OrderTransferRequestStatus.ACCEPTED,
            bankRef: ref,
            adminActorId: admin.sub,
            adminActorEmail: admin.email,
            decidedAt: new Date(),
            comment,
          },
        });
        if (cas.count !== 1) {
          throw new ConflictException(
            'Demande déjà traitée (validation concurrente détectée).',
          );
        }

        // 4. Confirmation serveur de la commande — MÊME transaction.
        const confirmed = await this.checkout.confirmOrderWithin(
          tx,
          request.orderId,
          {
            source: 'admin-transfer',
            actorId: admin.sub,
            actorEmail: admin.email,
            reference: ref,
          },
        );
        return {
          orderId: request.orderId,
          alreadyConfirmed: confirmed.alreadyConfirmed,
          orderStatus: confirmed.alreadyConfirmed
            ? confirmed.order.status
            : confirmed.renewal
              ? OrderStatus.ACTIVE
              : OrderStatus.PAID,
          confirmed,
        };
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002' &&
        String((err.meta as { target?: unknown } | undefined)?.target ?? '').includes(
          'bankRef',
        )
      ) {
        // Même encaissement déjà utilisé sur une autre demande : 409 clair,
        // AUCUN droit ouvert (la transaction a été annulée).
        throw new ConflictException(
          `Encaissement bancaire déjà utilisé (référence « ${ref} ») : un virement ne peut valider qu’une seule demande.`,
        );
      }
      throw err;
    }

    // Effets post-commit (email de confirmation, lancement du provisioning) :
    // best-effort comme partout ailleurs — l'état committé est la vérité et
    // aucun échec ici ne ré-écrit le règlement (jamais de re-crédit).
    if (!outcome.alreadyConfirmed) {
      await this.checkout
        .afterConfirmOrderPaid(outcome.confirmed, outcome.orderId, {
          source: 'admin-transfer',
          actorId: admin.sub,
          actorEmail: admin.email,
          reference: ref,
        })
        .catch(() => {});
    }

    await this.audit.record({
      actorId: admin.sub,
      actorEmail: admin.email,
      action: 'payment.transfer.accept',
      resourceType: 'orderTransferRequest',
      resourceId: id,
      details: {
        orderId: outcome.orderId,
        bankRef: ref,
        orderStatus: outcome.orderStatus,
        alreadyConfirmed: outcome.alreadyConfirmed,
        comment: comment ?? undefined,
      },
    });

    return {
      id,
      orderId: outcome.orderId,
      status: OrderTransferRequestStatus.ACCEPTED,
      bankRef: ref,
      orderStatus: outcome.orderStatus,
      alreadyConfirmed: outcome.alreadyConfirmed,
    };
  }

  /**
   * ÉQUIPE — REFUS d'une demande de virement.
   *
   * AUCUN droit ouvert, AUCUN crédit, AUCUNE modification de la commande
   * (elle reste payable : le client peut corriger et redéclarer). CAS
   * `PENDING → REJECTED` : une demande déjà traitée est refusée (409). Le
   * justificatif déposé est CONSERVÉ (preuve de la demande refusée).
   */
  async reject(
    id: string,
    admin: { sub: string; email: string },
    input: { comment?: string | null },
  ): Promise<void> {
    const comment = input.comment?.trim() || null;
    const res = await this.prisma.orderTransferRequest.updateMany({
      where: { id, status: OrderTransferRequestStatus.PENDING },
      data: {
        status: OrderTransferRequestStatus.REJECTED,
        adminActorId: admin.sub,
        adminActorEmail: admin.email,
        decidedAt: new Date(),
        comment,
      },
    });
    if (res.count !== 1) {
      const row = await this.prisma.orderTransferRequest.findUnique({
        where: { id },
        select: { status: true },
      });
      if (!row) {
        throw new NotFoundException('Demande de virement introuvable.');
      }
      throw new ConflictException(`Demande ${row.status} : déjà traitée.`);
    }

    await this.audit.record({
      actorId: admin.sub,
      actorEmail: admin.email,
      action: 'payment.transfer.reject',
      resourceType: 'orderTransferRequest',
      resourceId: id,
      details: { comment: comment ?? undefined },
    });
  }
}
