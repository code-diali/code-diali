import { Module } from '@nestjs/common';
import { ProxyAdminController } from './proxy.admin.controller';
import { ProxyService } from './proxy.service';

/**
 * GO D5 — module du mode AUTONOME (HTTPS public :443 + port d'écoute interne
 * configurable par l'admin).
 *
 * Le service n'a AUCUNE dépendance optionnelle : PrismaModule et AuditModule
 * sont @Global, le service lit l'environnement via ConfigService (@Global).
 * Le module est enregistré dans AppModule : en mode GÉRÉ (Coolify) il est
 * simplement inerte (lecture seule, PATCH refusé en 409).
 */
@Module({
  controllers: [ProxyAdminController],
  providers: [ProxyService],
  exports: [ProxyService],
})
export class ProxyModule {}
