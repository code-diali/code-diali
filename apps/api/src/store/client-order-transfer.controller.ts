import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtPayload } from '../auth/types';
import { DeclareOrderTransferDto } from './dto/order-transfer.dto';
import { OrderTransferService } from './order-transfer.service';

const PROOF_MAX_BYTES = 5 * 1024 * 1024; // 5 Mo (image ou PDF)

/**
 * CLIENT — règlement d'une commande par VIREMENT BANCAIRE.
 *
 * Le client déclare son virement (référence OBLIGATOIRE + justificatif
 * facultatif) puis suit l'état de la demande. La déclaration n'ouvre AUCUN
 * droit : la commande reste `PENDING_PAYMENT` tant que l'équipe n'a pas
 * accepté l'encaissement.
 *
 * ISOLATION : le service filtre sur le propriétaire STRICT de la commande
 * (dossier lié au compte, ou dossier invité au même email) — une commande
 * d'un autre compte répond 404 (jamais 403 : aucune fuite d'existence).
 */
@ApiTags('client/store/order-transfer')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('client/orders')
export class ClientOrderTransferController {
  constructor(private readonly transfers: OrderTransferService) {}

  /** Déclaration du virement (multipart : `reference` + `proof` facultatif). */
  @Post(':id/transfer-requests')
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
      'Déclarer mon virement bancaire pour une commande (PENDING, sans droit ouvert)',
  })
  async declare(
    @CurrentUser() user: JwtPayload,
    @Param('id') orderId: string,
    @Body() dto: DeclareOrderTransferDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    let proof: { fileName: string; path: string; mime: string } | null = null;
    try {
      if (file) proof = this.transfers.persistProof(file);
      return await this.transfers.declare(user, orderId, {
        reference: dto.reference,
        proof,
      });
    } catch (err) {
      // ÉCHEC de la déclaration : aucune ligne ne référence le fichier → on
      // le supprime (le dépôt n'a pas eu lieu).
      if (proof) this.transfers.removeProof(proof.path);
      throw err;
    }
  }

  /** Historique des déclarations de virement de MA commande. */
  @Get(':id/transfer-requests')
  @ApiOperation({ summary: 'Mes déclarations de virement pour une commande' })
  async list(
    @CurrentUser() user: JwtPayload,
    @Param('id') orderId: string,
  ) {
    return this.transfers.listForOrder(user, orderId);
  }
}
