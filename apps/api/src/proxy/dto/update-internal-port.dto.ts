import { IsInt, Max, Min } from 'class-validator';
import { INTERNAL_PORT_BOUNDS } from '../proxy.constants';

/**
 * GO D5 — demande de basculement du port d'écoute INTERNE (mode autonome).
 *
 * Mêmes bornes que le validateur métier (`validateInternalPort`) : double
 * protection, une valeur hors bornes est rejetée avant toute écriture.
 * Le port public (443) n'est PAS modifiable : il n'existe aucun DTO pour lui.
 */
export class UpdateInternalPortDto {
  @IsInt()
  @Min(INTERNAL_PORT_BOUNDS.min)
  @Max(INTERNAL_PORT_BOUNDS.max)
  port!: number;
}
