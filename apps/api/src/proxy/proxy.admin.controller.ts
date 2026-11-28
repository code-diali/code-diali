import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { JwtPayload } from '../auth/types';
import { UpdateInternalPortDto } from './dto/update-internal-port.dto';
import { InternalPortView, ProxyService } from './proxy.service';

/**
 * GO D5 — pilotage admin du port d'écoute INTERNE du mode autonome.
 *
 * STRICTEMENT ADMIN (JwtAuthGuard + RolesGuard + Roles(ADMIN), mêmes guards
 * que ./admin/security et ./store/reconcile). Aucun endpoint public.
 *
 * En mode GÉRÉ (Coolify), le GET reste informatif (lecture seule) et le PATCH
 * répond 409 : le déploiement Coolify n'expose jamais de proxy autonome.
 */
@ApiTags('admin/proxy')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@Controller('admin/proxy')
export class ProxyAdminController {
  constructor(private readonly proxy: ProxyService) {}

  @Get('internal-port')
  @ApiOperation({
    summary:
      'Read the internal listener port state (mode, desired/active/applied, chain reachability) — ADMIN',
  })
  get(): Promise<InternalPortView> {
    return this.proxy.getView();
  }

  @Patch('internal-port')
  @ApiOperation({
    summary:
      'Request an internal listener port change (standalone mode only, no API restart) — ADMIN',
  })
  update(
    @Body() dto: UpdateInternalPortDto,
    @CurrentUser() actor: JwtPayload,
  ): Promise<InternalPortView> {
    return this.proxy.update(dto, { sub: actor.sub, email: actor.email });
  }
}
