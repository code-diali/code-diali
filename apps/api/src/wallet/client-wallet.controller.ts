import {
  BadRequestException,
  Body,
  Controller,
  forwardRef,
  Get,
  Inject,
  Logger,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma, WalletTransactionType } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtPayload } from '../auth/types';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentSettingsService } from '../store/payment-settings.service';
import { WalletService } from './wallet.service';
import { CreateRechargeDto, WalletPageQueryDto } from './dto/wallet.dto';

const PROOF_MAX_BYTES = 5 * 1024 * 1024; // 5 Mo (image ou PDF)

/** Sélecteur « historique » côté client — jamais de chemin disque ni d'acteur interne. */
const TX_SELECT = {
  id: true,
  type: true,
  amountCents: true,
  status: true,
  reference: true,
  note: true,
  methodName: true,
  proofFileName: true,
  orderId: true,
  invoiceId: true,
  createdAt: true,
  processedAt: true,
  // Référence de virement DÉCLARÉE PAR LE CLIENT (la sienne) : elle l'aide à
  // retrouver son dépôt. La référence BANCAIRE de l'admin (`bankRef`) n'est
  // JAMAIS renvoyée au client (elle reste interne à l'équipe).
  clientBankRef: true,
} satisfies Prisma.WalletTransactionSelect;

/**
 * GO P6 (lot C2 + C3a) — vues « mon portefeuille » de l'espace client.
 *
 * ISOLATION : tout est filtré sur le dossier du JWT via
 * `WalletService.ensureOwnedCustomer` (dossier lié au compte, ou lié au
 * passage si invité avec le même email ; dossier d'un AUTRE compte = conflit).
 * Une recharge dépose un justificatif (image/PDF ≤ 5 Mo) et reste `PENDING`
 * sans effet solde jusqu'à la validation admin (C3a).
 */
@ApiTags('client/wallet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('client/wallet')
export class ClientWalletController {
  private readonly logger = new Logger(ClientWalletController.name);

  constructor(
    private readonly wallet: WalletService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    // V1 M1 — gate serveur « recharge par virement » (réglage admin). Injecté
    // via forwardRef : StoreModule importe déjà WalletModule (CheckoutService →
    // WalletService), l'inverse est un cycle résolu par forwardRef (NestJS).
    @Inject(forwardRef(() => PaymentSettingsService))
    private readonly paymentSettings: PaymentSettingsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Solde de mon portefeuille (client)' })
  async getBalance(@CurrentUser() user: JwtPayload) {
    const customer = await this.wallet.ensureOwnedCustomer(user);
    return {
      customerEmail: customer.email,
      balanceCents: customer.walletBalanceCents,
      currency: 'USD',
    };
  }

  @Get('transactions')
  @ApiOperation({ summary: 'Historique de mes mouvements (client, paginé)' })
  async listTransactions(
    @CurrentUser() user: JwtPayload,
    @Query() query: WalletPageQueryDto,
  ) {
    const customer = await this.wallet.ensureOwnedCustomer(user);
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const perPage = Math.min(Math.max(1, Math.trunc(query.perPage ?? 20)), 200);
    const where = { customerId: customer.id };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.walletTransaction.count({ where }),
      this.prisma.walletTransaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * perPage,
        take: perPage,
        select: TX_SELECT,
      }),
    ]);
    return { items, total, page, perPage };
  }

  @Get('topup/bank-details')
  @ApiOperation({
    summary:
      'Coordonnées bancaires de la recharge par virement (client — configuration admin)',
  })
  async topupBankDetails() {
    // Source UNIQUE : le moyen de virement ACTIF dont les coordonnées sont
    // RÉELLES (même règle que le checkout). Aucun secret : c'est la
    // configuration PUBLIQUE déjà exposée par `GET /store/payment-methods`.
    const [caps, method] = await Promise.all([
      this.paymentSettings.capabilities(),
      this.paymentSettings.activeTransferMethod(),
    ]);
    return {
      enabled: caps.bankTransferTopupEnabled,
      configured: !!method,
      method,
      reason: !caps.bankTransferTopupEnabled
        ? 'La recharge par virement est momentanément désactivée.'
        : method
          ? null
          : 'Les coordonnées bancaires ne sont pas encore configurées.',
    };
  }

  @Post('recharges')
  @UseInterceptors(
    FileInterceptor('proof', {
      limits: { fileSize: PROOF_MAX_BYTES },
      fileFilter: (_req, file, cb) => {
        const ok =
          /^(image\/png|image\/jpeg|image\/webp|application\/pdf)$/.test(
            file.mimetype,
          );
        cb(
          ok
            ? null
            : new BadRequestException(
                'Type de justificatif refusé (PNG, JPEG, WebP ou PDF).',
              ),
          ok,
        );
      },
    }),
  )
  @ApiOperation({
    summary:
      'Déposer une recharge par virement + justificatif (PENDING, sans crédit)',
  })
  async createRecharge(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateRechargeDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('Justificatif requis (image ou PDF).');
    }
    // V1 M1 — GATE SERVEUR : la recharge par virement est un parcours
    // désactivable indépendamment (interrupteur admin). Le refus arrive
    // AVANT toute écriture (fichier justificatif inclus) ; les recharges
    // PENDING déjà créées restent validables/rejetables par l'admin.
    await this.paymentSettings.assertEnabled('bankTransferTopup');
    // MÊME RÈGLE que le checkout des commandes : sans coordonnées bancaires
    // RÉELLES configurées par l'admin, le client ne peut pas virer — le dépôt
    // est refusé AVANT toute écriture (aucune ligne, aucun fichier conservé).
    await this.paymentSettings.assertTransferConfigured();
    const customer = await this.wallet.ensureOwnedCustomer(user);
    let proof: { fileName: string; path: string; mime: string } | null = null;
    let created: Awaited<ReturnType<WalletService['createRecharge']>>;
    try {
      proof = this.wallet.persistProof(file);
      created = await this.wallet.createRecharge(customer.id, {
        amountCents: dto.amountCents,
        note: dto.note ?? null,
        // Référence de virement déclarée par le client (rapprochement équipe).
        clientBankRef: dto.clientBankRef ?? null,
        proof,
      });
    } catch (err) {
      // ÉCHEC DE CRÉATION : aucune ligne ne référence le fichier → nettoyable.
      if (proof) this.wallet.removeProof(proof.path);
      throw err;
    }
    // GO Q8 — la recharge ET son justificatif sont DÉSORMAIS RÉFÉRENCÉS en
    // base : si l'audit échoue ensuite, on ne SUPPRIME JAMAIS la preuve (elle
    // reste sur disque et sur la ligne) — l'échec est seulement journalisé,
    // le dépôt ayant réellement eu lieu.
    await this.audit
      .record({
        actorId: user.sub,
        actorEmail: user.email,
        action: 'wallet.recharge.create',
        resourceType: 'walletTransaction',
        resourceId: created.id,
        details: {
          amountCents: created.amountCents,
          reference: created.reference,
        },
      })
      .catch((err: unknown) =>
        this.logger.warn(
          `Audit wallet.recharge.create impossible (${created.id}) : ${String(err)}`,
        ),
      );
    return created;
  }
}
