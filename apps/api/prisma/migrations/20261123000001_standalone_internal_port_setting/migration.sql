-- GO D5 — mode autonome HTTPS (port public 443 + port d'écoute INTERNE configurable).
-- Persistance du port interne demandé par l'admin (chaîne edge :443 → internal → web:3000).
-- Singleton STRICT : une seule ligne possible (id fixe 'internal-port'), créée par l'API
-- à la première demande de basculement. Aucune table existante n'est modifiée et
-- aucune donnée existante n'est touchée (additif pur).

CREATE TYPE "InternalPortStatus" AS ENUM ('PENDING', 'APPLIED', 'FAILED');

CREATE TABLE "InternalPortSetting" (
    "id" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "status" "InternalPortStatus" NOT NULL DEFAULT 'PENDING',
    "requestId" TEXT,
    "lastError" TEXT,
    "requestedAt" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InternalPortSetting_pkey" PRIMARY KEY ("id")
);
