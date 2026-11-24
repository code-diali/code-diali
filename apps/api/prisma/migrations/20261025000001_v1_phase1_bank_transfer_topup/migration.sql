-- V1 Phase 1 (M1) — interrupteur « recharge du portefeuille par virement ».
-- Additif uniquement : la colonne vit sur le singleton `PaymentSettings` avec
-- le défaut `true` (comportement existant préservé : les dépôts de recharge par
-- virement restent possibles jusqu'à désactivation explicite par l'admin).
-- Aucune ligne existante n'est modifiée ; les recharges PENDING déjà créées
-- restent validables/rejetables par l'admin (le gate ne s'applique qu'aux
-- NOUVELLES créations, comme les autres interrupteurs).

ALTER TABLE "PaymentSettings" ADD COLUMN "bankTransferTopupEnabled" BOOLEAN NOT NULL DEFAULT true;
