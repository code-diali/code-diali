import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Response } from 'express';
import * as fs from 'node:fs';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtPayload } from '../auth/types';
import {
  AcceptOrderTransferDto,
  OrderTransferPageQueryDto,
  RejectOrderTransferDto,
} from './dto/order-transfer.dto';
import { OrderTransferService } from './order-transfer.service';

/**
 * ÉQUIPE — traitement des demandes de virement bancaire (commandes).
 *
 * Lecture restreinte (RolesGuard + ADMIN) : ces endpoints exposent des
 * données de paiement (références, justificatifs) — ils ne sont JAMAIS
 * accessibles au client. L'ACTE d'acceptation est le SEUL moyen d'ouvrir les
 * droits d'une commande réglée par virement : il est tracé (acteur, date,
 * commentaire, référence de rapprochement) et idempotent (une double
 * validation n'ouvre jamais deux fois les droits).
 */
@ApiTags('store/admin/order-transfer')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller('store/admin/order-transfer-requests')
export class AdminOrderTransferController {
  constructor(private readonly transfers: OrderTransferService) {}

  /** Demandes EN ATTENTE de vérification (les plus anciennes d'abord). */
  @Get()
  @ApiOperation({ summary: 'Demandes de virement en attente (ADMIN)' })
  async listPending(@Query() query: OrderTransferPageQueryDto) {
    return this.transfers.listPending(query);
  }

  /** Détail d'une demande (commande, client, montant figé, justificatif). */
  @Get(':id')
  @ApiOperation({ summary: 'Détail d’une demande de virement (ADMIN)' })
  async detail(@Param('id') id: string) {
    return this.transfers.detail(id);
  }

  /** Justificatif déposé par le client (fichier, jamais un chemin brut). */
  @Get(':id/proof')
  @ApiOperation({ summary: 'Justificatif d’une demande de virement (ADMIN)' })
  async proof(@Param('id') id: string, @Res() res: Response) {
    const proof = await this.transfers.proofForAdmin(id);
    if (!proof) {
      throw new NotFoundException('Aucun justificatif pour cette demande.');
    }
    if (!fs.existsSync(proof.absolutePath)) {
      throw new NotFoundException('Justificatif introuvable sur le disque.');
    }
    res.setHeader('Content-Type', proof.mime);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(proof.fileName)}"`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(fs.createReadStream(proof.absolutePath));
  }

  /** ACCEPTATION : l'encaissement est constaté → la commande est réglée. */
  @Post(':id/accept')
  @ApiOperation({
    summary:
      'Accepter une demande de virement (ADMIN) → confirme le règlement de la commande',
  })
  async accept(
    @CurrentUser() admin: JwtPayload,
    @Param('id') id: string,
    @Body() dto: AcceptOrderTransferDto,
  ) {
    return this.transfers.accept(id, admin, {
      bankRef: dto.bankRef,
      comment: dto.comment ?? null,
    });
  }

  /** REFUS : aucun droit ouvert, la commande reste payable. */
  @Post(':id/reject')
  @ApiOperation({
    summary: 'Refuser une demande de virement (ADMIN) — aucun droit ouvert',
  })
  async reject(
    @CurrentUser() admin: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RejectOrderTransferDto,
  ) {
    await this.transfers.reject(id, admin, { comment: dto.comment ?? null });
    return { id, status: 'REJECTED' as const };
  }
}
