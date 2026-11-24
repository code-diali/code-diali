import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Corps de POST /store/admin/orders/:id/confirm-deployment (E3.13-C1).
 *
 * `reason` est FACULTATIF mais validé (longueur bornée) et audité. Aucun
 * booléen de contournement (pas de `force`), aucun identifiant d'infra, aucune
 * preuve fournie par l'entrée HTTP : la preuve est RELUE côté serveur.
 */
export class ConfirmDeploymentProofDto {
  @ApiPropertyOptional({
    description: "Motif administratif de la reprise du proof-gate (audit)",
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
