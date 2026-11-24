import { Module, forwardRef } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StoreModule } from '../store/store.module';
import { AdminWalletController } from './admin-wallet.controller';
import { ClientWalletController } from './client-wallet.controller';
import { WalletService } from './wallet.service';

/**
 * GO P6 (lot C2 - portefeuille + C3a - recharge par virement).
 * Module dédié : le service wallet est le SEUL point d'écriture de
 * `Customer.walletBalanceCents` (R-WAL-01) — PrismaModule/AuditModule sont
 * globaux, AuthModule fournit le contexte JWT des gardes.
 *
 * V1 M1 — importe StoreModule en forwardRef : `PaymentSettingsService`
 * (gate serveur des parcours de paiement) y est exporté, et StoreModule
 * importe déjà WalletModule (CheckoutService → WalletService). forwardRef
 * d'un seul côté résout le cycle (convention NestJS).
 */
@Module({
  imports: [AuthModule, forwardRef(() => StoreModule)],
  controllers: [ClientWalletController, AdminWalletController],
  providers: [WalletService],
  exports: [WalletService],
})
export class WalletModule {}
