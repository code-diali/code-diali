import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtModuleOptions } from '@nestjs/jwt';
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
 *
 * JwtModule est ré-enregistré ICI, exactement comme dans AuditModule : le
 * contrôleur déclare @UseGuards(JwtAuthGuard, RolesGuard), et NestJS résout
 * les dépendances d'un guard dans le module qui le déclare. Sans ce
 * enregistrement, JwtService est introuvable dans ProxyModule et l'API
 * refuse de démarrer (UnknownDependenciesException sur JwtAuthGuard).
 * Importer AuthModule serait incorrect : cela créerait un cycle
 * (Auth → Invitations/Mail → … → Proxy).
 */
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService): JwtModuleOptions => ({
        secret: config.getOrThrow<string>('jwtSecret'),
        signOptions: {
          expiresIn: (config.get<string>('jwtExpiresIn') ?? '15m') as NonNullable<
            JwtModuleOptions['signOptions']
          >['expiresIn'],
        },
      }),
    }),
  ],
  controllers: [ProxyAdminController],
  providers: [ProxyService],
  exports: [ProxyService],
})
export class ProxyModule {}
