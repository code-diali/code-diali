import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/**
 * CHANTIER C — DTOs du règlement d'une commande par virement bancaire.
 *
 * Le client déclare son virement (référence OBLIGATOIRE, justificatif
 * facultatif) ; l'équipe l'accepte (référence de rapprochement bancaire
 * OBLIGATOIRE + commentaire facultatif) ou la refuse (commentaire
 * facultatif). Aucune de ces requêtes ne porte de montant : celui-ci est
 * FIGÉ côté serveur à la déclaration (le client ne peut pas l'influencer).
 */

/** CLIENT — déclaration d'un virement pour une commande. */
export class DeclareOrderTransferDto {
  /** Référence du virement (côté banque du client) — 3 à 120 caractères. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  reference!: string;
}

/** ÉQUIPE — acceptance d'une demande de virement. */
export class AcceptOrderTransferDto {
  /**
   * Référence de rapprochement bancaire CONSTATÉE (unicité garantie en base :
   * un même encaissement ne finance qu'une seule demande).
   */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  bankRef!: string;

  /** Commentaire de l'équipe (observation, motif de rapprochement…). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
}

/** ÉQUIPE — refus d'une demande de virement (aucun droit ouvert). */
export class RejectOrderTransferDto {
  /** Motif du refus (conservé sur la demande, visible du client). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
}

/** Pagination stricte (convention du dépôt : page=0 → 400, perPage borné). */
export class OrderTransferPageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  perPage?: number;
}
