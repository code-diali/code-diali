import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

/**
 * GO P2-B — CORRECTION / REMPLACEMENT du domaine personnalisé d'une commande
 * par son PROPRIÉTAIRE (espace client authentifié).
 *
 * Le contrôle effectif (FQDN strictement valide, domaine non « plateau »,
 * unicité worldwide, propriété de la commande) est fait côté serveur par
 * `CustomDomainService.changeDomain` : ce DTO ne porte que la forme.
 */
export class ChangeCustomDomainDto {
  @ApiProperty({
    description:
      "Nouveau FQDN du domaine client (ex. « mon-site.fr »). L'enregistrement A doit pointer vers l'IPv4 publique communiquée par l'API.",
  })
  @IsString()
  @MinLength(3)
  @MaxLength(253)
  customDomain!: string;
}
