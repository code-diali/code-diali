/**
 * Résolution d'IDENTITÉ des produits pilotés par les seeds (A1).
 *
 * Règle unique partagée par `seed-store` et `seed-catalog` :
 *   ① le SLUG est la clé primaire (unique en base) ;
 *   ② les NOMS HISTORIQUES ne sont que des ALIAS de résolution — ils servent à
 *      retrouver une ligne existante, JAMAIS à en créer une seconde ;
 *   ③ aucune suppression, aucune réinitialisation de donnée administrée.
 *
 * Ce module ne fait QUE de la lecture : la décision d'écriture (création ou
 * mise à jour minimale) appartient au plan pur `planSeedProduct`.
 */
import { type Product, type PrismaClient } from '@prisma/client';
import { type ExistingSeedProduct } from '../src/config/seed-product-contract';

/**
 * Retrouve le produit portant ce slug, sinon celui portant un de ses alias
 * historiques (ordre déterministe : nom canonique, puis alias).
 */
export async function resolveProductByIdentity(
  prisma: PrismaClient,
  input: { slug: string; name: string; legacyNames?: string[] },
): Promise<Product | null> {
  const bySlug = await prisma.product.findUnique({ where: { slug: input.slug } });
  if (bySlug) return bySlug;
  for (const candidate of [input.name, ...(input.legacyNames ?? [])]) {
    const row = await prisma.product.findFirst({ where: { name: candidate } });
    if (row) return row;
  }
  return null;
}

/**
 * Le nom canonique est-il déjà porté par un AUTRE produit ?
 *
 * Cas legacy réel : l'ancien seed faisait un upsert par NOM ; la base peut donc
 * contenir DEUX lignes pour le même produit — l'une portant le slug canonique
 * (nom historique « GitHub App Deploy »), l'autre portant le nom canonique
 * (« Deploy my GitHub App ») avec un autre slug. Le renommage de la première
 * vers le nom canonique violerait alors `Product.name` @unique (P2002).
 *
 * Cette fonction est en LECTURE SEULE : elle permet au seed de CONVERGER sur
 * une seule ligne (le slug) sans détruire ni renommer à l'identique l'autre
 * produit (qui peut porter des commandes).
 */
export async function isCanonicalNameTakenByOther(
  prisma: PrismaClient,
  input: { name: string; excludeId?: string | null },
): Promise<boolean> {
  const other = await prisma.product.findFirst({
    where: {
      name: input.name,
      ...(input.excludeId ? { id: { not: input.excludeId } } : {}),
    },
    select: { id: true },
  });
  return other !== null;
}

/** Instantané comparable du produit (champs pilotés par les seeds). */
export function snapshotForSeed(p: {
  id: string;
  name: string;
  slug: string | null;
  kind: string;
  status: string;
  hidden: boolean;
  categoryId: string | null;
  packId: string | null;
  provisionModuleId: string | null;
  priceHtCents: number | null;
  billingCycle: string;
  slogan: string | null;
  shortDescription: string | null;
  displayOrder: number;
  color: string | null;
  allowEditConfig: boolean;
  installationFeeCents: number;
  taxRateId: string | null;
  freePlan: boolean;
  moduleParams: unknown;
}): ExistingSeedProduct {
  return { ...p };
}
