-- ChANTIER C — demande de règlement d'une commande par virement bancaire.
-- Additif STRICT : une nouvelle table + un nouvel enum + deux index. Aucune
-- table existante n'est modifiée, aucune donnée existante n'est touchée, aucune
-- donnée client n'est supprimée ni réinitialisée.
--
-- Le cycle PENDING → ACCEPTED | REJECTED est contrôlé par l'API (CAS sous
-- verrou) ; `bankRef` est UNIQUE : un même encaissement bancaire ne peut
-- financer qu'une seule demande de règlement.

CREATE TYPE "OrderTransferRequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

CREATE TABLE "OrderTransferRequest" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "proofFileName" TEXT,
    "proofPath" TEXT,
    "proofMime" TEXT,
    "status" "OrderTransferRequestStatus" NOT NULL DEFAULT 'PENDING',
    "bankRef" TEXT,
    "adminActorId" TEXT,
    "adminActorEmail" TEXT,
    "decidedAt" TIMESTAMP(3),
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderTransferRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrderTransferRequest_bankRef_key" ON "OrderTransferRequest"("bankRef");
CREATE INDEX "OrderTransferRequest_orderId_idx" ON "OrderTransferRequest"("orderId");
CREATE INDEX "OrderTransferRequest_status_idx" ON "OrderTransferRequest"("status");
CREATE INDEX "OrderTransferRequest_customerId_idx" ON "OrderTransferRequest"("customerId");

ALTER TABLE "OrderTransferRequest" ADD CONSTRAINT "OrderTransferRequest_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderTransferRequest" ADD CONSTRAINT "OrderTransferRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
