# Rapport unique de consolidation — CODE DIALI

**Date :** 19 novembre 2026
**Source de vérité :** `<LOCAL_WORKSPACE>`
**Branche :** `feat/v1-phase1-paiements`
**HEAD au début et à la fin :** `bd9ec0d3ba33d0600ded1a8a0019e6f1b1d2727a`

## 1. Verdict

La consolidation payments/Ops est **réalisée et vérifiée** dans DevNext, puis
appliquée au VPS de test comme **copie canonique contrôlée** de 24 fichiers.
Les empreintes SHA-256 DevNext et VPS sont identiques pour ces 24 fichiers.

Le modèle retenu est fail-closed et explicite :

- les moyens `(TEST)` ne sont créés que par le job Ops `seed-payments` ;
- le job est absent du Compose runtime/Coolify et ne démarre jamais implicitement ;
- il exige un opt-in strict, le nom exact de la base et l’identité SQL ;
- il est idempotent et ne modifie jamais un moyen existant ;
- les moyens de référence commerciaux sont créés inactifs, sans IBAN/BIC ;
- les scripts Linux sont garantis LF par `.gitattributes`.

La validation réelle du job sur `cdiali_test` a produit 3 moyens TEST, dont 2
actifs, **sans changer leurs identifiants ni leurs `updatedAt`**. L’API, le Web
et la DB live sont restés en place, avec les mêmes images et le même démarrage.

Ce rapport ne remplace pas le rapport fonctionnel détaillé du reset payments ;
il le complète et devient le **rapport unique de consolidation**.

## 2. État initial et final

### 2.1 État initial DevNext

- branche `feat/v1-phase1-paiements`, HEAD `bd9ec0d3…` ;
- 29 fichiers suivis modifiés et 36 fichiers non suivis au démarrage de la
  consolidation ;
- 1 stash (`stash@{0}`) et 4 worktrees ;
- correctif paiement présent mais :
  - job payment-only encore exposé dans le Compose runtime ;
  - garde limitée à l’opt-in et au nom de base ;
  - seed historique `seed-store` encore capable de modifier un moyen existant ;
  - moyens de référence commerciaux activationnels avec coordonnées fictives ;
  - `.env.example` sans `OPS_NETWORK` ;
  - ordre d’installation documenté démarrant l’API avant migration ;
  - scripts `.sh` convertis en CRLF par `core.autocrlf=true`, incompatibles Bash.

### 2.2 État final DevNext

- branche et HEAD inchangés ;
- 38 fichiers suivis modifiés et 44 non suivis : les 24 fichiers canoniques
  s’ajoutent aux modifications préexistantes, sans suppression ni écrasement ;
- stash et 4 worktrees toujours présents ;
- `git diff --check` : **PASS** ;
- aucun commit, push, reset, clean ou déploiement de l’API live.

## 3. Inventaire canonique DevNext ↔ VPS

Les 24 fichiers ci-dessous ont les mêmes empreintes SHA-256 dans DevNext et
`/opt/code-diali` sur le VPS.

### 3.1 Code et tests

1. `.gitattributes`
2. `start.sh`
3. `apps/api/package.json`
4. `apps/api/tsconfig.json`
5. `apps/api/prisma/seed-store.ts`
6. `apps/api/prisma/payment-methods.seed.ts`
7. `apps/api/prisma/payment-seed.guard.ts`
8. `apps/api/prisma/seed-payments.ts`
9. `apps/api/src/store/payment-methods.seed.spec.ts`
10. `deploy/scripts/backup.sh`
11. `deploy/scripts/envrc.sh`
12. `deploy/scripts/gen-preprod-cert.sh`
13. `deploy/scripts/migrate-guarded.sh`
14. `deploy/scripts/ops-live-check.sh`
15. `deploy/scripts/ops.sh`
16. `deploy/scripts/paths.sh`
17. `deploy/scripts/pg-conn.sh`
18. `deploy/scripts/preflight.sh`
19. `deploy/scripts/restore.sh`

### 3.2 Packaging et documentation

20. `deploy/docker-compose.yml`
21. `deploy/docker-compose.ops.yml`
22. `deploy/README.md`
23. `deploy/.env.example`
24. `.github/workflows/ci.yml`

Le rapport reset payments et sa capture sont également présents dans DevNext :

- `docs/RAPPORT-RESET-PAIEMENTS-TEST-20261119.md` ;
- `docs/preuve-reset-paiements-test-20261119/checkout-paiement-virement-test.png`
  (SHA-256 déjà vérifié dans le rapport fonctionnel).

### 3.3 Inventaire exhaustif de l’état de travail DevNext

Les listes ci-dessous sont l’inventaire Git complet au moment de la clôture.
Elles distinguent le lot consolidation du reste du travail DevNext, sans
attribuer à tort les travaux préexistants à cette mission.

#### Fichiers suivis modifiés — 38

- **Lot consolidation payments/Ops (10)** : `.github/workflows/ci.yml`,
  `apps/api/package.json`, `apps/api/prisma/seed-store.ts`,
  `apps/api/tsconfig.json`, `deploy/.env.example`, `deploy/README.md`,
  `deploy/docker-compose.ops.yml`, `deploy/scripts/ops.sh`,
  `deploy/scripts/preflight.sh`, `docs/README.md` ;
- **Autres écarts de travail DevNext, hors lot de consolidation (28)** :
  `CHANGELOG.md`,
  `DECISIONS.md`, `HANDOVER.md`, `PROJECT_STATUS.md`, `TASKS.md`,
  `apps/api/src/common/http-availability.service.ts`,
  `apps/api/src/products/products.service.ts`,
  `apps/api/src/servers/panel-transport.factory.spec.ts`,
  `apps/api/src/servers/panel-transport.factory.ts`,
  `apps/api/src/store/checkout-c3.spec.ts`,
  `apps/api/src/store/checkout-pricing.spec.ts`,
  `apps/api/src/store/checkout.service.spec.ts`,
  `apps/api/src/store/checkout.service.ts`,
  `apps/api/src/store/client-store.controller.ts`,
  `apps/api/src/store/dto/checkout.dto.ts`,
  `apps/api/src/store/pay-order-wallet.spec.ts`,
  `apps/api/src/store/provisioning-c3.spec.ts`,
  `apps/api/src/store/provisioning.service.spec.ts`,
  `apps/api/src/store/provisioning.service.ts`,
  `apps/api/src/store/reconcile.service.spec.ts`,
  `apps/api/src/store/reconcile.service.ts`,
  `apps/api/src/store/store-provisioning.admin.controller.ts`,
  `apps/api/src/store/store.module.ts`, `apps/api/test/deployments.e2e-spec.ts`,
  `apps/api/test/server-panel.e2e-spec.ts`, `docs/CHECKLIST-PRODUCTION.md`,
  `docs/PLAN-DEPLOIEMENT-CODE-DIALI.md`,
  `docs/suivi-projet.html`.

#### Fichiers non suivis — 44

- **Lot consolidation payments/Ops (8)** : `.gitattributes`,
  `apps/api/prisma/payment-methods.seed.ts`,
  `apps/api/prisma/payment-seed.guard.ts`,
  `apps/api/prisma/seed-payments.ts`,
  `apps/api/src/store/payment-methods.seed.spec.ts`,
  `docs/RAPPORT-CONSOLIDATION-CODE-DIALI-20261119.md`,
  `docs/RAPPORT-RESET-PAIEMENTS-TEST-20261119.md`,
  `docs/preuve-reset-paiements-test-20261119/checkout-paiement-virement-test.png` ;
- **Autres écarts de travail DevNext, hors lot de consolidation (36)** :
  `apps/api/e2e-boot.exit.txt`,
  `apps/api/e2e-boot.pid.txt`, `apps/api/e2e-boot.tmp.js`,
  `apps/api/e2e-campaign.exit.txt`, `apps/api/e2e-probe.tmp.js`,
  `apps/api/e2e-run.tmp.js`, `apps/api/e2e-setup-vps.tmp.sh`,
  `apps/api/e2e-surveillance-vps.tmp.sh`, `apps/api/seed-admin.tmp.sh`,
  `apps/api/src/store/checkout-custom-domain.spec.ts`,
  `apps/api/src/store/confirm-deployment-proof.spec.ts`,
  `apps/api/src/store/custom-domain-activation.spec.ts`,
  `apps/api/src/store/custom-domain.controller.ts`,
  `apps/api/src/store/custom-domain.service.spec.ts`,
  `apps/api/src/store/custom-domain.service.ts`,
  `apps/api/src/store/custom-domain.util.spec.ts`,
  `apps/api/src/store/custom-domain.util.ts`,
  `apps/api/src/store/dto/change-custom-domain.dto.ts`,
  `apps/api/src/store/dto/check-custom-domain.dto.ts`,
  `apps/api/src/store/dto/confirm-deployment-proof.dto.ts`,
  `apps/api/src/store/provisioning-custom-domain.spec.ts`,
  `apps/api/src/store/reconcile-custom-domain.spec.ts`,
  `docs/AUDIT-COMMERCIALISATION-CODE-DIALI.md`,
  `docs/AUDIT-FONCTIONNEL-PRODUCTION-READY-20261024.md`, `docs/E2E-PRODUIT.md`,
  `docs/RAPPORT-E2.10-DISPONIBILITE-VPS.md`,
  `docs/RAPPORT-E2.11-ADMIN-INITIAL.md`,
  `docs/RAPPORT-E2.12-DIAGNOSTIC-SESSION-ADMIN.md`,
  `docs/RAPPORT-E2.14-HTTPS-LETSENCRYPT.md`, `docs/RAPPORT-E2.15-AUDIT-RESEAU.md`,
  `docs/RAPPORT-E2.15-PHASE-B-SECURISATION-RESEAU.md`,
  `docs/RAPPORT-E3.0-DIAGNOSTIC-CONNECTEUR-COOLIFY.md`,
  `docs/RAPPORT-E3.1-VALIDATION-REELLE-COOLIFY.md`,
  `docs/RAPPORT-E3.1.1-PREPARATION-PROVISIONNEMENT.md`,
  `docs/RAPPORT-E3.1.3-EXECUTION-REELLE.md`,
  `start-local.ps1`.

Les 36 fichiers non suivis et les 28 fichiers suivis modifiés listés comme
« autres écarts » ne sont pas des livrables de la consolidation payments/Ops.
Ils n’ont été ni supprimés, ni réécrits par cette mission. Les fichiers
`e2e-*`, `seed-admin.tmp.sh`, `start-local.ps1` et les rapports E2E déjà
présents sont des traces ou travaux antérieurs conservés comme preuves et
travaux en cours.



### 3.4 Inventaire exhaustif des fichiers touchés par la consolidation

La consolidation a touché **28 fichiers DevNext** : 24 fichiers de code,
configuration, Ops ou CI centralisés et copiés sur le VPS, plus 4 livrables
de documentation/preuve conservés uniquement dans DevNext. L’inventaire est
une liste de responsabilité du lot, pas une décomposition exclusive de
l’état Git par auteur : certains fichiers étaient déjà modifiés ou non
suivis avant la mission, et la normalisation LF peut rendre un script égal à
son contenu `HEAD`.

**Réconciliation exacte de l’état Git final :** 38 suivis modifiés =
10 fichiers du lot consolidation + 28 autres écarts DevNext ; 44 non suivis =
8 fichiers du lot consolidation (dont la preuve PNG) + 36 autres écarts
DevNext. Le lot a modifié 10 fichiers suivis et créé ou complété 8 fichiers
non suivis. La valeur « 24 fichiers centralisés » désigne précisément les
sources synchronisées et vérifiées sur le VPS, et non le nombre de fichiers
affectés par Git.

| # | Fichier | Rôle | Statut |
|---:|---|---|---|
| 1 | `.gitattributes` | Impose LF aux scripts shell | créé, synchronisé VPS |
| 2 | `.github/workflows/ci.yml` | Artefacts, Bash et|Compose dans la CI | modifié, synchronisé VPS |
| 3 | `apps/api/package.json` | Commande de seed payment-only | modifié, synchronisé VPS |
| 4 | `apps/api/tsconfig.json` | Inclut les sources `src` et `prisma` | modifié, synchronisé VPS |
| 5 | `apps/api/prisma/seed-store.ts` | Supprime l’upsert destructif | modifié, synchronisé VPS |
| 6 | `apps/api/prisma/payment-methods.seed.ts` | Catalogue partagé et seed non destructif | créé, synchronisé VPS |
| 7 | `apps/api/prisma/payment-seed.guard.ts` | Garde fail-closed du job TEST | créé, synchronisé VPS |
| 8 | `apps/api/prisma/seed-payments.ts` | Job payment-only isolé | créé, synchronisé VPS |
| 9 | `apps/api/src/store/payment-methods.seed.spec.ts` | Tests d’idempotence et non-altération | créé, synchronisé VPS |
| 10 | `start.sh` | Normalisation LF et démarrage reproductible | touché/normalisé, synchronisé VPS |
| 11 | `deploy/scripts/backup.sh` | Sauvegarde reproductible | touché/normalisé, synchronisé VPS |
| 12 | `deploy/scripts/envrc.sh` | Environnement Ops | touché/normalisé, synchronisé VPS |
| 13 | `deploy/scripts/gen-preprod-cert.sh` | Certificat de préproduction | touché/normalisé, synchronisé VPS |
| 14 | `deploy/scripts/migrate-guarded.sh` | Migration protégée | touché/normalisé, synchronisé VPS |
| 15 | `deploy/scripts/ops-live-check.sh` | Contrôle du runtime live | touché/normalisé, synchronisé VPS |
| 16 | `deploy/scripts/ops.sh` | Dispatch Ops et job seed-payments | modifié, synchronisé VPS |
| 17 | `deploy/scripts/paths.sh` | Chemins Ops | touché/normalisé, synchronisé VPS |
| 18 | `deploy/scripts/pg-conn.sh` | Connexion PostgreSQL protégée | touché/normalisé, synchronisé VPS |
| 19 | `deploy/scripts/preflight.sh` | Préflight et configuration Ops | modifié, synchronisé VPS |
| 20 | `deploy/scripts/restore.sh` | Restauration isolée et manifeste | touché/normalisé, synchronisé VPS |
| 21 | `deploy/docker-compose.yml` | Compose runtime sans seed | touché, synchronisé VPS |
| 22 | `deploy/docker-compose.ops.yml` | Compose Ops avec job isolé | modifié, synchronisé VPS |
| 23 | `deploy/.env.example` | Variables Ops et réseau externe | modifié, synchronisé VPS |
| 24 | `deploy/README.md` | Installation, mise à jour, restauration | modifié, synchronisé VPS |
| 25 | `docs/README.md` | Index du rapport de référence | modifié, local |
| 26 | `docs/RAPPORT-CONSOLIDATION-CODE-DIALI-20261119.md` | Rapport final unique | créé, local |
| 27 | `docs/RAPPORT-RESET-PAIEMENTS-TEST-20261119.md` | Rapport fonctionnel du correctif | complété, local |
| 28 | `docs/preuve-reset-paiements-test-20261119/checkout-paiement-virement-test.png` | Preuve visuelle du checkout TEST | conservée, local |

L’écart net entre l’état initial (29 fichiers suivis modifiés, 36 non suivis)
et l’état final (38, 44) est de **+9 fichiers suivis modifiés** et **+8 fichiers
non suivis**. Cet écart n’est pas présenté comme une attribution exclusive :
certains fichiers touchés par la consolidation étaient déjà modifiés ou non
suivis avant la mission. Le total courant inclut donc aussi des travaux
préexistants DevNext, inventoriés dans la section précédente et préservés.

La preuve visuelle
`docs/preuve-reset-paiements-test-20261119/checkout-paiement-virement-test.png`
est le huitième fichier non suivi du lot consolidation. Elle est donc comptée
dans les 8 non suivis de la consolidation, et non dans les 36 non suivis
préexistants.


## 4. Corrections techniques consolidées

### 4.1 Seed payment-only TEST

`apps/api/prisma/payment-seed.guard.ts` contrôle, avant toute écriture :

1. `PAYMENT_SEED_ALLOW_TEST_METHODS=true` exactement ;
2. `PAYMENT_SEED_EXPECTED_DATABASE` non vide ;
3. nom de base manifestement non productif ;
4. correspondance stricte entre le nom annoncé et `current_database()`.

Le job est défini uniquement dans `deploy/docker-compose.ops.yml`. Il utilise
`DATABASE_URL_OPS`, le réseau externe `OPS_NETWORK`, et est lancé par
`ops.sh` avec `--build --rm --no-deps`. Il ne peut ni démarrer l’API, ni
recréer la DB, ni devenir un service permanent.

### 4.2 Idempotence et protection admin

`payment-methods.seed.ts` utilise `createMany({ skipDuplicates: true })` :

- un moyen absent est créé ;
- un moyen présent n’est jamais mis à jour ;
- aucune réactivation, réécriture de configuration ou modification d’`updatedAt`.

Le seed historique `seed-store.ts` appelle désormais la même primitive au lieu
de son `upsert` destructif. Il crée donc seulement les moyens de référence
absents et conserve intégralement les lignes configurées par l’admin.

### 4.3 Catalogue commercial de référence

Les trois moyens génériques (`Virement bancaire`, `Transfert direct`,
`Carte bancaire`) sont créés **inactifs**, avec `configurationRequired=true`.
Aucun IBAN, BIC, banque fictive ou bénéficiaire par défaut n’est exposé.
L’administrateur doit renseigner la configuration réelle puis activer
explicitement le moyen. Les moyens `(TEST)` sont un catalogue distinct.

### 4.4 Compose, Ops et installation

- `seed-payments` retiré du Compose runtime et présent uniquement dans le
  Compose Ops ;
- `OPS_NETWORK` ajouté à `.env.example` ;
- ordre documenté corrigé : `preflight/db → migrate → api/web` ;
- job payment-only ajouté à `ops.sh`, avec refus avant tout conteneur ;
- scripts shell garantis LF, y compris sur un checkout Windows ;
- `seed-store.ts` charge explicitement `dotenv/config` ;
- `tsconfig.json` inclut explicitement `src/**/*.ts` et `prisma/**/*.ts` ;
- la CI vérifie l’artefact compilé, la syntaxe Bash et le merge Compose ;
- la procédure de restauration explique la création de la base cible neuve ;
- la mise à jour avec migration impose l’arrêt de l’ancienne API avant le
  job de migration.

## 5. Validations réellement exécutées

### 5.1 Validations locales DevNext

| Contrôle | Résultat |
|---|---|
| `tsc --noEmit` API | **PASS** |
| `nest build` API | **PASS** |
| `prisma validate` | **PASS** |
| Compose `--profile ops config --services` | **PASS** |
| absence de `seed-payments` dans le Compose runtime | **PASS** |
| test payment-only ciblé après durcissement | **6/6 PASS** |
| 4 suites paiement/checkout | **72/72 PASS** |
| `git diff --check` | **PASS** |
| scan des marqueurs de secret dans les fichiers consolidés | **PASS** |
| CI renforcée localement : artefact, Bash, Compose runtime/Ops | **PASS** |

Suites ciblées : `payment-methods.seed.spec.ts`,
`payment-settings.service.spec.ts`, `checkout-pricing.spec.ts`,
`checkout.service.spec.ts`.

La dernière exécution ciblée sur l'état final du code a rendu **4 suites et
72 tests réussis**, avec un code de sortie 0. Les codes de sortie 0 des
validations TypeScript, build Nest, payment-only et régression sont conservés
dans `.tools/payment-seed-*.exit.txt`. Aucun fichier source n’a été modifié
après cette exécution ; les seules modifications ultérieures ont porté sur ce
rapport. Les validations Compose et Prisma ont été exécutées sur le même code
que ces preuves, sans modification de source ultérieure.

### 5.2 Validations VPS

| Contrôle | Résultat |
|---|---|
| syntaxe Bash de `start.sh` + 10 scripts Ops | **PASS** |
| fin de ligne LF de tous les scripts shell | **PASS** |
| job sans opt-in | **REFUS attendu**, exit 1, aucun conteneur |
| build Docker du job | **PASS** |
| exécution `seed-payments` autorisée | **PASS**, run final `20261119T193430Z` |
| catalogue après job | 3 TEST, 2 actifs |
| identifiants et `updatedAt` avant/après | **identiques** |
| comparaison SQL avant/après | **`SQL_IDENTICAL_OK`** |
| preuve finale | **`FINAL_JOB_PROOF_OK`** |
| conteneur seed résiduel | **aucun** |
| API live | même image, même démarrage, healthy |
| DB live | même image, même démarrage, healthy |
| Coolify API en lecture seule | HTTP 200, 5 applications historiques |

## 6. Correspondance code, sources, images et runtime

### 6.1 Sources et images

- archive canonique finale : SHA-256
  `830984272cf5cf2ebc6ddcbb5ef97c72ba8b36e6c9be3705566152cf6fcd9496` ;
- image éphémère job finale : manifest
  `sha256:43eae60943ab…fff6e0`, créée le 19/11/2026 ;
- API live : `sha256:4c0bc7d63bb4…c9e6e`, créée le 06/11/2026 ;
- Web live : `sha256:1f4edda593be…a616f`, créé le 07/11/2026 ;
- DB live : `sha256:aa6cb33cf4c1…25139`.

#### Empreintes SHA-256 des 24 fichiers canoniques

Chaque ligne a été contrôlée sur DevNext puis sur `/opt/code-diali` après
application de l’archive finale ; les deux valeurs étaient identiques.

| Fichier | SHA-256 |
|---|---|
| `.gitattributes` | `7bcb1e098618baa7d9637cef2f67d1e294b12095e83722766907df108d588c1b` |
| `.github/workflows/ci.yml` | `643adf85edb33cf517b92f7a91471d87e3f9b2a67f60b22b8e130e1e3ec34f3c` |
| `start.sh` | `75472347259a9953f03c755acb12f4111beadab8a1e773304e252684984683ab` |
| `apps/api/package.json` | `64f5ddaa0744cd9ee746ac25f741dfe6fe4fdf40d8d50527c17d76c796ae779f` |
| `apps/api/tsconfig.json` | `72e5b0974bf7c3f6ab692df5a7c37f7e9c4d6b150b4e3f6a5e9a3099553668f6` |
| `apps/api/prisma/seed-store.ts` | `c55f961a9f1b7ad7a1c514a0c224691556735c07d25e13d28f2b5155d5a4df0e` |
| `apps/api/prisma/payment-methods.seed.ts` | `9191413d5584723e227a898c3477438b686caaab80c3c8e494b00511e5c36f8e` |
| `apps/api/prisma/payment-seed.guard.ts` | `a2cdfef1f10f63dbd69349b101e906ef4d33e595f785d9012dd72e4046c4d1d6` |
| `apps/api/prisma/seed-payments.ts` | `601158daa2be5d922a08450a3736b0ef4498f2bae7b1650b5671d7e5699f62b8` |
| `apps/api/src/store/payment-methods.seed.spec.ts` | `aa5ba7ad63351559b9af89f18d6ea581f795085657ef1db70b1ee5170af65746` |
| `deploy/docker-compose.yml` | `9dbdfb1ebf42d326c58d3637cadcde0a374d49f1833ae1485e1fc18fb13db538` |
| `deploy/docker-compose.ops.yml` | `f7e5a58035a7dbe6cd043c219aa7c30ca2311fba2e4c1de3a9597a5193a1208e` |
| `deploy/README.md` | `4fe0be37895e498a2ed973ee4ab5d9b1c4fb99974fb6e4ce43d982a27eb5b942` |
| `deploy/.env.example` | `342e5a89ec8b6f134b1f594940dff9d51b46ecddffd3507f2ae46bb810363c7f` |
| `deploy/scripts/backup.sh` | `f821ffad29139fffdf0d3ad5ddc32ad15a93c6c991eb0703a4772f5d0f3b3670` |
| `deploy/scripts/envrc.sh` | `9f6ee4ccd18ef0e839cdf89236665ec1dee45576892c2206daddc753a0f3db48` |
| `deploy/scripts/gen-preprod-cert.sh` | `b64a39dbf7f4e82b869eb69bc1553bdf313e3d08c4120107586d6e1d9e906534` |
| `deploy/scripts/migrate-guarded.sh` | `d2e10cb1271298f9035e36454b51cea06f606b43c6abd14081ac1db41cf0c25f` |
| `deploy/scripts/ops-live-check.sh` | `4b4e3e51fa4864257d7955982bc596b8615de2e79415185ce6c7b5ffdd5d338a` |
| `deploy/scripts/ops.sh` | `4e832f4b97f3dcffb548959fb6f01ae22c1c79107c07e968d3383e6b4a224e1d` |
| `deploy/scripts/paths.sh` | `4f3d47a197ab49af83377d3097ead25ab1da2d298d8d7f46826ea31456bbe9eb` |
| `deploy/scripts/pg-conn.sh` | `23b42d84893236da60d254fa12c2ad42f1ce7c0d0303f33b292ace80d611dff6` |
| `deploy/scripts/preflight.sh` | `bede6b15a942f3154e29ba4bc44dd1c0ed6ec436305afcb2d066a868c9789e89` |
| `deploy/scripts/restore.sh` | `3264e3e6582c5ef9c71a06e5bf425b55c098897add358a8f41ed8893a3dfb6b3` |

L’API live n’a pas été remplacée. C’est un choix de consolidation : le job de
réparation du catalogue est exécutable sans modifier le binaire ou le
redémarrage de l’API. Un futur déploiement de la branche consolidée construira
la nouvelle image API selon la procédure normale.

### 6.2 Coolify

La lecture de l’API Coolify via le credential applicatif chiffré déjà stocké en
base a retourné HTTP 200 et 5 applications, toutes créées les 11 ou 16
novembre. Aucune application Coolify n’a été créée, modifiée ou supprimée.
Le checkout du 19 novembre reste arrêté à `PENDING_PAYMENT`.

## 7. Procédure reproductible

### 7.1 Nouvelle installation

1. cloner la branche consolidée et se placer dans `deploy/` ;
2. copier `.env.example` vers `.env`, puis `chmod 600 .env` ;
3. renseigner PostgreSQL, secrets, URLs, `COMPOSE_PROJECT_NAME`,
   `OPS_NETWORK`, `DATABASE_URL_OPS`, `EXPECTED_DB_*`, dossiers backup/restore ;
4. créer les dossiers hôte Ops et la base de restauration neuve avant toute
   commande (`createdb code_diali_restore`) ;
5. démarrer seulement PostgreSQL : `docker compose up -d db` ;
6. appliquer les migrations : `./scripts/ops.sh migrate` ;
7. démarrer l’application : `docker compose up -d --build` ;
8. créer l’admin : `./scripts/ops.sh seed-admin -e … -e …` ;
9. vérifier : `./scripts/ops.sh check-gates --first-boot` ;
10. sauvegarder : `./scripts/ops.sh backup` ;
11. configurer les moyens commerciaux via l’administration ; ne jamais utiliser
    le seed TEST pour une installation commerciale.

### 7.2 Recette paiements TEST, base isolée

1. vérifier le nom exact de la base et son caractère non productif ;
2. sauvegarder la base ;
3. exécuter :

```bash
./scripts/ops.sh seed-payments \
  -e PAYMENT_SEED_ALLOW_TEST_METHODS=true \
  -e PAYMENT_SEED_EXPECTED_DATABASE=cdiali_test
```

4. vérifier les 3 moyens TEST et l’absence de modification des lignes
   existantes ;
5. ne jamais activer ce job sur une base commerciale.

### 7.3 Mise à jour et redémarrage

Pour une mise à jour contenant une migration, l’ordre sûr est :

1. sauvegarde avant migration ;
2. appliquer la version de code voulue ;
3. arrêter l’ancienne API/Web avant la migration afin qu’aucune ancienne
   instance ne reste active pendant le changement de schéma ;
4. `./scripts/ops.sh migrate` ;
5. reconstruire/démarrer via Compose ou Coolify ;
6. vérifier health, catalogue et persistance ;
7. ne jamais lancer un seed implicitement.

Pour une mise à jour sans migration de schéma, l’arrêt de l’ancienne API n’est pas
requis par la migration elle-même, mais le remplacement contrôlé de l’image et
le health check restent obligatoires.

### 7.4 Restauration

La procédure existante `deploy/scripts/restore.sh` reste utilisée via
`ops.sh restore`, vers la base dédiée `code_diali_restore`, avec manifeste
SHA-256 et dossier de sortie séparé. La restauration ne cible jamais la base
live par accident.

## 8. Inventaire des worktrees et travaux hors consolidation

- `Projet iCode Host` (`main`, `064a9a1`) : 3 docs modifiées et 2 fichiers non
  suivis (`deploy/PATCH-V3.diff`, rapport de restauration) ;
- `iCode-Host-Recette` (`feat/preprod-reproductible-v3`, `064a9a1`) : 1 doc
  modifiée ;
- `.kilo/worktrees/lackadaisical-clipper` (`a55ffcd`, détaché) : propre ;
- `iCode-Host-DevNext` conserve en plus les corrections préexistantes de
  checkout, provisionnement, domaines personnalisés, disponibilité, suivi et
  documentation.

Ces éléments sont hors consolidation payments/Ops. Ils ont été inventoriés,
préservés et **non écrasés**. Aucun fichier de ces worktrees n’a été copié
automatiquement dans DevNext : leur branche est antérieure (`064a9a1` ou
`a55ffcd`), leurs modifications portent sur la sécurité, les packs, le
monitoring, les migrations ou des rapports différents, et DevNext contient
déjà des travaux plus récents sur le checkout, le provisionnement et les
domaines personnalisés. Une copie aveugle créerait des conflits ou
rétrograderait le code. Le worktree DevNext reste la référence de cette
consolidation.

Le contrôle final du worktree principal a été refait à la clôture : il
contient 28 fichiers suivis modifiés et 2 non suivis, soit davantage que
l’inventaire initial résumé dans ce rapport. Cette différence est
préexistante à la consolidation payments/Ops et n’a pas été écrasée.

## 9. État Git exact

À la fin :

- branche `feat/v1-phase1-paiements` ;
- HEAD `bd9ec0d3ba33d0600ded1a8a0019e6f1b1d2727a` ;
- 38 fichiers suivis modifiés, 44 non suivis ;
- `stash@{0}` intact ;
- 4 worktrees intacts ;
- aucun commit, push, amendement, reset, clean ou changement de branche ;
- `git diff --check` propre.

Le travail n’est pas commité : une autorisation explicite est requise avant
tout commit local.

## 10. Réserves de commercialisation

Ces réserves ne sont pas des corrections techniques du lot payments, mais
empêchent de qualifier le projet de « prêt pour production » :

1. les CGV restent au statut `draft` ;
2. `MailSetting.enabled=true` avec une destination SMTP `example.com` : une
   soumission peut donc être déclenchée vers une adresse non réelle ; ce choix
   est à corriger ou confirmer explicitement ;
3. le seed TEST ne doit jamais devenir un preset d’installation commerciale ;
4. les moyens commerciaux doivent être configurés et activés manuellement par
   l’admin ;
5. le parcours d’installation Ubuntu vierge reste documenté et partiellement
   exercé, pas validé de bout en bout sur une machine neuve ;
6. la copie externe des sauvegardes hors VPS reste une étape opérationnelle
   distincte, non validée par ce lot ;
7. l’image API live est antérieure à la consolidation ; elle est saine et
   inchangée, mais un déploiement ultérieur est nécessaire pour faire tourner
   en permanence le code consolidé.

### 10.1 Limites exactes des validations

- Les 72 tests sont des suites ciblées paiement/checkout, pas la suite
  exhaustive de tout le produit.
- Le workflow GitHub Actions n'a pas été exécuté sur GitHub (aucun push
  autorisé). Ses contrôles ont été reproduits localement ; l'interprétation
  YAML par le runner GitHub reste à confirmer au premier push.
- `prod_test` est explicitement couvert par le test unitaire et doit être
  refusé, car il contient aussi un marqueur productif.
- Le job TEST a été réellement exécuté deux fois sur `cdiali_test` : les
  identifiants, `updatedAt` et les trois lignes SQL capturées sont restés
  identiques.
- La correspondance des 24 sources a été contrôlée après l'archive finale ;
  les empreintes consignées dans ce rapport correspondent toujours aux
  fichiers DevNext au moment de la clôture.
- L'image API live est antérieure au code consolidé : les comportements du
  nouveau packaging ne sont donc pas encore portés par le conteneur live.
- Aucun parcours de provisionnement Coolify n'a été exécuté dans cette
  consolidation.
- Aucun paiement réel, aucune production, aucun LAN et aucun nouveau VPS.

### 10.2 Chantier distinct : provisionnement réel dans Coolify

La consolidation payments/Ops **ne valide pas le provisionnement réel des
applications dans Coolify**. Ce chantier reste distinct et doit être démontré
sur l’environnement de test avant toute qualification production. Les éléments
suivants ne sont pas annoncés comme terminés par ce rapport :

- création réelle d’applications Coolify par le parcours de commande ;
- publication d’une application HTML statique ;
- publication d’une application Vite/React ;
- publication depuis un Dockerfile ;
- publication d’un Docker Compose multi-services ;
- publication d’une application avec sa base de données ;
- gestion des domaines gratuits et des domaines personnalisés ;
- configuration DNS, émission HTTPS et certificat TLS ;
- vérification réelle de l’accessibilité HTTP/HTTPS des applications publiées ;
- changement du sous-domaine **sans créer une deuxième application** ;
- conservation de l’ancien domaine actif jusqu’à validation complète du
  nouveau domaine.

Les lectures Coolify de cette mission ont servi uniquement à constater les
applications historiques en lecture seule. Elles ne constituent pas une preuve
du parcours de provisionnement de bout en bout.

## 11. Confidentialité et nettoyage

- aucun mot de passe VPS, token Coolify, clé privée ou URL credential n’est
  écrit dans le dépôt, les scripts versionnés, ce rapport ou les logs Ops ;
- les credentials ont été fournis via des fichiers temporaires hors dépôt à ACL
  restrictive et supprimés après usage ;
- les archives/staging temporaires locaux, les helpers d’accès et les logs
  temporaires de cette consolidation ont été supprimés après la vérification
  finale ;
- aucun fichier temporaire créé par la consolidation payments/Ops n’est encore
  présent ; les fichiers `e2e-*`, `seed-admin.tmp.sh`, `start-local.ps1`,
  `.tools/*` et les journaux `e28-*` déjà présents dans DevNext sont des
  travaux ou preuves antérieurs, conservés volontairement et non attribués à
  cette mission ;
- les fichiers produits par les sous-agents qui constituent des livrables ont
  été repris, corrigés et inventoriés comme les quatre fichiers de seed et le
  test correspondant ; aucun livrable divergent de sous-agent ne subsiste.
  Les runs tardifs ont été récupérés et leurs constats actionnables intégrés ;
  aucun sous-agent ni processus de mission ne reste actif ;
- les sauvegardes utiles du VPS sont conservées sous
  `/opt/code-diali/backups/consolidation/`, sans secret dans les fichiers
  canoniques.

## 12. Décision finale

**Consolidation payments/Ops : TERMINÉE ET VALIDÉE.**

La source de vérité de cette consolidation est le worktree DevNext sur la
branche `feat/v1-phase1-paiements`. Le VPS de test contient la copie canonique
des 24 fichiers vérifiés et le job payment-only y a été exécuté sans
modification du catalogue existant ni de l’API live.

### 12.1 Statut par catégorie

- **Terminé et prouvé :** consolidation payments/Ops, non-altération et
  idempotence du catalogue TEST, isolation du job, syntaxe shell, Compose
  runtime/Ops, correspondance des 24 sources DevNext/VPS, absence de
  remplacement des conteneurs live.
- **Terminé localement mais non déployé :** CI renforcée, nouveau packaging API
  (`tsconfig`/seed), garde durcie et catalogue commercial inactif. L’image API
  live reste antérieure à ce code ; un déploiement ultérieur est nécessaire.
- **Partiellement validé :** restauration et installation sur Ubuntu vierge,
  parcours de mise à jour avec migration, copie externe des sauvegardes, et
  publication d’applications via Coolify.
- **Reste à développer ou corriger :** CGV finale, configuration SMTP réelle,
  parcours E2E complet de provisionnement Coolify pour toutes les familles
  d’applications, DNS/HTTPS/TLS et bascule de domaine sans doublon d’application.

### 12.2 Tâches restantes priorisées

1. **P0 — Valider le provisionnement Coolify réel en test** pour HTML statique,
   Vite/React, Dockerfile, Compose multi-services et application avec base.
2. **P0 — Valider DNS, HTTPS/TLS et l’accessibilité réelle** de chaque
   application publiée.
3. **P0 — Valider la bascule de sous-domaine sans créer une seconde
   application**, en conservant l’ancien domaine jusqu’à validation du nouveau.
4. **P1 — Déployer la branche consolidée sur le VPS de test**, puis rejouer les
   checks health et paiement sans seed implicite ; ne pas toucher à la
   production avant ce jalon.
5. **P1 — Finaliser CGV et SMTP**, puis valider les parcours de soumission et
   d’activation commerciale des moyens de paiement.
6. **P1 — Exécuter la procédure de restauration complète** sur une base restore
   neuve et vérifier la copie de sauvegarde hors VPS.
7. **P2 — Rejouer l’installation sur Ubuntu vierge** avec la procédure
   reproductible et consigner les écarts.
8. **P2 — Revue puis commit local**, uniquement après GO explicite, en séparant
   le lot consolidation des travaux préexistants DevNext.

Aucune tâche de cette liste ne nécessite de modifier les autres worktrees.
