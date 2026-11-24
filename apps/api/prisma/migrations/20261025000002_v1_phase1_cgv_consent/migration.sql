-- V1 Phase 1 (M4) — consentement aux conditions générales de vente.
-- Additif uniquement : chaque commande enregistre l'HORODATAGE de l'acceptation
-- (`termsAcceptedAt`) et la VERSION du texte accepté (`termsVersion`,
-- cf. `TERMS_VERSION` côté API). Les commandes existantes restent NULL :
-- aucune rétroaction, aucun consentement inventé a posteriori.

ALTER TABLE "Order" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "termsVersion" TEXT;
