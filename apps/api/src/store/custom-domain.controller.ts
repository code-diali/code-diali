import { Body, Controller, HttpException, HttpStatus, Ip, Post } from '@nestjs/common';
import { RATE, SaRateLimiter, rateKey } from '../auth/rate-limiter';
import { CustomDomainService } from './custom-domain.service';
import { CheckCustomDomainPublicDto } from './dto/check-custom-domain.dto';

/**
 * Endpoint PUBLIC de vérification du domaine personnalisé choisi au checkout.
 *
 * Lecture seule : syntaxe LDH stricte + unicité croisée (commandes vivantes,
 * déploiements, sous-domaines alloués) + refus des domaines CODE DIALI.
 * AUCUNE écriture DNS, AUCUN secret exposé : la preuve de possession est
 * l'enregistrement A du client, et les instructions ne sont délivrées qu'au
 * PROPRIÉTAIRE de la commande, via l'espace client.
 *
 * Rate-limit par IP AVANT toute lecture base (même budget que le check de
 * sous-domaine) : pas d'énumération de domaines réservés sans throttling.
 */
@Controller('store')
export class StoreCustomDomainController {
  constructor(
    private readonly customDomains: CustomDomainService,
    private readonly limiter: SaRateLimiter,
  ) {}

  @Post('custom-domain/check')
  async check(
    @Ip() ip: string | undefined,
    @Body() dto: CheckCustomDomainPublicDto,
  ): Promise<{ available: boolean; fqdn: string; reason?: string }> {
    const rl = this.limiter.consume(
      rateKey(ip, 'store-custom-domain-check'),
      RATE.subdomainCheck.limit,
      RATE.subdomainCheck.windowMs,
    );
    if (!rl.allowed) {
      throw new HttpException(
        `Trop de demandes. Réessayez dans ${Math.ceil(rl.retryAfterMs / 1000)} s.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const res = await this.customDomains.checkAvailability(dto.customDomain);
    return { available: res.available, fqdn: res.fqdn, reason: res.reason };
  }
}
