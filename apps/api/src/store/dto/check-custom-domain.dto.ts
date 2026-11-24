import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';

/**
 * GO P1/P2-B — vérification PUBLIQUE de la disponibilité d'un domaine
 * personnalisé (FQDN déjà possédé par le client). La syntaxe et l'unicité
 * sont contrôlées côté serveur ; AUCUNE preuve ni secret de possession n'est
 * exposé par cet endpoint (la preuve de possession est l'enregistrement A
 * pointé par le client vers l'IP publique du serveur d'hébergement).
 */
export class CheckCustomDomainPublicDto {
  @ApiProperty({
    description: 'FQDN complet du domaine client (ex. « mon-site.fr »).',
  })
  @IsString()
  @MaxLength(253)
  customDomain!: string;
}
