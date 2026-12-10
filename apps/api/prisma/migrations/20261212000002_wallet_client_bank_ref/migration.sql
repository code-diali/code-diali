-- Recharge du portefeuille par virement — référence DÉCLARÉE PAR LE CLIENT.
--
-- Additif STRICT : UNE seule colonne NULLABLE ajoutée à une table existante.
-- Aucune donnée n'est modifiée, supprimée ni réinitialisée ; les lignes
-- existantes conservent `clientBankRef = NULL` (dépôt sans référence déclarée).
--
-- Rappel du modèle (inchangé) :
--   - `clientBankRef` = libellé porté par le CLIENT sur son virement (aide au
--     rapprochement par l'équipe) — n'ouvre AUCUN droit ;
--   - `bankRef`      = référence de l'ENCAISSEMENT constaté par l'ADMIN à la
--     validation (unicité PostgreSQL : un encaissement = un seul crédit).
-- Les deux valeurs sont distinctes et complètent le dossier de rapprochement.

ALTER TABLE "WalletTransaction" ADD COLUMN "clientBankRef" TEXT;
