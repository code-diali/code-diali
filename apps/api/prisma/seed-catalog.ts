// Réparation + catalogue + auto-vérification de la CHAÎNE de liaison store.
//
// Chaîne cible (règle owner) : PRODUCT → (categoryId) → CATEGORY
//   → (recommendedPackId) → PACK → (deploymentModuleId) → MODULE (B) → SERVER.
// Provisioning lit EXACTEMENT `order.product.pack.deploymentModule.server` :
// si un maillon manque (pack.deploymentModuleId NULL, produit sans moduleParams,
// serveur sans jeton), l'app n'est JAMAIS créée sur Coolify.
//
// IDEMPOTENT — ne SUPPRIME JAMAIS de donnée : upsert par clés métier uniques
// (module.code, pack.name, category.name, product.slug/name, method.code).
//
// À la fin : SELF-CHECK — pour chaque produit ACTIVE non-hidden, on résout la
// chaîne complète et on affirme qu'elle aboutit à un serveur COOLIFY avec
// apiBaseUrl + jeton. Exit != 0 si un produit est cassé (la « liaison correcte »
// est alors à corriger). Aucune suppression n'est jamais effectuée.
import 'dotenv/config';
import { Prisma, PrismaClient, ProductStatus, BillingCycle } from '@prisma/client';
import { resolveDefaultRepoUrl } from '../src/config/default-repo-url';
import { classifyCatalogProduct, summarizeCatalogLinkage } from '../src/config/catalog-linkage';
import {
  API_NODE_STARTER_REPO_URL,
  DEPLOY_GITHUB_APP_APP_NAME,
  DEPLOY_GITHUB_APP_BRANCH,
  DEPLOY_GITHUB_APP_BUILD_PACK,
  DEPLOY_GITHUB_APP_IS_STATIC,
  DEPLOY_GITHUB_APP_LEGACY_NAMES,
  DEPLOY_GITHUB_APP_NAME,
  DEPLOY_GITHUB_APP_PUBLISH_DIRECTORY,
  DEPLOY_GITHUB_APP_REPO_URL,
  DEPLOY_GITHUB_APP_SHORT_DESCRIPTION,
  DEPLOY_GITHUB_APP_SLUG,
  DEPLOY_GITHUB_APP_SLOGON,
  HOSTING_PRODUCT_KIND,
  type RepoPolicy,
  type SeedModuleParamsDefaults,
  planSeedProduct,
} from '../src/config/seed-product-contract';
import { resolveProductByIdentity, isCanonicalNameTakenByOther, snapshotForSeed } from './seed-product-resolver';

const prisma = new PrismaClient();

/**
 * Dépôt de démarrage (guide) — URL lue dans l'ENVIRONNEMENT uniquement.
 *
 * AUCUNE valeur par défaut n'est imposée par le code : le produit accepte
 * N'IMPORTE QUELLE URL de guide. `DEFAULT_REPO_URL` absente ⇒ chaîne vide ⇒
 * la clé `repoUrl` est simplement ABSENTE des moduleParams (l'admin la
 * renseigne dans « Application par défaut »). Aucun dépôt n'est inventé.
 */
const DEFAULT_REPO = resolveDefaultRepoUrl();
if (!DEFAULT_REPO) {
  console.warn(
    '  ⚠ DEFAULT_REPO_URL absent(e) : aucun dépôt de démarrage pré-rempli (renseignez DEFAULT_REPO_URL ou l’admin dans « Application par défaut »).',
  );
}

async function moduleByCode(code: string) {
  return prisma.deploymentModule.findFirst({ where: { code } });
}
async function methodByCode(code: string) {
  return prisma.provisionMethod.findUnique({ where: { code } });
}
async function taxByName(name: string) {
  return prisma.taxRate.findFirst({ where: { name } });
}

/** Assure qu'un pack pointe bien sur le module (chaîne PACK→MODULE). */
async function linkPackToModule(packName: string, moduleId: string) {
  const pack = await prisma.hostingPack.upsert({
    where: { name: packName },
    update: { deploymentModuleId: moduleId },
    create: {
      name: packName,
      description: `Pack « ${packName} » relié au module de déploiement.`,
      ramMb: 512,
      cpuCores: 1,
      maxApps: 2,
      status: 'ACTIVE',
      deploymentModuleId: moduleId,
    },
  });
  console.log(`  pack "${packName}" → module ${moduleId.slice(-6)}`);
  return pack;
}

/**
 * Assure qu'un produit est lié à sa catégorie, son pack, sa méthode et porte les
 * moduleParams nécessaires à la création d'app Coolify.
 *
 * IDENTITÉ (A1) — la clé primaire est le SLUG (unique en base) : le produit est
 * résolu par slug, puis par alias historiques. Les deux seeds écrivent donc
 * TOUJOURS la MÊME ligne : aucun doublon, aucun orphelin, aucune violation de
 * la contrainte unique `Product_slug_key`.
 *
 * ÉCRITURE MINIMALE (A1/A2/A7) — le plan n'écrit QUE les champs qui diffèrent :
 * un seed rejoué ne renomme rien, ne recâble rien et ne restaure aucune valeur
 * administrée.
 */
async function upsertProduct(params: {
  name: string;
  slug: string;
  /** Alias historiques : servent à RÉSOUDRE une ligne existante (jamais à en créer une seconde). */
  legacyNames?: string[];
  kind: string;
  categoryName: string;
  packName: string;
  methodCode: string;
  priceCents: number;
  billingCycle: BillingCycle;
  slogan?: string;
  shortDescription?: string;
  isStatic?: boolean;
  /** Dépôt SPÉCIFIQUE au produit (prioritaire) ; absent = dépôt de guide. */
  repoUrl?: string | null;
  branch?: string;
  buildPack?: string;
  /** `null` = aucune publication d'un sous-dossier de build (dépôt servi brut). */
  publishDirectory?: string | null;
  appName?: string;
}) {
  const category = await prisma.productCategory.upsert({
    where: { name: params.categoryName },
    update: { recommendedPackId: undefined }, // laissé tel quel si déjà posé
    create: { name: params.categoryName },
  });
  // Lien CATEGORY→PACK : le pack recommandé de la catégorie.
  const recommended = await prisma.hostingPack.findFirst({ where: { name: params.packName } });
  if (recommended) {
    await prisma.productCategory.update({ where: { id: category.id }, data: { recommendedPackId: recommended.id } });
    console.log(`  catégorie "${params.categoryName}" → pack recommandé "${params.packName}"`);
  }
  const pack = await prisma.hostingPack.findFirst({ where: { name: params.packName } });
  const method = await methodByCode(params.methodCode);
  if (!pack) throw new Error(`Pack introuvable : ${params.packName}`);
  if (!method) throw new Error(`Méthode introuvable : ${params.methodCode}`);

  // ── Résolution de l'IDENTITÉ (A1) ────────────────────────────────────
  // slug d'abord (clé primaire unique), puis alias historiques : une ligne
  // créée par une version antérieure du seed est ADOPTÉE, jamais dupliquée.
  const existing = await resolveProductByIdentity(prisma, {
    slug: params.slug,
    name: params.name,
    legacyNames: params.legacyNames,
  });
  // A1 (bis) — nom canonique déjà porté par une AUTRE ligne legacy → renommage
  // omis (P2002 évité), aucun produit détruit ni renommé à l'identique.
  const nameAvailable = existing
    ? !(await isCanonicalNameTakenByOther(prisma, {
        name: params.name,
        excludeId: existing.id,
      }))
    : true;
  if (!nameAvailable) {
    console.warn(
      `  ⚠ Un autre produit porte déjà le nom « ${params.name} » : renommage omis ` +
        '(aucune violation d’unicité, aucune suppression).',
    );
  }

  // ── Contrat de dépôt (A2) ────────────────────────────────────────────
  // ① dépôt SPÉCIFIQUE au produit ⇒ contrat fonctionnel « imposed » : le
  //    seed le réimpose (famille démonstration statique / backend Node) ;
  // ② sinon ⇒ dépôt de GUIDE : la valeur ADMINISTRÉE valide est PRÉSERVÉE et
  //    DEFAULT_REPO_URL ne sert qu'en cas d'absence (rien n'est inventé).
  const repoPolicy: RepoPolicy = params.repoUrl ? 'imposed' : 'default';
  const moduleParamsDefaults: SeedModuleParamsDefaults = {
    repoUrl: params.repoUrl ?? DEFAULT_REPO ?? undefined,
    branch: params.branch ?? 'main',
    buildPack: params.buildPack ?? 'nixpacks',
    // `null` = dépôt servi BRUT (pas de build/dist) ; absent = `/dist` pour
    // un produit statique, sinon pas de sous-dossier publié.
    publishDirectory:
      params.publishDirectory === null
        ? null
        : (params.publishDirectory ?? (params.isStatic ? '/dist' : undefined)),
    isStatic: params.isStatic ?? false,
    appName: params.appName ?? params.slug,
  };

  const plan = planSeedProduct({
    identity: { slug: params.slug, name: params.name, legacyNames: params.legacyNames },
    values: {
      kind: params.kind,
      status: ProductStatus.ACTIVE,
      hidden: false,
      categoryId: category.id,
      packId: pack.id,
      provisionModuleId: method.id,
      priceHtCents: params.priceCents,
      billingCycle: params.billingCycle,
      slogan: params.slogan ?? null,
      shortDescription: params.shortDescription ?? null,
      moduleParams: moduleParamsDefaults,
      repoPolicy,
      imposeContract: repoPolicy === 'imposed',
    },
    existing: existing ? snapshotForSeed(existing) : null,
  });
  const product =
    plan.action === 'create'
      ? await prisma.product.create({
          data: plan.data as unknown as Prisma.ProductUncheckedCreateInput,
        })
      : await prisma.product.update({
          where: { id: existing!.id },
          data: plan.data as unknown as Prisma.ProductUncheckedUpdateInput,
        });
  console.log(
    `  produit "${params.name}" → catégorie "${params.categoryName}" + pack "${params.packName}" + method "${params.methodCode}"` +
      (plan.action === 'create'
        ? ' (créé)'
        : plan.changed.length
          ? ` (mise à jour : ${plan.changed.join(', ')})`
          : ' (inchangé)'),
  );
  return product;
}

async function main(): Promise<number> {
  // 1. Module cible (B). NE PAS en créer — l'owner l'a déjà configuré.
  const moduleB = await moduleByCode('B');
  if (!moduleB) {
    console.error('✗ Module B introuvable — créer le module B (PER_CLIENT_PROJECT) avant de lancer ce seed.');
    return 1;
  }
  const server = await prisma.server.findUnique({ where: { id: moduleB.serverId ?? '' } }).catch(() => null);
  if (!server) {
    console.error(`✗ Le module B n'a pas de serveur rattaché (serverId=${moduleB.serverId}).`);
    return 1;
  }

  console.log(`Module B : ${moduleB.name} (${moduleB.kind}) — serveur ${server.name} (${server.panelProvider})`);
  const method = await methodByCode('coolify-github');
  if (!method) {
    console.error('✗ Méthode "coolify-github" introuvable — lancer db:seed:store d’abord.');
    return 1;
  }

  // 2. RÉPARATION : pousse les packs existants/nouveaux vers le module B.
  await linkPackToModule('Starter', moduleB.id);
  await linkPackToModule('Go App', moduleB.id);
  await linkPackToModule('Node API', moduleB.id);
  await linkPackToModule('Static', moduleB.id);

  // 3. Catalogue produits — chaque produit chaîné vers le module B via son pack.
  await upsertProduct({
    // A1 — IDENTITÉ CANONIQUE partagée avec le seed store : le slug est la clé
    // primaire (unique en base) et le nom est identique dans les deux seeds.
    // « GitHub App Deploy » n'est plus qu'un ALIAS historique : il sert à
    // retrouver une ligne existante, jamais à en créer une seconde.
    name: DEPLOY_GITHUB_APP_NAME,
    slug: DEPLOY_GITHUB_APP_SLUG,
    legacyNames: DEPLOY_GITHUB_APP_LEGACY_NAMES,
    // A8 — classification via la CONSTANTE PARTAGÉE avec le seed store
    // (plus aucun littéral « Hosting » ici : une seule source de vérité).
    kind: HOSTING_PRODUCT_KIND,
    categoryName: '1 Click Host GitHub App',
    packName: 'Go App',
    methodCode: 'coolify-github',
    priceCents: 4900,
    billingCycle: BillingCycle.MONTHLY,
    // A1/A2 — textes PARTAGÉS avec le seed store (constantes communes) : les
    // deux seeds écrivent la MÊME ligne, ils doivent donc déclarer les MÊMES
    // valeurs (sinon : oscillation à chaque rejeu).
    slogan: DEPLOY_GITHUB_APP_SLOGON,
    shortDescription: DEPLOY_GITHUB_APP_SHORT_DESCRIPTION,
    // CONTRAT DE DÉPÔT — ce produit est la démonstration « 1 clic » d'un dépôt
    // GitHub PUBLIC. Il porte le MÊME slug que le produit « Deploy my GitHub
    // App » du seed store : les deux seeds convergent donc sur le MÊME contrat
    // de déploiement (sinon le dernier seed exécuté efface la configuration de
    // l'autre — le dépôt de démonstration serait perdu).
    // Le dépôt de démonstration est STATIQUE et servi BRUT (buildPack
    // « static », branche « master », pas de build/dist) : il n'exige donc PAS
    // DEFAULT_REPO_URL. Il NE CONVIENT PAS aux autres produits : un backend
    // Node exige un dépôt serveur (API Node.js Starter) et une SPA buildée
    // exige un dépôt buildable (Plan Gratuit, Site Statique Premium).
    repoUrl: DEPLOY_GITHUB_APP_REPO_URL,
    branch: DEPLOY_GITHUB_APP_BRANCH,
    buildPack: DEPLOY_GITHUB_APP_BUILD_PACK,
    publishDirectory: DEPLOY_GITHUB_APP_PUBLISH_DIRECTORY,
    isStatic: DEPLOY_GITHUB_APP_IS_STATIC,
    appName: DEPLOY_GITHUB_APP_APP_NAME,
  });
  await upsertProduct({
    name: 'API Node.js Starter',
    slug: 'api-node-starter',
    kind: 'Hosting',
    categoryName: '1 Click Host GitHub App',
    packName: 'Node API',
    methodCode: 'coolify-github',
    priceCents: 2500,
    billingCycle: BillingCycle.MONTHLY,
    slogan: 'Une API Node.js déployée et servie en HTTPS.',
    shortDescription: 'Backend Node.js/Express déployé sur notre infrastructure, sous-domaine gratuit inclus.',
    // Produit BACKEND Node (isStatic:false, pas de publishDirectory) → repo de
    // validation Express réel. La logique générique (résolution de port ADR-038)
    // s'applique ; cette URL est UNIQUEMENT la config produit (jamais codée dans
    // le moteur de provisioning).
    repoUrl: API_NODE_STARTER_REPO_URL,
    isStatic: false,
    appName: 'api-node-starter',
  });
  await upsertProduct({
    name: 'Site Statique Premium',
    slug: 'site-statique-premium',
    kind: 'Hosting',
    categoryName: 'Sites Web Statiques',
    packName: 'Static',
    methodCode: 'coolify-github',
    priceCents: 1500,
    billingCycle: BillingCycle.MONTHLY,
    slogan: 'Un site statique rapide, servi en HTTPS.',
    shortDescription: 'SPA Vite/Next construite puis servie en statique, sous-domaine gratuit inclus.',
    isStatic: true,
    appName: 'site-statique-premium',
  });

  // 3b. Plan Gratuit : le rattacher à une catégorie dédiée (chaîne catégorie→pack
  //     complète) pour qu'il apparaisse dans /shop et satisfasse la règle owner.
  const starter = await prisma.hostingPack.findFirst({ where: { name: 'Starter' } });
  if (starter) {
    const freeCat = await prisma.productCategory.upsert({
      where: { name: 'Plan Gratuit' },
      update: { recommendedPackId: starter.id, displayOrder: 99 },
      create: { name: 'Plan Gratuit', recommendedPackId: starter.id, displayOrder: 99 },
    });
    await prisma.product.updateMany({
      where: { slug: 'plan-gratuit' },
      data: { categoryId: freeCat.id },
    });
    console.log(`  produit "Plan Gratuit" → catégorie "${freeCat.name}" + pack recommandé "Starter"`);
  }

  // 4. SELF-CHECK : résout la chaîne complète de chaque produit ACTIVE visible.
  //    Le provisioning lit EXACTEMENT `product.pack.deploymentModule.server` ;
  //    la chaîne catégorie→pack (recommendedPack) sert de gestion/vitrine.
  //
  //    VERDICTS DISTINCTS (logique pure : src/config/catalog-linkage.ts) :
  //    ✗ broken  = VRAIE erreur de configuration (maillon manquant, serveur
  //                Coolify incomplet, catégorie sans pack, moduleParams corrompu) ;
  //    ⚠ pending = chaîne valide MAIS dépôt absent alors que la méthode crée une
  //                application : le produit ne peut PAS être provisionné tant que
  //                l'exploitation n'a pas fourni l'URL (variable DEFAULT_REPO_URL
  //                ou administration) ;
  //    ✔ ok      = chaîne complète et dépôt configuré (ou inutile pour ce produit).
  //    L'absence de dépôt n'est donc JAMAIS qualifiée de « produit corrompu »,
  //    mais elle reste BLOQUANTE : le catalogue n'est pas opérationnel tant que
  //    chaque produit commandable sait où déployer son application.
  console.log('\n─── AUTO-VÉRIFICATION DE LA LIAISON (Product→Pack→Module→Server) ───');
  const products = await prisma.product.findMany({
    where: { status: ProductStatus.ACTIVE, hidden: false },
    include: {
      pack: { include: { deploymentModule: { include: { server: true } } } },
      category: { include: { recommendedPack: true } },
      provisionModule: { select: { actions: true } },
    },
  });
  const verdicts = products.map((p) =>
    classifyCatalogProduct({
      name: p.name,
      moduleParams: p.moduleParams,
      pack: p.pack,
      category: p.category,
      provisionModule: p.provisionModule,
    }),
  );
  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    const verdict = verdicts[i];
    const mark = verdict.status === 'ok' ? '✔' : verdict.status === 'pending' ? '⚠' : '✗';
    console.log(`  ${mark} "${verdict.name}" → pack="${p.pack?.name ?? '?'}" → ${verdict.reason}`);
    for (const hint of verdict.hints) console.log(`      → ${hint}`);
  }
  const summary = summarizeCatalogLinkage(verdicts);
  if (summary.exitCode === 0) {
    console.log(`\n✔ CHAÎNE VALIDE pour les ${summary.ok} produit(s) ACTIVE (dépôt configuré ou inutile).`);
    return 0;
  }
  if (summary.broken > 0) {
    console.error(`\n✗ ${summary.broken} produit(s) CASSÉ(S) — corriger avant de déclarer opérationnel.`);
  }
  if (summary.pending > 0) {
    console.error(
      `\n⚠ ${summary.pending} produit(s) NON PROVISIONNABLE(S) — URL de dépôt à fournir ` +
        '(DEFAULT_REPO_URL à l’installation ou « Application par défaut » dans l’administration).',
    );
  }
  console.error('  Aucun correctif automatique n’est appliqué : aucune configuration n’est inventée.');
  return summary.exitCode;
}

main()
  .then((code) => prisma.$disconnect().then(() => {
    process.exitCode = code;
  }))
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });