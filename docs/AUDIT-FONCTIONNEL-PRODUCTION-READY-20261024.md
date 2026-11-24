# AUDIT FONCTIONNEL — CODE DIALI / iCode HOST PRO — « PRODUCTION READY » (2026-10-24)

**Responsable produit :** Code Diali ERRABII — **Réalisé par :** audit en lecture seule (OpenCode, modèle GLM-5.3)
**Date :** 24/10/2026 — **Périmètre :** worktree `<LOCAL_WORKSPACE>` (branche `dev/next`, commit `8dcbc9e24fdc2c27db35628da9263277d7775058`), backend `apps/api` + frontend `apps/web` + configuration/exploitation `deploy/` + documentation.
**Statut du rapport :** constat, PAS une autorisation de mise en production. Aucune modification du code, aucune configuration, aucun déploiement, aucun commit, aucun push. Seule écriture : ce rapport (chemin autorisé).

---

## 2. Référence Git et état du worktree (relevé début/fin d'audit)

| Élément | Valeur relevée | Attendu | Constat |
|---|---|---|---|
| Répertoire courant | `<LOCAL_WORKSPACE>` | idem | CONFORME |
| Branche | `dev/next` | `dev/next` | CONFORME |
| HEAD | `8dcbc9e24fdc2c27db35628da9263277d7775058` | idem | CONFORME |
| Parent de HEAD | `064a9a1af1b8f1f838ab5ff30ed04b4ce8191148` | idem | CONFORME |
| `main` | `064a9a1af1b8f1f838ab5ff30ed04b4ce8191148` | idem | CONFORME (non déplacé) |
| Tag `reference-064a9a1-20261023` | objet annoté `474646dc8522cdbe5810204088f3e510b38f8410` → commit `1200ad44593d2d3964d2ea37b6ce399b497a09c9` (descendant de `064a9a1`, vérifié `merge-base --is-ancestor`) | objet annoté `474646dc…` | CONFORME (objet identique ; la cible du tag est un commit postérieur à `064a9a1` sur la lignée GO V5 — cohérent avec la référence de backup) |
| Worktrees | principal `Projet iCode Host` @ `064a9a1` [main] · `iCode-Host-DevNext` @ `8dcbc9e` [dev/next] · `iCode-Host-Recette` @ `064a9a1` [feat/preprod-reproductible-v3] · `.kilo/worktrees/lackadaisical-clipper` @ `a55ffcd` (détaché) | 4 worktrees connus | INTACTS |
| Stash | `stash@{0}: On (no branch): docs/suivi-projet.html pre-alignement 463f0146` | préserver | INTACT |
| `git status --short` AVANT audit | vide (arbre propre) | — | relevé |
| `git status --short` APRÈS audit | `?? docs/AUDIT-FONCTIONNEL-PRODUCTION-READY-20261024.md` (seul fichier créé, non stagé) | — | relevé |

**Nature du commit audité** : `8dcbc9e` (Code Diali ERRABII, 24/10/2026, « docs(restauration): test de restauration PostgreSQL du backup reussi (24/10/2026) — rapport + statuts CHECKLIST/PLAN/CHANGELOG/PROJECT_STATUS ») modifie 5 fichiers de documentation. **Il documente la validation isolée d'une restauration PostgreSQL et ne prouve PAS que l'application complète peut être restaurée de bout en bout** (voir `docs/RAPPORT-RESTAURATION-BACKUP-20261024.md` §0 : niveaux 3 et 4 NON TESTÉS).

---

## 3. Résumé exécutif

La plateforme CODE DIALI (backend NestJS 11 / Prisma 6, frontend Next.js 15) présente un **socle technique de haute qualité** : idempotence et concurrence maîtrisées sur les flux financiers (montants en centimes calculés côté serveur, CAS et verrous `FOR UPDATE`, clés d'idempotence uniques), contrôle d'accès par rang avec vérification d'appartenance systématique (aucun BOLA/IDOR identifié sur ~45 endpoints clients vérifiés ligne à ligne), secrets chiffrés AES-256-GCM et jamais relus, masquage fail-closed côté frontend piloté par le serveur, et une discipline de tests exceptionnelle pour un projet à ce stade (74 suites unitaires, 55 suites e2e, CI GitHub verte).

**Aucune anomalie de gravité P0 n'a été identifiée.** En revanche, la plateforme n'est **pas prête pour la commercialisation** sur son périmètre « paiement par carte » et « conformité de la vente » :

- **P1-01** — l'encaissement Stripe **live est refusé par le code** (`liveEnabled` rejeté, clés `sk_test_` seules acceptées) **et aucun compte Stripe test n'existe** : tous les parcours carte reposent sur un **simulateur/transport factice loopback** qui ne valide pas un compte Stripe réel (fait historique documenté : catégorie B « Stripe réel » BLOQUÉE, `docs/RAPPORT-STRIPE-TEST.md` §1-2 ; `docs/CHECKLIST-PRODUCTION.md` §B7).
- **P1-02** — le tunnel de commande **n'exige aucune acceptation de conditions générales** (aucun champ CGV en base, en DTO ni en UI — seul le consentement tarifaire `accepted*` et le consentement de renouvellement existent) : risque juridique bloquant pour une activité de vente à distance.
- **P2 majeurs** : renouvellements/dunning/expiration **désactivés par défaut** (activation env explicite requise en prod), Swagger exposé sans condition d'environnement, absence de helmet/en-têtes de sécurité, HTML produit rendu sans sanitisation, rate-limiter maison en mémoire (fragile derrière reverse proxy si `TRUST_PROXY` mal configuré), appel LIVE Cloudflare public sans throttle sur la disponibilité de sous-domaine.

La restauration PostgreSQL du backup (preuve du commit `8dcbc9e`) est validée **uniquement** en environnement isolé sur une base quasi vide ; le déchiffrement applicatif (`ENCRYPTION_KEY` historique) et la restauration applicative complète restent NON TESTÉS (rapport de restauration §0/§6).

**Verdict : NON PRÊT pour une commercialisation en l'état.** Le chemin est court sur l'essentiel (2 chantiers P1 + activation de flags documentés + durcissement P2), mais chaque étape requiert un GO explicite du responsable produit (voir §20).

---

## 4. Méthodologie et limites

**Méthode** : audit statique en lecture seule — inventaire exhaustif des routes frontend/API, lecture des contrôleurs/services/guards/DTO, reconstitution des parcours métier depuis le code, comparaison documentation ↔ code, classement par gravité P0-P3 avec preuves (chemin:symbole/ligne). 5 inventaires parallèles (frontend, API, sécurité, parcours métier/intégrations, données/config/tests/ops) + lecture directe des documents de référence (`PROJECT_STATUS.md`, `HANDOVER.md`, `docs/CHECKLIST-PRODUCTION.md`, `docs/RAPPORT-RESTAURATION-BACKUP-20261024.md`).

**Limites explicites** :
1. **Aucun test exécuté pendant l'audit** — innocuité non démontrable (e2e = PostgreSQL + ports locaux ; unit = dépendances installées + caches possibles non suivis). Tous les tests sont classés NON TESTÉS pour cette session ; les résultats historiques cités (ex. 1434/1434 unitaires, CI SUCCESS) sont des **faits historiques tirés de la documentation**, pas des preuves produites par cet audit.
2. **Aucune requête HTTP exécutée** contre l'API ; aucune base de données, Docker, VM, fournisseur (Stripe/Cloudflare/Coolify/SMTP) contacté ; aucun fichier (hors ce rapport) modifié/créé/supprimé ; aucun `git add/commit/push/checkout/reset`.
3. Les numéros de lignes cités sont ceux observés lors de la lecture au 24/10/2026 (fiables à cette date).
4. Un défaut est noté **CONFIRMÉ** uniquement s'il a été lu dans le code ; sinon **HYPOTHÈSE** (test nécessaire).
5. Les constats de niveau « OPÉRATIONNELLE » dans ce rapport signifient « cohérence de code » sans exécution du parcours.

---

## 5. Inventaire technique (livrable A0.1)

### 5.1 Monorepo et stack

| Élément | Constat | Preuve |
|---|---|---|
| Gestionnaire | pnpm 9.15.0 (`packageManager`), workspaces `apps/*` + `packages/*`, Turborepo 2.3.3 | `package.json`, `pnpm-workspace.yaml`, `turbo.json` |
| Node | >= 22 (`.nvmrc`) | `.nvmrc` |
| Backend | `apps/api` — NestJS 11 (Express), Prisma 6, class-validator/transformer, `@nestjs/jwt`, `@nestjs/swagger`, `bcryptjs` (coût 10), `nodemailer` 9, `otplib` (TOTP), `pdfkit` 0.20 (factures), HTTP via `node:https` natif (pas d'axios). **Pas de SDK Stripe** (connecteur REST maison + HMAC), **pas de helmet**, **pas de @nestjs/throttler** (limiteur maison), **pas de file de tâches** (pas de Redis — choix ADR-012 ; asynchronisme = `setInterval` + leases en base `SweepLease`) | `apps/api/package.json` |
| Frontend | `apps/web` — Next.js ^15.1.3 (App Router), React ^19, TypeScript ^5.7.2. **Aucune lib UI externe** (design system maison, `docs/DESIGN_SYSTEM.md`), **aucune lib d'état** (4 Contextes maison : Toast/Brand/Cart + impersonation `sessionStorage`), `fetch` natif via couche maison `lib/api.ts` (3 343 l., 242 helpers, 208 appels), proxy same-origin `/api/*` → NestJS (`next.config.mjs:7-10`) | `apps/web/package.json`, `src/lib/api.ts` |
| Packages | `packages/` = placeholder uniquement (« réservé, aucun package partagé créé ») | `packages/README.md` |
| Scripts racine | `dev`, `build`, `test`, `test:e2e`, `lint` (turbo) ; `db:up`/`db:down` (compose local) | `package.json` |
| Scripts API | `dev`, `build`, `start:prod` (`node dist/src/main.js`), `generate` (prisma), `migrate`/`migrate:deploy`, 4 seeds (`db:seed[:knowledge|store|catalog]`), `test` (jest unitaires), `test:e2e`, `lint` | `apps/api/package.json` |
| Lint | script `lint` présent mais **ESLint absent du checkout** (défaut préexistant documenté, `HANDOVER.md` section Q10) | lockfile, docs |

### 5.2 Documentation — couverture et dates (sources relevées, contradictions signalées §14/§20)

| Document | Rôle | Date visible |
|---|---|---|
| `CLAUDE.md` | Architecture durable : repo = plateforme (pas une app client), dev local, prod = VPS séparé, abstraction `PanelTransport`, 2 voies d'installation (installateur web + one-liner = **non développés**, fin de projet), règle d'exploitation, rappel fin de projet | Statut Phase 17 |
| `PROJECT_STATUS.md` (195 l.) | État réel par phase + suivi daté (dernière entrée : restauration backup 24/10) | 2026-10-24 |
| `HANDOVER.md` (184 l.) | Instructions de reprise, dernières tâches GO (Q11 final), leçons | 2026-10-05 |
| `TASKS.md` (1 402 l.) | Ledger d'exécution daté tâche par tâche | 2026-10-05 |
| `CHANGELOG.md` (782 l.) | Résumé chronologique, dernière entrée = restauration backup | 2026-10-24 |
| `DECISIONS.md` (816 l.) | Registre ADR-001→ADR-041 (+addendums) | 2026-09-19 |
| `docs/CHECKLIST-PRODUCTION.md` (306 l.) | Checklist préparation production (A = acquis prouvés / B = opérations non exécutées) | 24/10/2026 |
| `docs/PLAN-DEPLOIEMENT-CODE-DIALI.md` (507 l.) | Plan de déploiement (révision fiabilisation 11/10, tables refaites depuis le code) | 11/10/2026 |
| `docs/RAPPORT-RESTAURATION-BACKUP-20261024.md` (84 l.) | Test de restauration PostgreSQL isolé — **avec distinctions explicites prouvé/non prouvé (§0)** | 24/10/2026 |
| `docs/permissions-matrix.md` (73 l.) | Matrice permissions vérifiée sur le code — **globalement conforme mais obsolète/incomplète** : routes `/api/client/services` et `/api/admin/services` disparues (modèle `Service` supprimé, migration `20260911150000_drop_service`) ; ~60 % de la surface actuelle (store, wallet, payments, branding, cloudflare admin, monitoring, reconcile, deployment-modules, closure…) non couverte | 2026-09-03 |
| Autres docs `docs/` (26 entrées) | GO successifs (paiements V2→V6), rapports Stripe test/socle commercial, dossier incident migrations, design system, parcours commande publique, KB GitHub, plan infrastructure, sql-commandes.txt (historique DB), suivi-projet.html | 2026-09 → 2026-10 |
| Racine restante | `README.md` (45 l., overview), `PROJECT_CONTEXT.md`, `MASTER_PROMPT.md`, `VERIF-EDITEUR-PRODUIT.md`, `DECISIONS.md` | — |

**Contradictions documentaires relevées** (deux sources citées, pas de choix silencieux) :
- **Version de référence** : `docs/CHECKLIST-PRODUCTION.md` référence `463f0146` (« version déployable ») ; l'audit porte sur `dev/next` @ `8dcbc9e` (descendant de `main` @ `064a9a1`, postérieur à `463f0146`). Les statuts « acquis » de la checklist décrivent des faits historiques datés, pas l'état de ce worktree — ce rapport re-vérifie indépendamment.
- « 64 migrations » dans d'anciens documents vs **66** réelles (corrigé dans la checklist elle-même, §A1).
- Commentaire frontend périmé `apps/web/src/lib/api.ts:757-758` (« la carte réelle reste désactivée ») alors que le remboursement `EXTERNAL_CARD` est câblé côté UI (`manager/paiements-carte/page.tsx:238`).

### 5.3 Schéma de base de données (résumé — détail §11)

PostgreSQL 16 pur (`provider = "postgresql"`, `migration_lock.toml` = postgresql) — **aucun marqueur Supabase** (pas d'URL pooler, pas d'extension spécifique, pas de RLS) ; fonctionne avec tout PostgreSQL standard. 58 models, 43 enums, 66 migrations (2026-08-30 → 2026-10-11), 4 seeds (aucun compte de démonstration : bootstrap admin depuis `ADMIN_EMAIL/ADMIN_PASSWORD` env uniquement).

### 5.4 Docker, déploiement, CI

- **Dev** : `docker-compose.yml` = service `postgres` seul (postgres:16-alpine, conteneur `icode-postgres`, 5432, base dev `icode_host_pro`). Pas de Redis (ADR-012).
- **Prod** (`deploy/`, 11 entrées) : `docker-compose.yml` — **aucun port publié** (Coolify = reverse proxy unique) ; services `preflight` (one-shot, **refuse tout démarrage si une variable runtime est vide**), `db`, `api` (healthcheck `/api/health`), `web`, `check-gates` (profil ops), `seed-admin` (profil ops) ; ancre `x-api-env` posant les gates C2/C3/C4/sweeps/simulateur/réconciliateur à `"false"`. `docker-compose.ops.yml` (jobs protégés `migrate`/`backup`/`restore`, gardes `${VAR:?}`), variantes LAN/préprod, `deploy/README.md` (579 l. — installation, migrations protégées, sauvegarde/restauration, mise à jour/rollback, état daté 21/10/2026).
- **Scripts d'exploitation** (`deploy/scripts/`, 11) : `ops.sh` (entrée officielle), `preflight.sh`, `migrate-guarded.sh` (identité SQL vérifiée + backup préalable obligatoire), `backup.sh` (pg_dump + fichiers + manifeste SHA-256, umask 077), `restore.sh` (base vierge exigée, borné), `bootstrap-check.mjs`, `ops-live-check.sh`, helpers.
- **Dockerfiles** : `api.Dockerfile` / `web.Dockerfile` — node:22-bookworm-slim, pnpm 9.15.0, pg_dump 16 (PGDG), **aucun secret**, **aucun migrate/seed au démarrage** (CMD `node dist/src/main.js` / `next start`). Web : `API_UPSTREAM` + `NEXT_PUBLIC_API_URL` **figés au build**.
- **CI** (`.github/workflows/ci.yml`, seul workflow) : push `main`+`feat/**` + PR ; service postgres:16 ; `pnpm install --frozen-lockfile` ; `prisma generate` + `migrate deploy` ; typechecks API+Web ; `next build` (heap 6 Go) ; unitaires (jest) ; e2e (exclusion des 4 suites legacy) ; **refabrication de 3 bases dédiées pré-migratoires** + suites legacy 17B (c3-premig, c4-premig, c4-release/rollback) ; clé `ENCRYPTION_KEY` synthétique par job via fichier privé `$RUNNER_TEMP` (jamais journalisée). **Aucun workflow de déploiement/release ; la CI ne publie aucun artefact.**
- **Observabilité** : `GET /api/health` (SELECT 1 réel) ; logs = console NestJS par défaut — **aucun pino/winston/OTel/Sentry**, **aucune alerte configurée** (`docs/CHECKLIST-PRODUCTION.md` §B6).

---

## 6. Cartographie de l'interface (livrable A0.2)

### 6.1 Vue d'ensemble

- **43 routes** (App Router ; 1 page serveur = `/offres` redirect vers `/shop`, 42 pages client).
- Répartition : **8 publiques** (`/`, `/offres`, `/shop`, `/shop/[slug]`, `/cart`, `/checkout/payment`, `/checkout/success`, `/aide`), **3 auth** (`/auth` 5 modes + MFA + OAuth, `/auth/reset`, `/auth/verifier-email`), **6 espace client** (`/client` avec rubriques `apps|host|help`, `/client/commandes`, `/client/factures`, `/client/portefeuille`, `/client/portefeuille/paiement`, `/client/project`), **1 partagée** (`/profil`), **24 admin `/manager/*`**, **1 support** (`/manager/support`, L1+).
- **Aucune route `/install`** : l'installateur web cité dans `CLAUDE.md` §5 n'est **pas encore développé** (conforme au statut annoncé « fin de projet ») — classe ABSENTE (§15).
- **i18n : interface 100 % française en dur.** Aucun fichier de traduction, aucune lib i18n, `<html lang="fr">` — **support anglais ABSENT** (§15).
- **Thème sombre/clair : réellement implémenté** — script anti-FOUC (`layout.tsx:18`), défaut dark, tokens `[data-theme]` complets dans `globals.css` (4 292 l.), bouton `ThemeToggle` dans tous les shells, persistance `localStorage['ihp-theme']`.
- **Masquage fail-closed piloté serveur** : `deployEnabled`, `PaymentCapabilities`, flags OAuth/Turnstile/self-registration (via `GET /api/public/auth-config`, `GET /api/store/payment-capabilities` — public) ; `null`/absent = **rien d'affiché** (ex. `checkout/payment/page.tsx:55,287`).
- **États** : chaque page gère chargement (`PageLoading`/`store-loading`), erreur (alert + bouton Réessayer), vide (`EmptyState`), accès refusé (composant `Denied` + cartes « Connexion requise »), 404 neutre client. **Manques** : aucun `error.tsx`/`global-error.tsx` ni `not-found.tsx` App Router globaux (une erreur de rendu non attrapée → page Next.js par défaut) — ANO-P3-25.
- **Impersonation = lecture seule visuellement forcée** : bandeau rouge (`app-shell.tsx:31-54`) + boutons `disabled={isImp}` partout.
- Volume inspecté : 43 pages + 13 composants + 6 lib + `globals.css` ≈ **29 029 lignes**. **298 boutons**, **285 `onClick`**, **26 `onSubmit`**, **173 liens** — **tous câblés à un gestionnaire réel** ; 208 appels fetch dans `lib/api.ts`.

### 6.2 Recherche explicite des défauts d'interface (toutes négatives sauf mention)

| Recherche | Résultat |
|---|---|
| `TODO/FIXME/HACK/XXX` dans `src/` | **0** |
| `mock/fake/dummy/lorem` | **0** (la « vitrine » décorative de l'accueil est explicite et `aria-hidden`, commentée « aucun chiffre ni indicateur réel », `page.tsx:242-243`) |
| Gestionnaires vides / `onClick={() => {}}` | **0** |
| Catch silencieux abusifs | 7 occurrences, toutes replis documentés (corps non-JSON `api.ts:348,372,2172,2182` ; sessionStorage indisponible `checkout/*`, `cart/page.tsx:93`) |
| Notifications de succès sans opération métier | **0** (77 `toast.ok` manager vérifiés un à un, chacun suit un appel API avec garde d'échec) |
| Formulaires qui ne persistent rien | **0** (« Coordonnées enregistrées » du panier = persistance **locale par design**, `lib/cart.ts:5-9`) |
| Options désactivées sans explication | **0** (OAuth non activé → « Désactivé » `profil/page.tsx:406` ; upgrade → bandeau explicatif `client/page.tsx:1434`) |
| Options affichées sans module backend | **0** (masquages fail-closed pilotés serveur) |
| `console.log` | **0** |
| Liens vers routes inexistantes | **0** (tous les href vérifiés contre les 43 routes) |
| Composants commentés / feature flags frontend | **0** (seule var build = URL API branding) |

### 6.3 Anomalies d'interface relevées (détail au §14)

A1 — cartes produits inactifs `href="#"` cliquable sans effet (`shop/page.tsx:153`) ; A2 — identité factice `admin` sur 4 pages manager (`securite:182`, `apparence:171`, `connaissance:204`, `reconciliation:560`) ; A3 — 3 `fetch` bruts court-circuitent la couche `apiJson` (pas de retry 401) ; A4 — `dangerouslySetInnerHTML` sur la description produit **sans sanitisation** (`shop/[slug]/page.tsx:259`, contrairement à `/aide` qui sanitise) ; A5 — `window.confirm/prompt` (~16 usages admin) vs composant `ConfirmDialog` se présentant comme leur remplacement ; A6 — re-fetch branding client avec repli `http://localhost:3001` codé dur au build (`brand-provider.tsx:54-55`, `brand-palette.ts:64`) ; A7 — libellé « Augmenter mon quota » = simple navigation vers un bandeau « Le changement d'offre n'est pas encore disponible en ligne » (`client/page.tsx:1083-1091,1434-1440`).

### 6.4 Actions par écran (extrait représentatif — matrice complète disponible sur demande)

- **Boutique/checkout** : `/shop/[slug]` — sélecteur sous-domaine (debounce 500 ms → `POST /api/store/subdomain/check`), radio domaine racine, `continuer()` → panier localStorage → `/cart` ; `/cart` — `POST /api/store/quote` (devis serveur) → `/checkout/payment` ; `/checkout/payment` — `POST /api/store/checkout` **avec `acceptedTotalTtcCents` + `quoteKey` (preuve d'acceptation tarifaire), 409 `PRICING_CHANGED` → re-devis automatique** (`:212-221`) ; carte → `POST /client/payments/orders/:id/card` → page hébergée ; `/checkout/success` — statut réel via `GET /store/orders/:id/status`, « aucune affirmation d'activation non vérifiée ».
- **Espace client** : déploiements (`POST /client/deployments` + `clientRequestId` idempotent via `lib/intent.ts`, auto-poll 8 s pendant DEPLOYING), suppression app 2 étapes (quota libéré vs non libéré distingués dans le toast `client/page.tsx:687-718`), annulation souscription, tickets, codes support, `/client/portefeuille` (recharge virement **justificatif obligatoire**, recharge carte à clé d'idempotence persistée), `/client/project` (préview `codediali.toml`/`netlify.toml`, éditeur env vars).
- **Admin** : 24 écrans vérifiés câblés — éditeur produit 10 onglets, provisioning (provision/force/cancel/terminate/finalize/resync-limits), remboursements avec `Idempotency-Key` (`manager/commandes/page.tsx:208`), validation recharges (bankRef), connecteur Stripe (check/remboursements/webhook-events), DNS Cloudflare live, journal audit paginé, monitoring, réconciliation (6 clés allowlistées + arrêt d'urgence vérifiant la confirmation serveur `reconciliation/page.tsx:514`), apparence (upload logo multipart), sécurité (6 flags + clés Turnstile write-only).

---

## 7. Inventaire des API (livrable A0.3)

### 7.1 Comptes et structure

- Préfixe global `/api` (`setGlobalPrefix`, `main.ts:27`), pas de versioning d'URI.
- **26 modules** `@Module` (racine `AppModule`), **52 contrôleurs** (49 fichiers), **234 endpoints** (235 décorateurs HTTP moins 1 faux positif en commentaire `users.controller.ts:38`), dont **33 publics** et ~201 authentifiés (~140 admin, ~61 client/support).
- Guards **par contrôleur/méthode** (aucun `APP_GUARD` global — tout contrôleur sans `@UseGuards` est public, inventaire exhaustif des 33 fait).
- `ValidationPipe` global `whitelist:true, transform:true` (`main.ts:34`) ; `rawBody:true` pour le HMAC webhook ; CORS origine unique `WEB_ORIGIN` + credentials (commentaire « Tighten before production » `main.ts:29-31`) ; `TRUST_PROXY` configurable, `false` par défaut, littéral `"true"` refusé (`configuration.ts:50-83`).

### 7.2 Modules et contrôleurs (résumé par périmètre)

| Module (fichier) | Points clés vérifiés |
|---|---|
| `auth` (AuthController, MfaController, OAuthController, CheckoutController, PublicAuthConfigController, SecuritySettingsController) | login/register/refresh/logout/forgot/reset/confirm-email-change ; 5 voies d'inscription ; MFA TOTP+OTP email ; OAuth Google/GitHub state signé timing-safe ; impersonation return (seule mutation permise en session imp.) ; `PUT /admin/security` à sémantique PATCH |
| `users` | `/users/me*` (profil, closure-request), admin : liste non paginée, PATCH garde anti-lockout (ni self-demotion, ni dernier ADMIN actif), impersonate (JWT role USER figé + claim `imp`), mfa-reset, createClientProject idempotent |
| `products` (+ nested) | CRUD + options/choix/addons/checkout-fields/categories/free-subdomain-rule/reorder ; `GET /products` non paginé accessible à tout authentifié (DRAFT/DISABLED inclus — ANO-P3-26) ; catalogue public séparé (`public/products[/:slug]`, produits commandables uniquement) |
| `categories`, `packs` | CRUD admin, listes non paginées |
| `servers` | CRUD + sonde `check` + `panel-verify` (Coolify/Hestia) ; `apiTokenEnc` jamais renvoyé (`ServerView`, `servers.service.ts:39-72`) |
| `store` | `quote`/`checkout`/`status` publics ; commandes+factures client (isolation propriétaire, 404 neutre) ; PDF client/admin (`StreamableFile`, rendu figé) ; admin orders (confirm-payment idempotent, provisioning, refunds avec `Idempotency-Key` requis) ; billing-settings, tax-rates, payment-methods (PATCH seulement — seed), payment-settings, reconcile settings, renewal/sweep manuel idempotent (lease), subdomain/check public **sans rate-limit** (ANO-P2-05) |
| `wallet` | solde/transactions paginés ; recharges virement multipart (preuve ≤5 Mo, magic bytes, stockage hors public) ; validation admin CAS PENDING→SUCCEEDED **exactement une fois** + `bankRef @unique` |
| `payments` | connecteur Stripe REST maison (mode test uniquement) + simulateur ; webhooks signés (200 traité/doublon, 401 signature, 500/503 rejeu) ; remboursements carte (plafond, retry, cancel, intervention) ; topups/paiements commande client (montant/devise décidés serveur) |
| `subscriptions` | overlay admin (approbation/suspension/réactivation) + vues client (annulation avec garde apps liées) |
| `deployments` | GitHub→Coolify client (quota pack fail-closed, limites best-effort, SSRF guard sur URLs git), preview/check-empty, hosting-services (gate C2), admin limits-issues + reapply-limits (cooldown 60 s), deployment-modules admin (+ projets Coolify live) |
| `cloudflare` | settings (jeton jamais relu), verify/zones live, domains CRUD, root unique, records create/delete (**pas d'update** — ANO-P3-11), check sous-domaine |
| `branding` | public `GET /brand` (sans id/timestamps) + assets avec **regex anti path-traversal** (`branding-assets.controller.ts:26-36`) ; mutations admin idempotentes, upload logo ≤2 Mo SVG refusé (**pas de magic bytes** — ANO-P3-21) |
| `mail` | settings chiffrés AES-256-GCM (`hasPassword` seulement), `POST test` remonte l'erreur SMTP réelle en 400 |
| `knowledge` | CRUD admin (2 audiences) + catalogue public CLIENT/PUBLISHED ; **query sans DTO** (ANO-P3-05) |
| `audit` | lecture ADMIN paginée (≤200/page), append-only explicite |
| `invitations` | create (token affiché une fois, hash en base), list, revoke idempotent ; **non dédoublonné par email** (ANO-P3-08) |
| `tickets`, `support` | client (création, messages, propriétaire-or-support ≥L1) ; L1+ file/escalade/statuts ; L2+ `POST /support/access` (codes 6 chiffres HMAC, comparaison timing-safe, → impersonation lecture seule) |
| `health` | public, SELECT 1 réel |
| `monitoring`, `manager` | agrégats admin (monitoring expose emails clients + UUIDs Coolify — **admin only**, conforme CLAUDE.md §4) |
| `hosting` | moteur C1/C3/C4 **sans contrôleur** (branches gardées par flags) |

### 7.3 Endpoints publics (33) — exposition assumée et protections

Auth (rate-limités : login 10/min/IP, register/forgot 5/min, reset 10/min, MFA verify/email 5/min, checkout-intent 20/min), `GET /health`, `GET /public/auth-config` (flags + site key Turnstile, jamais le secret), `GET /public/products[/:slug]`, `GET /brand`, `GET /branding/:filename` (regex stricte), `GET /client/knowledge*` (PUBLISHED/CLIENT seulement), `POST /store/quote` (recalcul serveur, zéro écriture), `POST /store/checkout` (OptionalJwtAuthGuard + idempotence + 409 PRICING_CHANGED), `POST /store/orders/:id/simulate-payment` (**double gate** simulateur strict + refus absolu si `NODE_ENV=production`, `config/payment-simulator.ts:24-29`), `GET /store/orders/:id/status` (minimal sans PII, rate-limit administrable + Retry-After — oracle d'existence assumé ANO-P3-INFO), `GET /store/payment-methods` (coordonnées bancaires publiques **par design**), `GET /store/payment-capabilities`, `POST /store/subdomain/check` (**aucun throttle** — ANO-P2-05), `POST /payments/webhook` (**HMAC-SHA256 corps brut, tolérance 300 s, jamais de « default OK »**), `GET|POST /payments/simulated/*` (gated).

### 7.4 PanelTransport — l'abstraction panel (conforme CLAUDE.md §4)

Contrat abstrait `PanelTransport` (`apps/api/src/servers/panel-transport.factory.ts:136`) — **15 méthodes** : `verify`, `createGitApp`, `deployApp`, `applyAppLimits`, `setAppEnvironment`, `applyNodePort`, `resolveExposedPort`, `deploymentStatus`, `deleteApplication`, `stopApplication`/`startApplication`, `listProjects`, `listServers`, `createProject`, `setAppDomain`. Implémentation unique `NodePanelTransport` (HTTP node natif, timeout 8 s). **Deux providers** (`PanelKind = 'HESTIA' | 'COOLIFY'`) : `verify()` supporte les deux ; **toutes les opérations d'hébergement sont Coolify-only** — garde `assertCoolify` (ligne 439-445) lève une erreur explicite pour Hestia (blocage visible, jamais de faux succès). Consommateurs : `ServersService`, `DeploymentsService`, `DeploymentModulesService`, `ProvisioningService`, `OrderCancelService`, `SuspensionEffectsService`, `DeploymentEvidenceService` (connecteur d'evidence — seul lieu du vocabulaire Coolify côté preuves). **cPanel/DirectAdmin : ABSENT** (grep → 2 occurrences : commentaire `schema.prisma:298` « s'ajouteront quand leurs connecteurs seront configurés » + article seed `seed-knowledge.ts:227`).

### 7.5 Anomalies API (détail au §14)

Pas de conflit de routes réel détecté. Ordres déclaratifs sensibles documentés en commentaires (`PATCH /users/me` avant `/:id`, `GET /products/provision-methods` avant `/:id`, `knowledge/categories` avant `/:idOrSlug`). Séparation transport/métier bien respectée (contrôleurs minces) ; 3 exceptions mineures : `AdminBillingController.ensureSettings`, `ClientStoreController.setMyOrderRenewal` (longue logique de cascade dans le contrôleur `client-store.controller.ts:258-369`), `OAuthController` (scénarios link/login/register dans le contrôleur).

---

## 8. Matrice rôles/permissions (livrable A0.4)

### 8.1 Rôles réellement présents

**5 rôles** (`prisma/schema.prisma:18-24`) : `ADMIN, USER, SUPPORT_L1, SUPPORT_L2, SUPPORT_L3`. Hiérarchie source unique (`src/auth/roles.ts:9-15`) : `USER=0 < SUPPORT_L1=1 < SUPPORT_L2=2 < SUPPORT_L3=3 < ADMIN=99`, sémantique **rang ≥** (`RolesGuard`, `roles.guard.ts:24-35`). **Il n'existe PAS de système de permissions granulaires** (`@Permissions`) — autorisation = rang + contrôle d'appartenance en service.

### 8.2 Mécanismes d'autorisation

| Symbole | Fichier | Rôle |
|---|---|---|
| `@Roles(...)` | `auth/decorators/roles.decorator.ts` | déclare le rang exigé |
| `RolesGuard` | `auth/guards/roles.guard.ts` | rang ≥ ; sans métadonnée = laisse passer (routes client) |
| `JwtAuthGuard` | `auth/guards/jwt-auth.guard.ts:35-64` | Bearer + **blocage des mutations en session `imp`** (sauf `@AllowImpersonationMutation`) |
| `OptionalJwtAuthGuard` | `auth/guards/optional-jwt-auth.guard.ts` | checkout unique : token invalide ⇒ traité invité |
| `MfaEnrollOrSessionGuard` | `auth/guards/mfa-enroll-or-session.guard.ts` | enrôlement MFA ou session ; refuse `imp` |

### 8.3 Authentification — mécanismes vérifiés

- **Hybride JWT Bearer 15 min + refresh opaque en cookie httpOnly** (`ihp_refresh`, sha256 au repos, rotation par famille `sessionId` avec CAS + fenêtre de rejeu 10 s + barrière `SELECT … FOR UPDATE` sur la ligne `User` — `auth.service.ts:423-580`). Cookies `httpOnly + SameSite=Lax + Secure (prod uniquement)` (`auth-cookies.service.ts:18-29,94-96`).
- **5 voies d'inscription** : register (cookie d'intention signé + flag admin), free-signup (rate-limit 5/min/IP), invitation (jeton one-time sha256 TTL 7 j), invité checkout (mot de passe temporaire aléatoire envoyé par email), OAuth (state signé comparé timing-safe, email vérifié exigé).
- **Mots de passe** bcrypt coût 10 partout ; comptes OAuth = hash aléatoire (login par mot de passe impossible).
- **Anti-énumération** : `forgot-password` réponse identique compte existant ou non ; en revanche register/free-signup répondent 403 « Un compte existe déjà » (ANO-P3-01).
- **Reset** : jeton one-time sha256 TTL 30 min, supersession, CAS sous transaction, échec générique, destruction de toutes les sessions ; changement d'email = jeton envoyé à la **nouvelle** adresse, CAS + P2002 → 409.
- **CSRF** : pas de jeton dédié — mitigations réelles : mutations exigeant `Authorization: Bearer` (non-envoyable cross-site sans preflight), cookies Lax, CORS origine unique. Seul endpoint sensible en cookie = `POST /auth/refresh` (un CSRF réussi = rotation, pas de vol de token) — résiduel faible ANO-P3-INFO.
- **Stockage client** : aucun token en localStorage (access token minté à la volée via `/api/auth/refresh`, en mémoire JS) ; impersonation en `sessionStorage` uniquement.
- **Impersonation** : JWT `role: USER` figé + claim `imp`, aucune ligne refresh (impossible à prolonger), TTL 60 min, cibles ADMIN refusées, **lecture seule forcée par le guard** ; pas de kill switch d'une session imp en cours (stateless) — ANO-P3-24.

### 8.4 Contrôle d'appartenance par ressource (BOLA/IDOR) — vérification exhaustive

**Aucun endpoint client sans contrôle d'appartenance identifié** (~45 endpoints vérifiés ligne à ligne) :

| Ressource | Mécanisme | Preuve |
|---|---|---|
| Commandes | `customer: ownedBy(user)` = `userId=sub` OU (`email=JWT.email` ET `userId=null`) ; 404 si autrui | `store/client-store.controller.ts:69-73,90,113-114,265-266` |
| Factures + PDF | même `ownedBy` ; chemin disque généré serveur (`path.basename`) | `client-store.controller.ts:166,192-193,230-231,407-411` ; `invoice-pdf.service.ts:63-100` |
| Portefeuille | identité **relue en DB** (`isActive`, email courant) avant rattachement CAS | `wallet/wallet.service.ts:155-238` |
| Abonnements | `findFirst({id, userId})` → 404 | `subscriptions.service.ts:75-83,111-113` |
| Tickets | propriétaire **ou** support ≥ L1 | `tickets.service.ts:33-43` |
| Déploiements | `where {userId: actor.sub}` sur toutes les lectures | `deployments.service.ts:1563,1647,1700` |
| Paiements carte | `ensureOwnedCustomer` + `order.customer.userId === sub` → 404 | `card-payments.service.ts:427,558,571,588,950-967` |
| Codes support | `user.sub` uniquement ; code stocké HMAC-haché | `support-codes.service.ts:67-141` |

Anti-élévation vérifiée : un JWT d'impersonation porte `role: USER` → ne satisfait jamais `@Roles(SUPPORT_*)` ni ADMIN. ~72 routes admin vérifiées derrière `JwtAuthGuard + RolesGuard @Roles(ADMIN)` — **aucune route admin accessible à un USER trouvée**.

### 8.5 Secrets et fuites

- **Aucun secret codé en dur** dans le code de production (recherche sur littéraux `secret|password|apiKey|token` → uniquement mocks de tests `*.spec.ts` et placeholders `.env.example`).
- Secrets applicatifs (SMTP, Cloudflare, Stripe, serveurs, MFA, GitHub OAuth) chiffrés **AES-256-GCM** au repos (`crypto.service.ts`, clé dérivée de `ENCRYPTION_KEY`) et **jamais relus** par l'API : seuls des booléens `has*` sont renvoyés (`servers.service.ts:39-72`, `mail-settings.service.ts:63`, `payment-provider.service.ts:136`, `security-settings.service.ts:8-26`).
- `PublicUser` retire `passwordHash|mfaSecretEnc|githubTokenEnc` (`users.service.ts:13,230-243`) ; `pdfPath` remplacé par `hasPdf` ; vues clients sans refs prestataire.
- Journalisation : `console.log` limités à 4 messages de boot sans secret (`main.ts`) ; PII (email demandeur + IP) dans le journal d'audit append-only, lecture ADMIN uniquement — INFO.

---

## 9. Audit des parcours métier (livrable A0.5 — 6 parcours reconstitués)

### 9.1 A — Catalogue & commande

```
Catalogue public (GET /public/products — status ACTIVE ∧ hidden=false ; prix en centimes,
cycles MONTHLY|YEARLY|ONETIME, pack ramMb/cpuCores/storageLimit/maxApps, TaxRate,
options/choices/addons, freeSubdomainRule, freeDomains[] + initialDomainId)
  → Panier 100 % navigateur (localStorage, aucune persistance serveur avant paiement)
  → Dispo sous-domaine : POST /store/subdomain/check (LIVE Cloudflare + règles produit)
  → Devis serveur : POST /store/quote (MÊME buildPricing que la commande, zéro montant client)
  → Commande : POST /store/checkout (OptionalJwtAuthGuard)
      1. produit commandable → 2. resolveSubdomainAndRoot (racines ACTIVE ∩ allowedDomainIds,
         >1 sans choix → 400) → 3. moyen actif OU wallet (membre, USD only)
      4. buildPricing : produit + options + addons + frais installation + frais du moyen,
         taxe arrondie par ligne, promo unique (retenue si ≥0 ∧ < catalogue)
      5. idempotencyKey = sha256(email|slug|options|addons|moyen|montant|sous-domaine|racine)
      6. resolveIntention : rejeu honnête si commande vivante ; CANCELLED/REFUNDED → chaînage
      6b. PREUVE d'acceptation tarifaire obligatoire si payant (accepted* + quoteKey) sinon
          409 PRICING_CHANGED (« rejeu avant refus »)
      7. C3 ON : fast-fails + verrou User FOR UPDATE + rejeu in-tx
      8. TX atomique : User+Customer, claimInvoiceSequence, Order PENDING_PAYMENT, Invoice
         UNPAID (lignes + snapshots), OrderStatusHistory, consentement renouvellement
      9. total 0 → confirmOrderPaid immédiat ; 10. wallet → débit+confirmation atomiques
      11. email best-effort 2 phases
  → Suivi : GET /store/orders/:id/status (public, minimal, rate-limit admin)
```

**Constats** : A-1 CGV absentes (**P1-02**) ; A-2 stock éditable mais jamais appliqué (P2-07) ; A-3 sous-domaine non réservé au checkout (fenêtre TOCTOU, échec honnête au provisioning — P3-18) ; A-4 résolution de racine dupliquée en 4 endroits alignés par commentaires (P3-19) ; prix 100 % serveur et idempotence multi-niveaux confirmés (constats positifs).

### 9.2 B — Facturation

```
Création : dans la TX commande (ou renouvellement) — Invoice (number unique, orderId @unique,
lignes PRODUCT/OPTION/ADDON/ADJUSTMENT, snapshots legalMentions + billingAddress + dueDate)
Numérotation : claimInvoiceSequence — singleton BillingSetting (INSERT … ON CONFLICT DO NOTHING
puis UPDATE … RETURNING sous verrou de ligne) ; format YYYY-<seq> padStart(4) ; rollback
restitue l'acquisition
Totaux : taxe par ligne (Math.round), frais jamais taxés, devise = BillingSetting (USD défaut)
PDF : RÉEL (pdfkit 0.20.2) — rendu figé octet-identique, mentions figées (jamais BillingSetting
en direct), re-rendu au changement de statut (pdfRenderedStatus), stockage storage/invoices/
HORS répertoire public, téléchargements admin + client (isolation 404)
Portefeuille : service unique, toute écriture en $transaction + FOR UPDATE,
idempotencyKey @unique, débit jamais <0, mono-devise ; recharge virement = PENDING sans effet
de solde → validation admin CAS (exactement un crédit) + bankRef @unique
Remboursements : plafond cumulé sous verrou Order FOR UPDATE ; WALLET_CREDIT dans la MÊME TX ;
EXTERNAL_CARD PENDING tant que providerRef null ; 1 avoir (Invoice CREDIT) par remboursement,
allocation ligne à ligne (restes fiscaux exacts)
Cohérence : confirmOrderInTx = CAS Order PENDING_PAYMENT→PAID ∧ Invoice UNPAID→PAID même TX ;
débit wallet dans la même TX que la confirmation ; règlement refusé si carte ouverte/incertaine
```

**Constats** : numérotation sûre sous concurrence, PDF réellement implémenté, 1 facture/commande, renouvellements liés à l'abonnement **de la chaîne** (jamais « dernier actif »). Dunning : rappel unique J-3 (CAS idempotent) — mais scheduler OFF par défaut (P2-06).

### 9.3 C — Paiements

```
Contrat PaymentConnector : ① StripeConnector — REST RÉEL (fetch api.stripe.com, Bearer
sk_test_, Idempotency-Key, timeout 20 s) — MODE TEST UNIQUEMENT ; ② SimulatedConnector —
AUCUN réseau, événements signés passant par la MÊME chaîne webhook
Résolution : Stripe actif → sinon simulateur (si PAYMENT_SIMULATOR_ENABLED=true ∧
NODE_ENV≠production) → sinon refus net ; opération existante JAMAIS reprise par un autre
fournisseur (resolveFor)
Recharge/paiement commande : montant/devise/référence CDP-… décidés serveur ; providerCallState
DISPATCHED/RESOLVED/UNCERTAIN + dispatchOwner (lease CAS) → page hébergée → webhook signé ou
relecture serveur = confirmPaid (verrou FOR UPDATE, vérifs fournisseur/compte/référence/
montant/devise/livemode, NEEDS_REVIEW sur incohérence) → crédit wallet ou règlement UNE fois
Webhook : HMAC-SHA256 corps brut, tolérance 300 s, timingSafeEqual ; dédoublonnage
@@unique(providerCode, eventId) ; journal PaymentWebhookEvent durable ; cible absente →
needsReconcile avec backoff borné + sweep ON défaut (60 s)
Virement : PaymentMethod BANK_TRANSFER/MANUAL_TRANSFER → validation ADMIN (bankRef)
Simulateur de COMMANDE : double gate (env strict + refus absolu en production)
```

**Constats** :
- **C-2 (P1-01)** : **live refusé par design** — `environment='live'` → 400, `liveEnabled=true` → 400, seules clés `sk_test_` acceptées, `confirmPaid` rejette `livemode:true` (`payment-provider.service.ts`, `card-payments.service.ts:1138`). Aucun encaissement réel possible sans GO distinct.
- **C-1 (P1-01)** : toutes les preuves actuelles reposent sur **simulateur/loopback** — le e2e « Stripe » utilise un mini-serveur FACTICE (`STRIPE_API_BASE` → 127.0.0.1) ; fait historique documenté : catégorie B « Stripe réel » **BLOQUÉE** (aucun compte, aucune clé, aucun appel sortant) — un transport factice ne valide JAMAIS un compte fournisseur réel.
- Positifs : signature vérifiée, idempotence, événements répétés neutres, paiements incertains bloquent tout nouveau règlement, réconciliation durable, remboursements plafonnés.

### 9.4 D — Abonnements & cycle de vie

```
Modèle ORDER-DRIVEN : l'abonnement naît à la CONFIRMATION du règlement (jamais avant) ;
abonnement ACTIF existant → repointage (upgrade, MÊME ligne) ; C3 ON : upgrade refusé (409)
Renouvellement : consentement daté (renewalConsentAt, jamais forcé) → autoRenew +
nextBillingDate ; sweep → createRenewalOrderInTx (barrière de chaîne + flip CAS de la mère,
seules lignes récurrentes recalculées) → payOrderWithWallet (consentement + éligibilité
re-vérifiés SOUS VERROU dans la TX de débit) ; révocation client = cascade à toute la
descendance sous barrière (PATCH /client/orders/:id/renewal)
Suspension impayé : verrou facture puis abonnement FOR UPDATE → CAS ACTIVE→SUSPENDED +
HostingService dans la MÊME TX → effets provider POST-COMMIT : stopApplication (ARRÊT
RÉVERSIBLE, aucune suppression) ; réactivation admin SANS double facturation
Résiliation client : refus si apps liées ou slots consommants (gate C4)
Changement de plan : PAR COMMANDE uniquement (upgradeMySubscription = helper interne sans
route publique) → syncAppLimits re-applique les limites (resize sans redéploiement)
Limites par pack (Phase 17) : resolveEffectiveLimits (PRIMAUTÉ des overrides du module) →
buildLimits → PanelTransport.applyAppLimits (OBLIGATOIRE sur serveur partagé : échec = échec
de step) ; quota d'apps maxApps PAR PACK (jamais fusionné, fail-closed) ; quota DISQUE
enregistré mais NON ACTIF (P3-17)
Jobs planifiés : PAS de @nestjs/schedule — timers setInterval + SweepLease (lease CAS en
base, multi-processus sûr) ; order-lifecycle (expiration PENDING 48 h + relance) et renewal
OFF par défaut ; webhook reconcile ON défaut ; réconciliateur déploiements timer actif mais
moteur OFF par défaut (RECONCILE_ENABLED=false), overrides admin
```

**Constat principal D-1 (P2-06)** : sans activation explicite (`ORDER_SWEEP_ENABLED='true'`, `RENEWAL_SWEEP_ENABLED='true'`), **aucun automatisme** en prod (pas de renouvellement auto, pas de relance d'impayé, pas d'expiration) — décision assumée (Q6) mais à cocher impérativement avant commercialisation. Sweep manuel admin existant (`POST /store/admin/renewal/sweep`, idempotent).

### 9.5 E — Provisioning

```
Déclenchement : postConfirmEffects → provisionOrder (fire-and-forget APRÈS commit ; échec
jamais avalé → sweeps de reprise) ; renouvellements = NO-OP bénin
Routage : C3 ON → capability LIVE sinon 503 fail-closed ; TX-A (verrous Order→Tracking→
Allocation ; claim token+lease 5 min ; réservation HostingService idempotente clé
store:v1:<orderId> + empreinte HMAC) → row Deployment PENDING AVANT le 1er appel réseau →
boucle d'actions sous garde c3Guard (anti-résurrection CANCELLED) → TX-B activation atomique
Étapes (ordre du ProvisionMethod) : CREATE_APP (createGitApp idempotent si coolifyUuid déjà
présent ; applyAppLimits OBLIGATOIRE ; setAppDomain ; résolution port runtime provider →
contrat build-pack → sinon AUCUN port, jamais inventé ; deployApp) ; CONFIGURE_DNS
(resolveEffectiveRoot — effectiveDomainId FIGÉ d'abord, gagne à tout retry →
allocateClientSubdomain → CNAME proxied → setAppDomain + re-deploy best-effort → domainValue
= fqdn, domainStatus READY) ; GENERATE_SSL = NO-OP (SSL géré par Cloudflare proxied) ;
ENABLE_BACKUP = NO-OP (non configurée)
Preuve de mise en ligne — « jamais de faux ACTIVE » : awaitAppReady (poll deploymentStatus
borné 120 s + HTTP 2xx/3xx sur le fqdn) ; sans preuve → reste PROVISIONING + reprise ;
activation = CAS + UNE OrderStatusHistory puis email de livraison avec le fqdn RÉEL
Domaine du provisioning = domaine du checkout : requestedSubdomain + requestedDomainId
persistés au checkout, effectiveDomainId figé AVANT l'allocation DNS (aucune re-sélection au
retry), même fqdn posé sur l'app Coolify et dans le DNS Cloudflare
Annulation/terminaison : cancelProvisioning (CAS + history en une TX ; C4 arrêts + cleanup
deleteApplication ; DNS delete si ownership PROUVÉE, sinon row conservée ; rows locales
supprimées SEULEMENT si externe confirmé ; Invoice lecture seule) ; terminateActiveService
(projet Coolify TOUJOURS conservé, aucun remboursement auto)
Synchronisation : réconciliateur générique ← connecteur d'evidence Coolify (matrice
exhaustive de statuts) ; claim atomique, backoff borné, confirmation terminale sur 2 échecs,
alerte de seuil — JAMAIS ACTIVE/FAILED sur UNKNOWN
```

**Constat E-1 (P3-16)** : `GENERATE_SSL`/`ENABLE_BACKUP` sont des **no-ops** affichés comme étapes configurables (messages honnêtes, mais fonctionnalités sans effet). Positifs : jamais de faux ACTIVE, domaine checkout = domaine provisionné, Coolify invisible côté client (conforme CLAUDE.md §4), échec de step C3 = arrêt complet (aucun appel provider après un résultat incertain).

### 9.6 F — Portefeuille & parcours support

Portefeuille : solde, historique paginé, recharges virement (justificatif obligatoire, validation admin à `bankRef` unique) et carte (via Stripe test). Support : tickets (client + file L1+, escalade L2/L3, statuts), codes d'accès 6 chiffres (HMAC pepper, TTL 60 min, rédemption L2 → impersonation **lecture seule**), clôture de compte (demande ≠ exécution, pièces financières hors périmètre). Tous ces parcours sont câblés UI→API→service avec isolation propriétaire vérifiée.

---

## 10. Audit des intégrations (9 recensées)

| Intégration | 1. Implémentation | 2. Config | 3. Transport | 4. Unitaires | 5. Intégration | 6. E2E réel | 7. Prérequis prod | 8. Preuve de fonctionnement réel |
|---|---|---|---|---|---|---|---|---|
| **Coolify** | PRÉSENTE (15 méthodes PanelTransport) | PRÉSENTE (entité Server, jeton chiffré, UI /manager/serveurs) | **RÉEL** (HTTP natif, timeout 8 s) | `panel-transport.factory.spec.ts`, `deployments.service.spec.ts`, `provisioning.service.spec.ts`, `order-cancel.service.spec.ts`, `suspension-effects.service.spec.ts` | e2e avec transport overridé (couture, zéro réseau) : deployments, c3-provisioning, c4-*, cancel, terminate, suspension | **OUI (fait historique)** : préproduction réelle Coolify 4.4.6 — déploiements #5/#6/#8 DONE + provisioning live prouvé Phase 17 (`node-product-e2e.example.invalid` HTTPS 200, docs CHECKLIST §A3) | serveur Coolify + jeton API ROOT + IP autorisée + ENCRYPTION_KEY | **Documentée** (recette préprod + phases live 15-17/09) ; prod réelle = `panel.example.invalid` (CLAUDE.md §2) |
| **Hestia** | **PARTIELLE** : uniquement `verify` + parse métriques `sysinfo` ; **aucune opération d'hébergement** (deploy/limits/stop → garde explicite) | PRÉSENTE (Server.panelProvider=HESTIA) | RÉEL (HTTP Basic) | `panel-transport.factory.spec.ts`, `servers.service.spec.ts` | `server-panel.e2e-spec.ts` (overridé) ; `suspension-reactivation.e2e` prouve le **blocage explicite** stop/start | NON | serveur Hestia + compte API | **ABSENTE de preuve documentée** (CLAUDE.md : Hestia pour métriques seulement) |
| **cPanel / DirectAdmin** | **ABSENTE** (grep : commentaire `schema.prisma:298` + article KB seed) | ABSENTE | — | — | — | — | connecteur à écrire derrière PanelTransport | — |
| **Cloudflare / DNS** | PRÉSENTE (transport zones + records CRUD + findRecordByName, service allocation sous-domaines + résolveur racine canonique) | PRÉSENTE (singleton chiffré, UI /manager/dns) | RÉEL (api.cloudflare.com v4) | `cloudflare.service.spec.ts`, `cloudflare.transport.spec.ts` | `store-checkout-domains.e2e` (transport overridé), c4-release/rollback | Partiel historique : allocations réelles sur zones example.invalid en dev ; **pas de rapport de preuve dédié** | token CF chiffré en base, zones racine importées | **NON TESTÉE en conditions prod** (transport réel présent, preuve formelle manquante) |
| **E-mail / SMTP** | PRÉSENTE (nodemailer + MailTransportFactory + test admin) | PRÉSENTE (UI /manager/mail, mot de passe chiffré) | RÉEL (best-effort, échecs jamais bloquants) | `mail.service.spec.ts`, `mail-settings.service.spec.ts` | `mail.e2e-spec.ts` (transport stubbé) | Emails de recette testés en navigateur (docs) mais transport SMTP réel non revendiqué | serveur SMTP + credentials chiffrés | **ABSENTE de preuve d'envoi réel documentée** |
| **GitHub / Git** | PRÉSENTE (détection dépôts, token OAuth chiffré, mode URL avec garde SSRF : hôtes privés/réservés refusés) | PRÉSENTE (liaison OAuth profil) | RÉEL (api.github.com authentifié token client) | `github.service.spec.ts` (SSRF inclus) | `deployments.e2e` (overridé) | Parcours client documenté (`docs/kb-creation-apps-github.md`) | (store) repoUrl public ; (client) compte GitHub lié | Pas de preuve dédiée ; le clone est fait par Coolify (repoUrl transmis), pas par la plateforme |
| **Stockage** | PARTIEL : **système de fichiers local uniquement** (storage/invoices, storage/wallet-proofs, branding) — aucun S3/GCS | — | réel (fs) | `invoice-pdf.service.spec.ts`, `wallet.service.spec.ts` | `invoice-billing.e2e`, `wallet-recharge.e2e` | Sauvegarde/restauration du volume prouvées (dump + RESTORE_OK, 24/10) | volume persistant `cdiali-storage` requis | OUI pour la persistance (backup 23/10 restauré 24/10) |
| **Paiements (Stripe + virement + wallet + simulateur)** | PRÉSENTE (StripeConnector REST + SimulatedConnector + virement admin + wallet) | PRÉSENTE (UI admin, secrets chiffrés, gates PaymentSettings) | **Stripe RÉEL mode test uniquement** ; simulateur factice | 7 specs (provider, card-payments, card-refunds, webhook, signature, wallet, refund) | `card-topup`, `order-card-payment`, `stripe-no-simulator` (serveur FACTICE loopback), wallet-*, refunds-* | Parcours navigateur documentés **sur simulateur uniquement** (38/38 + 12/12 GO2, RAPPORT-STRIPE-TEST) | compte Stripe test (à créer) puis GO live distinct + clés + retrait des gardes | **NON** — Stripe réel BLOQUÉ (compte test non créé) ; simulateur ≠ preuve |
| **Files de tâches** | **ABSENTE** (pas de BullMQ/Redis — choix ADR-012) ; timers + leases en base | env + overrides admin | réel (in-process, multi-processus sûr par CAS/lease) | `order-lifecycle.spec`, `renewal.service.spec`, `reconcile.runner.service.spec`, `reconcile.service.spec`, `sweep-guards.spec` | `sweep-timers.e2e`, `reconcile-setting.e2e` | timers e2e prouvés ; prod OFF défaut (voulu) | activation des timers prod ; multi-instances supportées | NON TESTÉE en prod (désactivés par défaut) |

**Conclusion intégrations** : Coolify est la **seule** intégration avec preuve de fonctionnement réel documentée (préproduction). Stripe est implémenté en mode test avec des gardes volontaires anti-live. Aucune intégration n'a été contactée pendant cet audit.

---

## 11. Base de données et migrations (livrable A0.6 — données)

### 11.1 Schéma Prisma (`apps/api/prisma/schema.prisma`, 2 094 lignes)

- **58 models**, **43 enums** (valeurs exactes inventoriées : Role, OrderStatus, InvoiceStatus, CardPaymentStatus, C4*, HostingService*, DeploymentStatus, etc.).
- **Suppression logique : AUCUNE** (grep `deletedAt|isDeleted|archivedAt` = 0). Suppressions **physiques** avec `onDelete` explicites : `Cascade` (User→RefreshToken), `SetNull` (snapshots dénormalisés qui survivent : AuditLog.actor, TicketMessage.author), **`Restrict` fail-closed** (Product.pack, Subscription.product, HostingService.user, Deployment.hostingService). Les « retraits » métier passent par des **statuts** (DISABLED, ARCHIVED, CANCELLED, AccountClosureRequest sans suppression automatique). `AuditLog` = append-only.
- **Intégrité financière** : tous les montants en **`Int` centimes** (jamais Float pour l'argent) ; taxes en `Decimal(7,4)`/`Decimal(5,2)` ; wallet mono-devise (opérations inter-devises refusées) ; idempotence par `idempotencyKey @unique` (WalletTransaction, Refund, CardPayment, HostingServiceAllocation, Order) + CAS/verrous (`dispatchOwner`, `SweepLease`, `claimToken/leaseUntil`).
- Index pertinents sur toutes les tables à fort trafic (userId, status, composites `[status, reconcileNextAt]`, etc.).
- Tables C4 (`C4ProviderAttempt`, `C4Takeover`, `C4StopRequest`, `C4ReleaseEvidence`, `C4ReadinessProof`) **sans FK** — décision figée (ids copiés).

### 11.2 Migrations et seeds

- **66 migrations** (`apps/api/prisma/migrations/`, du `20260830053420_init_auth` au `20261011000001_dispatch_identity`, 30/08 → 11/10/2026) — cohérentes avec le schéma et avec le dump restauré (`_prisma_migrations`=66, rapport de restauration §3).
- **4 seeds** (`seed.ts` bootstrap ADMIN idempotent depuis env — ne réinitialise jamais un mot de passe existant ; `seed-knowledge.ts` idempotent par `[audience,slug]` ; `seed-store.ts` catalogue de vitrine ; `seed-catalog.ts` réparation de chaîne PRODUCT→CATEGORY→PACK→MODULE→SERVER avec self-check). **Aucun compte de démonstration.**
- `prisma migrate dev --create-only` non interactif : les migrations récentes ont été écrites à la main au style Prisma (fait historique HANDOVER).

### 11.3 PostgreSQL / Supabase

- Schéma **PostgreSQL pur (16)** : aucune dépendance Supabase, pas de RLS, pas de pooler. Le produit privilégie PostgreSQL standard conformément à l'attente ; une compatibilité Supabase ne peut être affirmée qu'au titre « tout PostgreSQL standard » — **aucun test Supabase n'existe** (NON TESTÉE).

---

## 12. Configuration et exploitation (livrable A0.6 — exploitation)

### 12.1 Variables d'environnement (clés seulement — aucune valeur reproduite)

- `apps/api/.env.example` (147 l.) : NODE_ENV, PORT, DATABASE_URL, API_PREFIX, JWT_SECRET, JWT_EXPIRES_IN, REFRESH_EXPIRES_IN_DAYS, COOKIE_NAME, INVITE_EXPIRES_IN_DAYS, PASSWORD_RESET_EXPIRES_IN_MINUTES, ENCRYPTION_KEY, PUBLIC_BASE_URL, WEB_ORIGIN, TRUST_PROXY, ADMIN_EMAIL, ADMIN_PASSWORD, TURNSTILE_*, GOOGLE_*/GITHUB_CLIENT_*, SUPPORT_CODE_PEPPER, SUPPORT_CODE_TTL_MINUTES, MFA_OTP_TTL_SECONDS, IMPERSONATION_EXPIRES_IN, OAUTH_STATE_TTL_SECONDS, RECONCILE_*, PAYMENT_SIMULATOR_ENABLED, PENDING_PAYMENT_TTL_HOURS, ORDER_SWEEP_*/RENEWAL_SWEEP_* (commentés = OFF).
- **Clés lues par le code mais absentes de l'exemple** : `HOSTING_C2_ENABLED`, `HOSTING_C3_ENABLED`, `HOSTING_C4_ENABLED`, `HOSTING_FP_KEYS`, `STRIPE_API_BASE` (tests), `PAYMENT_WEBHOOK_RECONCILE_INTERVAL_MS`, `PUBLIC_API_BASE` — mitigé : le compose prod les pose explicitement (`x-api-env` à `"false"`) et `deploy/README.md` documente la table complète refaite depuis le code.
- `apps/web/.env.example` : NEXT_PUBLIC_API_URL. `deploy/.env.example` (116 l.) : compose + ops (BACKUP/RESTORE, PREPROD_*).

### 12.2 Validation et défauts dangereux

- **Pas de zod/joi** : validation maison fail-early — `DATABASE_URL`, `PORT`, `JWT_SECRET` manquants → throw au boot (`configuration.ts:145-153`) ; autres variables = défauts optionnels (ADR-011). `TRUST_PROXY` : littéral `"true"` refusé (XFF forgeable), presets/CIDR seulement. Simulateur : `"true"` strict + **refus total si `NODE_ENV=production`**. Sweeps : `"true"` exact requis.
- **Défauts de dev** (localhost:3000/3001) présents dans `configuration.ts`, `main.ts`, `brand-provider.tsx`, `next.config.mjs` — dangereux **seulement si non-surpassés en prod** ; le service `preflight` refuse le démarrage sur variable vide, mais un placeholder lisible (type « dev-only-change-me » de `.env.example`) **passerait** le contrôle de non-vide → discipline de déploiement requise (ANO-P3-INFO/R-14).
- **Domaines clients codés en dur : AUCUN.** `icodehost.com` : **0 occurrence dans le repo**. `example.invalid` : uniquement commentaires d'exemples/placeholders UI/DTOs — les vraies zones vivent en base. `panel.example.invalid` : doc seulement. Conforme à l'exigence.

### 12.3 Exploitation — sauvegarde, restauration, mise à jour

- **Sauvegarde** : `deploy/scripts/backup.sh` (pg_dump -Fc + fichiers `storage/`/branding + manifeste SHA-256SUMS, umask 077, noms uniques) — outillage livré et prouvé sur VM de test (12/10) et préprod (13/10). Backup réel du 23/10/2026 (`BACKUP-CODE-DIALI-20261023-004050`, dump SHA-256 vérifié) — **préservé, non touché par cet audit**.
- **Restauration** : `restore.sh` (base vierge exigée, archive contrôlée, dumps pré-restauration, ne supprime rien). **Test du 24/10 (commit 8dcbc9e)** : en environnement isolé (conteneur dédié, volume neuf, réseau dédié, `127.0.0.1:5434`), `RESTORE_EXIT=0`, **59/59 tables**, 59 PK / 74 FK / 412 CHECK, `_prisma_migrations`=66, préprod intacte (3212/3443 = 200). **Limites explicites du rapport §0/§6** : restauration **applicative complète NON TESTÉE** (stack/panel/proxy/secrets/volumes) ; **déchiffrement `ENCRYPTION_KEY` historique NON VÉRIFIÉ** (aucune donnée chiffrée lue) ; pas de scénario volumétrique (base quasi vide) ; jamais exécuté sur une cible de production ; rattachement dump↔volume par métadonnées (pas de comparaison donnée-à-donnée) ; manifeste en CRLF (`sha256sum -c` documenté échoue sous Git-bash — procédure à ajuster). **Ressources temporaires de restauration conservées (démontage = autorisation distincte).**
- **Mise à jour/rollback** : arrêt → reconstruction → redémarrage (pas de rolling update) ; rollback applicatif = image du SHA précédent ; restauration de données = procédure distincte réservée à corruption avérée ; jamais de `migrate down` sans sauvegarde + double validation (`deploy/README.md` + checklist §Procédure de retour arrière).
- **RPO/RTO** : proposés (24 h / ~2 h) **non mesurés en prod** ; aucune alerte configurée ; logs console seulement.

---

## 13. Matrice des tests (livrable A0.7)

### 13.1 Inventaire

| Catégorie | Nombre | Framework | Nécessite DB | Nécessite réseau | Exécution isolée possible |
|---|---|---|---|---|---|
| Unitaires API (`apps/api/src/**/*.spec.ts`) | **74** | Jest + ts-jest | Non (Prisma entièrement mocké) | Non (3 fichiers montent un serveur HTTP local éphémère in-process : `cloudflare.transport.spec`, `panel-transport.factory.spec`, `probe-transport.factory.spec` ; 1 mocke `global.fetch`) | Oui, si dépendances installées |
| E2E API (`apps/api/test/*.e2e-spec.ts`) | **55** | Jest e2e + supertest (AppModule réel) | **Oui, PostgreSQL** | Non (transports stubbés : Mail, Panel, Stripe factice, Cloudflare en mémoire) | Non sans DB dédiée |
| Suites legacy 17B | 4 (parmi les 55) | idem | **Oui, bases PRÉ-MIGRATOIRES dédiées** (c3premig/c4premig/c4test, refabriquées par la CI avec contrôles SQL de préconditions) | Non | Non |
| Fixtures partagées | 2 (`hosting-reservation.fixture.ts`, `pricing-acceptance.fixture.ts`) | — | — | — | — |
| Tests web | **1** script autonome (`apps/web/scripts/readiness-tests.mjs`, node:assert, logique pure transpilée en mémoire) | node | Non | Non | Oui |
| **Total fichiers de test** | **132** (74 + 55 + 2 + 1) | | | | |

### 13.2 Couverture thématique constatée

Permissions/RBAC (`core`, `admin`, `rbac-deployment-modules`, `visibility-lists` e2e ; `roles.guard.spec`) · sécurité (`security-settings`, `mfa`, `oauth`, `account-recovery`, `auth-refresh-serialization`, `chain-revocation-barrier`, `impersonation` ; `rate-limiter`, `stripe-signature`, `crypto.service`, `github.service` SSRF) · connecteurs (`server-panel` Hestia/Coolify, `cloudflare.transport/service`, `panel-transport.factory`, `payment-webhook`, `coolify-evidence.connector`) · migrations (4 suites sur bases pré-migratoires + `sweep-guards` prérequis de schéma) · parcours commerciaux (checkout/domains, order-status, payment-confirmation, wallet-payment/recharge, card-topup, order-card-payment, invoice-billing, recurring-billing, refunds/credit-notes, refund-accounting, pricing-consistency, renewal-consent, suspension×3, sweeps, cancel/terminate, stripe-no-simulator).

### 13.3 Exécution pendant cet audit

| Question | Réponse |
|---|---|
| Tests exécutés pendant l'audit | **AUCUN** |
| Motif (blocage) | Conditions d'innocuité non démontrables : e2e exigent PostgreSQL + ports locaux (interdit) ; unitaires exigent l'état d'installation des dépendances (non vérifiable sans risque) et peuvent créer des artefacts de cache non suivis ; risque de toucher aux ressources existantes non écarté |
| Classification | Tous **NON TESTÉS** pour cette session |
| Historique documenté (faits, pas des preuves de cet audit) | Derniers runs complets consignés : 11/10 unit **1434/1434 (74 suites)** + e2e ciblés socle 87/87 (simulateur) ; 07/10 complet 618/618 ; CI GitHub SUCCESS sur `463f0146` (run 38145740652, 18/18 étapes) et sur `6f852b1` (run 39122461784, 18/10) ; parcours navigateur catégorie C 38/38 + GO2 12/12 **sur simulateur** |

**Statut de vérification** : les suites historiques ci-dessus portent sur des commits antérieurs à `8dcbc9e` (mais `8dcbc9e` ne modifie que 5 fichiers de documentation — aucun code n'a changé depuis `463f0146` sur la lignée auditée, donc ces résultats restent représentatifs du code présent, sans toutefois constituer une preuve produite par cet audit).

---

## 14. Registre des anomalies P0/P1/P2/P3

**Aucune anomalie P0 identifiée.** Justification : aucun accès inter-client trouvé (contrôle d'appartenance systématique vérifié sur ~45 endpoints clients), aucune élévation de privilèges, aucun secret en dur, aucune perte/corruption financière possible identifiée dans le code (idempotence, CAS, verrous, montants serveur).

### 14.1 P1 — bloquants commerciaux (2)

**ANO-P1-01 — Paiements par carte : encaissement réel impossible et parcours non validés contre un compte Stripe réel.**
- **Catégorie** : commercial / intégration. **Fonction** : recharges et règlements de commande par carte.
- **Preuve** : `apps/api/src/payments/payment-provider.service.ts` (save : `environment` restreint `'test'`, `liveEnabled` refusé, préfixes `sk_test_` seuls acceptés) ; `card-payments.service.ts:1138` (`livemode:true` rejeté à la confirmation) ; `apps/api/test/stripe-no-simulator.e2e-spec.ts:34-35` (serveur Stripe FACTICE loopback) ; `docs/CHECKLIST-PRODUCTION.md` §B7 (catégorie B bloquée : compte test non créé) ; `docs/RAPPORT-STRIPE-TEST.md` §6 (clés live = GO distinct).
- **Méthode de vérification** : lecture du code + lecture des rapports existants (faits historiques).
- **Impact** : aucun revenu carte possible ; tous les parcours carte actuels prouvés uniquement via simulateur.
- **Risque** : mise en prod sans compte test = parcours carte morts ou non fiables ; retrait des gardes live sans GO = risque financier.
- **Test de confirmation** : exécution du guide `docs/GUIDE-STRIPE-TEST.md` avec un compte Stripe test réel (recharge + règlement + webhook réel + remboursement).
- **Prérequis du test** : création du compte Stripe test, clés `sk_test_/pk_test_/whsec_`, endpoint webhook HTTPS public avec corps brut préservé.
- **Correction potentielle (non implémentée)** : créer le compte test, saisir les clés via `/manager/moyens-paiement`, exécuter la catégorie B ; pour le live : GO explicite + retrait des gardes volontaires.
- **Dépendances/risques de régression** : aucune au stade compte test ; le retrait des gardes live touche `payment-provider.service.ts`, `card-payments.service.ts` (vérifications `livemode`) — à re-tester intégralement (webhooks, NEEDS_REVIEW, plafonds).

**ANO-P1-02 — Aucun consentement aux conditions générales dans le tunnel de commande.**
- **Catégorie** : conformité légale / vente. **Fonction** : checkout public (invité et membre).
- **Preuve** : `apps/api/src/store/dto/checkout.dto.ts` (aucun champ CGV/traitement) ; recherche exhaustive `cgv|terms|consent|accept` (web) et `cgv|termsAccepted|acceptedTerms` (api) → seuls `acceptedTotalTtcCents/acceptedCurrency/acceptedPaymentMethodId/acceptedQuoteKey` (acceptation **tarifaire**) et `renewalConsentAt` (consentement de **renouvellement**) existent ; `apps/web/src/app/checkout/payment/page.tsx` (aucune case CGV).
- **Méthode** : recherche documentée multi-motifs sur schéma, DTOs, services, UI.
- **Impact** : risque juridique (vente à distance sans acceptation des CGV/traitement de données) ; blocant pour une commercialisation sereine.
- **Risque** : contestation de commande, non-conformité RGPD sur le consentement au traitement à l'inscription/checkout.
- **Test de confirmation** : parcours navigateur complet de commande (invité) — vérifier l'absence d'étape d'acceptation (constat déjà établi par code) puis valider la correction.
- **Prérequis** : texte CGV + politique de confidentialité rédigés par le responsable produit.
- **Correction potentielle** : champ `termsAcceptedAt` en base (migration additive) + case obligatoire au checkout + snapshot du texte accepté (comme `legalMentionsSnapshot`).
- **Dépendances/regression** : DTO checkout (validation pipe), idempotencyKey (inclure le consentement), e2e checkout à étendre ; faible risque fonctionnel.

### 14.2 P2 — importants (8)

| ID | Constat | Preuve | Impact | Correction potentielle (non implémentée) |
|---|---|---|---|---|
| **ANO-P2-01** | Swagger/OpenAPI servi **sans condition d'environnement** — contrat des 234 routes consultable anonymement en prod | `apps/api/src/main.ts:40-50` (`SwaggerModule.setup` sans vérif `NODE_ENV`) | Surface d'attaque informationnelle majeure | Gater sur `NODE_ENV !== 'production'` (ou flag dédié) ; à décider (l'admin peut vouloir le garder derrière auth) |
| **ANO-P2-02** | Description produit rendue via `dangerouslySetInnerHTML` **sans sanitisation** côté boutique (contrairement à `/aide` qui sanitise) — XSS si compte admin compromis | `apps/web/src/app/shop/[slug]/page.tsx:259` vs `aide/page.tsx:217` | XSS stocké (contenu saisi par l'admin) | Sanitiser comme `/aide` (DOMPurify maison ou équivalent sans dépendance) |
| **ANO-P2-03** | Rate limiter maison **en mémoire, instance-local** (reset au redémarrage, non partagé) ; combiné à `TRUST_PROXY=false` par défaut derrière un reverse proxy → `req.ip` = IP du proxy → **un seul bucket pour tous les clients** (verrouillage global possible des endpoints limités) | `apps/api/src/auth/rate-limiter.ts:17-44` ; `main.ts:18-24` ; hypothèse topologie (HYPOTHÈSE, à confirmer selon déploiement) | DoS accidentel de l'authentification ; anti-brute-force inefficace multi-instances | Configurer `TRUST_PROXY` selon topologie réelle ; envisager un limiter partagé si multi-instances (ADR-007 PROPOSED) |
| **ANO-P2-04** | Anti-brute-force login **par IP uniquement**, pas de verrou/compteur par compte ; Turnstile OFF par défaut → credential stuffing distribué possible | `apps/api/src/auth/auth.service.ts:250-296` ; `security-settings.service.ts:56-70` (DEFAULT_FLAGS tous OFF, `deployEnabled` true) | compromission de comptes à mot de passe faible (politique = longueur 8) | Activer Turnstile + MFA-for-admins en prod ; envisager un compteur par compte (à équilibrer avec le risque de lockout ciblé) |
| **ANO-P2-05** | `POST /store/subdomain/check` **public sans rate-limit** déclenche un appel **LIVE Cloudflare** : énumération de sous-domaines + consommation du quota API Cloudflare par un visiteur non authentifié | `apps/api/src/store/store-subdomain.controller.ts:20-79` → `cloudflare.service.ts:421` | coût/abus API externe ; énumération | Rate-limit par IP (même `SaRateLimiter`), à décider |
| **ANO-P2-06** | Renouvellements/dunning/suspension et expiration de commandes **désactivés par défaut** (`ORDER_SWEEP_ENABLED`/`RENEWAL_SWEEP_ENABLED` absents = aucun timer) — décision assumée (Q6) mais si non activés en prod : cycle de vie abonnement inopérant (renouvellement solde jamais tenté, impayés jamais relancés/suspendus, commandes pendantes jamais expirées) | `apps/api/src/store/order-lifecycle.service.ts:61-65`, `renewal.service.ts:119-123` ; `docs/CHECKLIST-PRODUCTION.md` §A2/§B3 | modèle économique d'abonnement non opérationnel sans action d'exploitation | activation explicite documentée + monitoring des sweeps ; sweep manuel admin existe (`POST /store/admin/renewal/sweep`) |
| **ANO-P2-07** | Stock catalogue (`Product.stockEnabled/stockQty`) éditable en admin mais **jamais vérifié/décrémenté au checkout** | grep `stockEnabled|stockQty` → `products.service.ts:184,346` + DTOs uniquement, zéro usage dans `store/` | promesse UI admin sans effet métier (survente possible) | soit implémenter la garde au checkout, soit masquer l'édition ; à décider |
| **ANO-P2-08** | Changement d'offre **indisponible en ligne côté client** (bandeau « pas encore disponible »), l'upgrade passe uniquement par commande + repointage administré | `apps/web/src/app/client/page.tsx:1434-1440` ; `checkout.service.ts` (repointage interne) ; `upgradeMySubscription` = helper interne sans route publique | friction commerciale ; charge support/admin | décision produit : exposer un parcours « upgrade » client piloté par commande (le mécanisme interne existe déjà) |

### 14.3 P3 — améliorations (20 principaux, registre non exhaustif à 100 % — recherche systématique effectuée sur les axes demandés)

| ID | Constat | Preuve | Gravité/impact |
|---|---|---|---|
| ANO-P3-01 | Énumération d'utilisateurs sur register/free-signup (403 « Un compte existe déjà ») alors que forgot-password est volontairement neutre | `auth.service.ts:65,101` | faible (cohérence anti-énumération) |
| ANO-P3-02 | Statuts de rate-limit incohérents : checkout → **404**, register/forgot/reset → **401**, MFA/support → **429** | `store/checkout.service.ts:232-235`, `auth.controller.ts:74-78,147-150`, `mfa.controller.ts:86-89` | API incohérente, monitoring faussé |
| ANO-P3-03 | **14+ listes non paginées** : `/users`, `/servers`, `/invitations`, `/knowledge`, `/tickets` (+ **tous les messages de tous les tickets** dans `listMine`), `/client/subscriptions`, `/admin/subscriptions`, `/products`, `/packs`, `/categories`, `/client/deployments` (+ réconciliation LIVE de chaque DEPLOYING à chaque appel), `/admin/monitoring/projects`, `webhook-events` (plafonné 50 sans pagination), topups (plafond 50 avec `total = items.length` **trompeur au-delà de 50**) | `users.service.ts:141-151`, `servers.service.ts:141-143`, `invitations.service.ts:132-136`, `knowledge.service.ts:102-108`, `tickets.service.ts:98-118`, `subscriptions.service.ts:112-137,300`, `products.service.ts:210`, `packs.service.ts:58`, `categories.service.ts:89`, `deployments.service.ts:1562-1568`, `monitoring.service.ts:57-64`, `client-payments.controller.ts:48-51`, `admin-payments.controller.ts:244-271` | dégradation à l'échelle |
| ANO-P3-04 | `GET /admin/deployments/limits-issues` : query `limit` non validée (`parseInt` sans DTO/bornes) → `NaN`/négatif = erreur Prisma 500 au lieu de 400 | `admin-deployments.controller.ts:23-24` | robustesse/validation |
| ANO-P3-05 | `GET /knowledge` : filtres bruts sans DTO (enum invalide → erreur Prisma) | `knowledge.controller.ts:43-49` | idem |
| ANO-P3-06 | Pas de filtre d'exception global : erreurs non-HTTP non normalisées ; `clearCookie` sans `sameSite`/`secure` | `main.ts` (absence) ; `auth.controller.ts:209`, `auth-cookies.service.ts:40-44` | cohérence erreurs/cookies |
| ANO-P3-07 | 6 routes `PUT` à sémantique PATCH (`/admin/security`, `/admin/mail`, `/admin/cloudflare`, `/knowledge/:id`, `/products/:id/categories`, `/products/:id/free-subdomain-rule`) | contrôleurs cités | hygiène REST |
| ANO-P3-08 | Invitations non dédoublonnées par email (plusieurs PENDING coexistent) | `invitations.service.ts` create | admin UX |
| ANO-P3-09 | Recharge wallet **sans clé d'idempotence client** (double-soumission = 2 PENDING distinctes, chaque dépôt validé séparément par l'admin — mitigé) | `client-wallet.controller.ts` | faible (contrôle admin) |
| ANO-P3-10 | PaymentMethod : PATCH only, ni create ni delete via API (seed) | `billing-payment.admin.controller.ts` | admin UX |
| ANO-P3-11 | DNS records : create/delete mais **pas d'update** | `cloudflare.controller.ts:98-120` | fonctionnalité admin partielle |
| ANO-P3-12 | Cartes produits inactifs : `href="#"` cliquable sans effet (badge « Indisponible » compense) | `apps/web/src/app/shop/page.tsx:153` | UX |
| ANO-P3-13 | Identité factice `me={{ email: 'admin', role: 'ADMIN' }}` affichée sur 4 pages manager (securite, apparence, connaissance, reconciliation) | `manager/securite/page.tsx:182`, `apparence/page.tsx:171`, `connaissance/page.tsx:204`, `reconciliation/page.tsx:560` | cosmétique incorrect |
| ANO-P3-14 | 3 `fetch` bruts court-circuitent `apiJson` (pas de retry 401/rotation) | `manager/page.tsx:71-72`, `client/project/page.tsx:129-131` | résilience incohérente |
| ANO-P3-15 | Re-fetch branding client : repli `http://localhost:3001` **codé au build** — sans var de build, échoue silencieusement en prod (repli sur valeur SSR, par design) | `brand-provider.tsx:54-55`, `brand-palette.ts:64` | config déploiement |
| ANO-P3-16 | `GENERATE_SSL`/`ENABLE_BACKUP` = no-ops affichés comme étapes provisioning configurables (messages honnêtes) | `provisioning.service.ts:runAction` (~l.1869-1872) | attente utilisateur |
| ANO-P3-17 | Quota **disque** enregistré/affiché mais non appliqué ; `freeSubdomainsIncluded` purement informatif | `schema.prisma:517-529`, `limits.util.ts:18-19` | promesse UI partielle (décision repoussée post-mise en prod) |
| ANO-P3-18 | Sous-domaine non réservé au checkout (dispo = simple check, allocation au provisioning) — fenêtre TOCTOU sans doublon d'écriture (échec honnête + relance admin) | `checkout.service.ts:resolveRequestedSubdomainUnder` vs `provisioning.service.ts:actionConfigureDns` | cas support |
| ANO-P3-19 | Résolution de racine de domaine **dupliquée en 4 endroits** (politique identique, code copié, aligné par commentaires « #1/#5/#10 ») — risque de divergence future | `CheckoutService.resolveSubdomainAndRoot`, `StoreSubdomainController.check`, `ProductsService.attachFreeDomains`, `CloudflareService.resolveEffectiveRoot` | dette technique |
| ANO-P3-20 | Suite UI : pas d'`error.tsx`/`not-found.tsx` App Router globaux ; `window.confirm/prompt` (~16 usages admin) vs composant `ConfirmDialog` présent ; commentaire API périmé (`api.ts:757`) ; upload logo sans magic bytes (`branding.service.ts:197-218`) ; politique mot de passe = longueur 8 (`register.dto.ts`) ; pepper codes support → repli chaîne vide si `ENCRYPTION_KEY` absente (`support-codes.service.ts:47-53`) ; impersonation sans kill switch (stateless, TTL 60 min) ; détail d'erreur OAuth propagé dans l'URL de retour (`oauth.controller.ts:201-204`) ; `GET /products|/packs|/categories` accessibles à tout USER authentifié **y compris DRAFT/DISABLED** (`products.controller.ts:59-76`) ; ESLint absent du checkout (préexistant) | chemins cités | voir §8/§17 — aucun bloquant |

### 14.4 Points d'attention INFO (assumés, à connaître)

Bearer stateless résiduel ≤15 min après logout/désactivation (choix documenté `auth.service.ts:371-421`) · oracle public d'existence de commande par ID cuid (rate-limit administrable, `checkout.controller.ts:115-142`) · `GET /store/payment-methods` expose les coordonnées bancaires publiques par design · monitoring admin expose emails clients + UUIDs Coolify (admin only, conforme CLAUDE.md §4) · MFA challenges en mémoire (restart = re-login) · invitation consume sans CAS (mitigé par unicité email) · PII (email/IP) dans l'audit log append-only admin · `.env.example` placeholders « dev-only » (preflight ne vérifie que la non-vacuité) · consommation d'invitation sans CAS transactionnel (mitigé par `email` unique).

---

## 15. Fonctionnalités partielles, absentes et non testées (livrable A0.8)

**Légende** : OPÉR-CODE = opérationnelle (preuve de code seulement) · OPÉR-TEST = opérationnelle (test automatisé réussi documenté — fait historique, non réexécuté ici) · PARTIELLE · ABSENTE · BLOQUÉE · NON TESTÉE.

| Fonction | Statut | Justification (preuve) |
|---|---|---|
| Catalogue public + vitrine | OPÉR-TEST | e2e + parcours navigateur documentés ; catalogue live serveur, produits inactifs masqués |
| Tunnel de commande invité/membre (devis→commande→facture) | OPÉR-TEST | e2e `store-checkout-domains`, `pricing-consistency` ; idempotence + preuve tarifaire vérifiées par code |
| Paiement par solde (wallet) | OPÉR-TEST | e2e `wallet-payment` ; débit+confirmation atomiques |
| Recharge virement + validation admin | OPÉR-CODE (exercice complet non revendiqué — checklist §B7) | implémenté, e2e `wallet-recharge` |
| Paiement/recharge par carte | **BLOQUÉE** | gardes live volontaires + compte Stripe test non créé (ANO-P1-01) ; simulateur ne valide pas Stripe réel |
| Renouvellements/dunning/suspension automatiques | OPÉR-TEST mais **OFF par défaut** | e2e `sweep-timers`/`recurring-billing` ; activation prod = NON TESTÉE (ANO-P2-06) |
| Factures PDF | OPÉR-TEST | pdfkit, e2e `invoice-billing` (G : PDF 200), rendu figé |
| Remboursements + avoirs | OPÉR-TEST | e2e `refunds-credit-notes` 27/27 (fait historique), plafonds et idempotence vérifiés par code |
| Provisioning Coolify (store) | **VÉRIFIÉE DE BOUT EN BOUT (fait historique documenté)** | Phase 17 : commande réelle → app publique HTTPS 200 → Order ACTIVE (docs CHECKLIST §A3, PROJECT_STATUS) ; C3/C4 non activables par défaut (gates OFF) |
| Provisioning C3/C4 (réservations durables) | OPÉR-TEST | suites c3/c4 (dont bases pré-migratoires) ; gates OFF au premier boot |
| Déploiement GitHub→Coolify côté client | OPÉR-TEST | e2e `deployments` (transport overridé) + fait historique Phase 16 (déploiement réel 13/09) |
| Domaines/sous-domaines (Cloudflare) | OPÉR-TEST (recette) / NON TESTÉE en conditions prod | e2e + allocations réelles dev (arumdigital) ; pas de rapport de preuve dédié |
| Suspension/réactivation réversibles | OPÉR-TEST | e2e `suspension-*` (3 suites) ; arrêt réversible, jamais de suppression |
| Changement d'offre en ligne (client) | **PARTIELLE** | bandeau « pas encore disponible » (`client/page.tsx:1434`) ; mécanisme interne par commande uniquement (ANO-P2-08) |
| Stock catalogue | **PARTIELLE** | éditable en admin, jamais appliqué (ANO-P2-07) |
| Quota disque | **PARTIELLE** | enregistré/affiché, non actif (décision post-mise en prod) |
| SSL par produit | ABSENTE (no-op) | `GENERATE_SSL` = no-op, SSL géré par Cloudflare proxied |
| Sauvegarde par produit | ABSENTE (no-op) | `ENABLE_BACKUP` = no-op |
| Hestia (hébergement) | **PARTIELLE** | verify + métriques seulement ; opérations d'hébergement refusées explicitement |
| cPanel / DirectAdmin | **ABSENTE** | commentaire `schema.prisma:298` uniquement |
| Support EN / i18n | **ABSENTE** | interface 100 % FR en dur, aucune lib/fichier de traduction |
| `/install` (installateur web) | **ABSENTE (planifiée)** | CLAUDE.md §5 : à développer en fin de projet ; 0 route |
| Commande one-liner serveur vierge | ABSENTE (planifiée) | idem |
| Files de tâches (queue externe) | ABSENTE (choix d'architecture) | timers + leases en base (ADR-012) |
| Stockage objet (S3 etc.) | ABSENTE | fs local uniquement (volume `cdiali-storage`) |
| MFA (TOTP + OTP email) | OPÉR-TEST | e2e `mfa` ; QR généré localement (le secret ne quitte pas la page) |
| OAuth Google/GitHub | OPÉR-TEST | e2e `oauth` ; state signé timing-safe ; désactivé si non configuré |
| Impersonation + codes support | OPÉR-TEST | e2e `impersonation`, `support` ; lecture seule forcée |
| White-label/branding | OPÉR-TEST | e2e + preuve navigateur SSR (fait historique 18/10) |
| Base de connaissance (2 audiences) | OPÉR-TEST | e2e `knowledge` ; HTML client sanitisé |
| Journal d'audit | OPÉR-TEST | e2e `audit`, append-only |
| Monitoring/quota (admin) | OPÉR-CODE | pages câblées ; consommation agrégée |
| Réconciliation déploiements | OPÉR-TEST | moteur OFF par défaut, overrides admin ; e2e `reconcile-setting` |
| SMTP transactionnel | OPÉR-CODE / NON TESTÉE (envoi réel) | nodemailer réel, e2e stubbé, aucune preuve d'envoi réel documentée |
| Supabase | NON TESTÉE | schéma PG standard, aucune dépendance ni test Supabase |
| Restauration applicative complète | **NON TESTÉE** | rapport 24/10 §0 niveau 3/4 |
| Déchiffrement secrets restaurés (`ENCRYPTION_KEY` historique) | **NON TESTÉE** | rapport 24/10 §6-1 |

---

## 16. Prérequis bloquant la commercialisation

Liste consolidée (constats de cet audit + cases vides de `docs/CHECKLIST-PRODUCTION.md` §B, recoupées) — chaque élément requiert une action + une preuve datée + GO :

1. **Compte Stripe test réel** (catégorie B) : clés `sk_test_/pk_test_/whsec_` + endpoint webhook HTTPS public (corps brut) — sans lui, parcours carte non validés et `cardOrderPaymentEnabled` reste false. **Puis** GO distinct pour le live (retrait des gardes volontaires).
2. **Consentement CGV/politique de confidentialité** au checkout + textes juridiques (ANO-P1-02) — prérequis de conformité de la vente.
3. **Activation des sweeps** (`ORDER_SWEEP_ENABLED='true'`, `RENEWAL_SWEEP_ENABLED='true'`) + vérification qu'ils tournent — sinon le modèle d'abonnement ne vit pas (ANO-P2-06).
4. **VPS de production dédié** (séparé des serveurs d'apps clients — CLAUDE.md §3) + domaine public + DNS + HTTPS (autorité = projet Coolify isolé).
5. **`.env` de prod avec secrets neufs** (`JWT_SECRET`, `ENCRYPTION_KEY` **conservée hors VPS — sa perte rend les secrets en base définitivement illisibles**), `NODE_ENV=production`, `TRUST_PROXY` configuré selon topologie (ANO-P2-03).
6. **Décision + activation des protections de sécurité** : Turnstile, MFA-for-admins (tous OFF par défaut), et arbitrage Swagger prod (ANO-P2-01).
7. **SMTP de production** configuré via `/manager/mail` + test d'envoi réel (aucune preuve d'envoi réel à ce jour).
8. **Token Cloudflare de production** via `/manager/dns` + zones racine importées + vérification end-to-end d'une allocation.
9. **Sauvegarde quotidienne planifiée avec détection d'échec** + rétention + stockage hors cible (outillage prêt, planification non décidée) ; **RPO/RTO décidés et mesurés** ; test de déchiffrement des secrets restaurés avec la clé de prod (NON TESTÉ).
10. **Alertes minimales** (webhooks 5xx, `UNCERTAIN`/`NEEDS_REVIEW` persistants, disque, process) — **aucune configurée** ; stratégie de logs (rotation/persistance) à définir (console seule aujourd'hui).
11. **Installateur web `/install` + one-liner serveur vierge** — requis pour le positionnement « self-hosted » du produit (CLAUDE.md §5), à développer en fin de projet + test sur base neuve.
12. **Décision i18n** : support anglais oui/non (interface FR seule aujourd'hui).
13. **Décisions produit pendantes documentées** (GO socle §6) : prestataire live (§6-1), effet infra exact de la suspension (§6-4), numérotation annuelle (§6-6), RGPD + switch inscription gratuite (§6-7) — reprises dans §20.
14. **Démontage des ressources de restauration** (conteneur/volume/réseau de test du 24/10) — en attente d'autorisation distincte (rapport §5).
15. **Validation d'intégration sur le VPS de prod réel** (migrations protégées, gates, seed admin, santé, backup/restore avec données réelles) — jamais exécutée sur une cible de production.

---

## 17. Risques de sécurité et d'intégrité financière

**Sécurité — points forts vérifiés (code)** : rotation de refresh par famille avec CAS + barrière d'identité ; reset password anti-énumération, one-time sous transaction ; secrets chiffrés AES-256-GCM au repos et jamais relus (booléens `has*` uniquement) ; webhook Stripe HMAC sur corps brut, tolérance temporelle, timing-safe, jamais de repli permissif ; impersonation lecture seule par construction (role pinning + guard + absence de refresh) ; SSRF filtré sur URLs git (`github.service.ts:149-252`, testé) ; validation DTO globale whitelist ; assets branding avec anti-path-traversal ; uploads wallet avec magic bytes et stockage hors public ; rate-limits ciblés ; simulateur double-gated anti-prod.

**Sécurité — risques résiduels confirmés** (registre détaillé §8/§14) : Swagger inconditionnel (P2-01) ; XSS potentiel sur description produit (P2-02) ; limiter mémoire + topologie proxy (P2-03, HYPOTHÈSE topologie) ; brute-force par IP seule + protections OFF par défaut (P2-04) ; appel CF public non throttlé (P2-05) ; absence de helmet/CSP (P3) ; DRAFT/DISABLED visibles à tout authentifié (P3-26) ; énumération register (P3-01) ; BOLA/IDOR : **aucun trouvé** ; élévation : **aucune trouvée** ; fuite de secrets : **aucune trouvée** (grep exhaustif, littéraux uniquement dans les mocks de tests).

**Intégrité financière — vérifications** : montants 100 % serveur (quote et checkout partagent `buildPricing`) ; preuve d'acceptation tarifaire obligatoire (409 PRICING_CHANGED) ; idempotence multi-niveaux (hash d'intention, `Idempotency-Key`, clés uniques en base) ; CAS et `SELECT … FOR UPDATE` sur toutes les transitions financières (confirmation, wallet, validation recharge, remboursements) ; un seul crédit/retenue par opération (vérifié par code + e2e historiques de concurrence : 20×100 → 15/5, courses croisées) ; `bankRef @unique` anti double-encaissement ; plafond de remboursement cumulé ; avoirs alloués ligne à ligne ; paiements incertains (`UNCERTAIN`/`NEEDS_REVIEW`) bloquent tout nouveau règlement. **Aucun défaut d'intégrité financière identifié dans le code** ; les risques résiduels sont opérationnels (activation des sweeps, réconciliation Stripe réelle, RPO/RTO).

---

## 18. Plan de validation E2E proposé (à exécuter sur GO, en environnement de recette isolé)

| # | Validation | Prérequis | Preuve attendue |
|---|---|---|---|
| V1 | Rejouer les suites automatisées sur `8dcbc9e` (unit 74 + e2e 55 + legacy 4 sur bases dédiées) | env de test + PostgreSQL dédié + `pnpm install --frozen-lockfile` | sorties complètes horodatées, 0 échec inexpliqué |
| V2 | Parcours Stripe **test réel** (catégorie B) : recharge + règlement commande + webhook réel + remboursement + litige simulé | compte Stripe test créé, endpoint HTTPS public corps brut | traces webhook + statuts + solde cohérents ; selon `docs/GUIDE-STRIPE-TEST.md` |
| V3 | Parcours virement de bout en bout en recette (justificatif → validation → solde → règlement → facture PDF) | SMTP recette opérationnel | traçabilité complète + PDF |
| V4 | Cycle de vie complet AVEC sweeps activés : commande → règlement → échéance → renouvellement auto (solde suffisant/insuffisant) → dunning → suspension → réactivation | env avec `RENEWAL_SWEEP_ENABLED='true'` et fenêtre d'échéance raccourcie | timeline des événements + états Coolify arrêt/relance réels |
| V5 | Provisioning réel de bout en bout sur la cible : commande → provisioning → preuve HTTP publique → email de livraison → annulation/terminaison | serveur Coolify + Cloudflare + SMTP réels | fqdn 200 + états + cleanup sans orphelin |
| V6 | Sécurité ciblée : tentatives IDOR sur 10 ressources clients (404 attendus), brute-force login (429), CSRF cross-site sur mutations (échec attendu), Swagger prod (décision), XSS description produit (payload neutralisé) | env de recette | journal des 404 neutres + throttling constaté |
| V7 | Exercice de restauration applicatif complet (stack + dump + secrets) **avec vérification du déchiffrement** des secrets par la `ENCRYPTION_KEY` de l'époque | env isolé + archive SECRETS du backup | application démarre, admin se connecte, secrets chiffrés relus avec succès |
| V8 | Pagination/charge : listes admin sur volumes réalistes (≥10k commandes), temps de réponse, `total` topups corrigé | jeu de données volumétrique | mesures ; corriger les P3-03 avant |
| V9 | Test d'installation `/install` (une fois développé) sur serveur vierge | livrable fin de projet | base configurée + admin créé + santé 200 |

---

## 19. Plan de correction priorisé par lots (catégories de planification — NI décision d'architecture NI autorisation de modifier)

### Lot A — P0 sécurité et intégrité
- **Objectifs** : n/a — **aucune anomalie P0**. Vigilance : aucun chantier ouvert ; les P2 sécurité sont traités en Lots C/D.
- **Estimation** : nulle.

### Lot B — P1 parcours commerciaux essentiels
- **Objectifs** : rendre la vente conforme (CGV) et les paiements carte validés.
- **Constats** : ANO-P1-01, ANO-P1-02.
- **Fichiers/modules probablement impliqués** : `store/dto/checkout.dto.ts`, `checkout.service.ts`, migration additive (consentement), `payments/*` (aucun code pour le compte Stripe — configuration + validation).
- **Prérequis** : textes juridiques ; création compte Stripe test ; GO.
- **Critères d'acceptation** : case CGV obligatoire bloquante au checkout (invité+membre), snapshot du consentement, e2e étendus ; catégorie B Stripe 100 % verte avec webhooks réels.
- **Tests nécessaires** : V2, V6 (payloads), e2e checkout/consentement.
- **Risques de régression** : idempotencyKey du checkout (inclure le consentement) ; guards Stripe live inchangés tant que pas de GO live.
- **Rollback** : migration additive réversible ; flags paiement.
- **Dépendances** : aucune entre P1-01 (config/validation) et P1-02 (code léger).
- **Décisions requises** : texte CGV (juridique), création compte Stripe, stratégie live.
- **Estimation** : moyenne (le code est léger ; l'essentiel est juridique + validation externe).

### Lot C — P1/P2 provisioning et intégrations
- **Objectifs** : fiabiliser l'exposition des intégrations et les gardes avant prod.
- **Constats** : ANO-P2-05, ANO-P2-06 (activation+monitoring), P2-03 (TRUST_PROXY), preuves manquantes Cloudflare/SMTP.
- **Fichiers/modules** : `store-subdomain.controller.ts`, `rate-limiter.ts`, `main.ts`/`configuration.ts`, déploiement (env).
- **Prérequis** : décision topologie prod (proxy), GO.
- **Critères d'acceptation** : throttle sur subdomain/check ; sweeps activés + vérifiés ; TRUST_PROXY correct ; procédures de preuve Cloudflare/SMTP tracées (V4/V5/V7).
- **Tests** : V4, V5, V6.
- **Risques de régression** : rate-limit sur subdomain/check doit rester compatible UX boutique (debounce déjà côté client).
- **Rollback** : flags env uniquement.
- **Dépendances** : V2 (Stripe) indépendant ; topologie proxy à décider avant.
- **Décisions** : topologie, activation sweeps, Swagger prod.
- **Estimation** : moyenne.

### Lot D — P2/P3 administration et cycle de vie
- **Objectifs** : cohérence métier et robustesse API.
- **Constats** : ANO-P2-07, ANO-P2-08, ANO-P3-02/03/04/05/06/07/08/10/11, P3-16/17/18/19.
- **Fichiers/modules** : contrôleurs/services store, products, invitations, knowledge, cloudflare ; provisioning (no-ops à clarifier).
- **Prérequis** : décisions produit (stock : implémenter ou masquer ; upgrade en ligne : exposer ou non ; no-ops SSL/backup : retirer ou documenter davantage).
- **Critères d'acceptation** : pagination sur les 14 listes ; DTO sur query brutes ; statuts 429 unifiés ; choix stock/upgrade arbitrés et implémentés.
- **Tests** : V8, e2e étendus.
- **Risques de régression** : modération (pagination change les contrats frontend — `total` topups à corriger des deux côtés).
- **Rollback** : par endpoints.
- **Dépendances** : Lot B (checkout) pour le stock/upgrade.
- **Estimation** : élevée (foule de petits chantiers transverses ; à séquencer).

### Lot E — P2/P3 UX, accessibilité, cohérence, i18n
- **Objectifs** : finition produit.
- **Constats** : ANO-P2-01 (Swagger — pourrait aussi relever de C), P2-02 (sanitisation), ANO-P3-12/13/14/15/20 (suite UI), i18n (décision).
- **Fichiers/modules** : `shop/[slug]/page.tsx`, 4 pages manager `me`, `brand-provider.tsx`, `main.ts` (Swagger), éventuelle couche i18n.
- **Prérequis** : décision i18n EN ; décision Swagger.
- **Critères d'acceptation** : 0 `href="#"`, identités réelles partout, sanitisation uniforme, `error.tsx`/`not-found.tsx` globaux, helmet/en-têtes.
- **Tests** : V6, parcours navigateur.
- **Risques de régression** : sanitisation peut casser du HTML riche légitime (à tester sur le catalogue existant).
- **Rollback** : fichiers isolés.
- **Dépendances** : aucune.
- **Estimation** : faible à moyenne (sauf i18n complète : élevée).

### Lot F — Couverture E2E, exploitation et readiness
- **Objectifs** : readiness opérationnel documenté et prouvé.
- **Constats** : §16 items 3-11 (alertes, RPO/RTO, déchiffrement, restore applicatif, installateur, V7/V8/V9).
- **Prérequis** : cible prod identifiée, GO déploiement de recette complète.
- **Critères d'acceptation** : alertes actives, exercice de restauration V7 réussi, RPO/RTO mesurés, installateur livré (fin de projet).
- **Tests** : V1, V7, V8, V9.
- **Risques de régression** : n/a (exploitation).
- **Rollback** : procédures documentées.
- **Dépendances** : Lots B/C pour des parcours complets à éprouver.
- **Estimation** : moyenne à élevée (étalée dans le temps).

---

## 20. Décisions nécessitant le GO du responsable produit

1. **GO 1 — Stripe test** : créer le compte Stripe test (catégorie B) et lancer V2. Sans lui : parcours carte non commercialisables.
2. **GO 2 — Stripe live** (ultérieur, distinct) : retrait des gardes `liveEnabled`/`environment='live'` + clés live. Le code actuel refuse tout encaissement live par conception.
3. **GO 3 — CGV/RGPD** : fournir les textes juridiques (CGV + politique de confidentialité) et valider l'implémentation du consentement (ANO-P1-02). Inclut les décisions pendantes §6-7 (RGPD + switch inscription gratuite).
4. **GO 4 — Activation des automatismes en prod** : `ORDER_SWEEP_ENABLED`/`RENEWAL_SWEEP_ENABLED` (et arbitrages `RECONCILE_ENABLED`, C2/C3/C4) — confirmer la politique de renouvellement automatique par prélèvement de solde.
5. **GO 5 — Topologie prod** : reverse proxy (`TRUST_PROXY`), activation Turnstile + MFA-for-admins, exposition Swagger en prod (oui/non/derrière-auth).
6. **GO 6 — Décisions produit pendantes du socle** : prestataire live (§6-1), effet infra exact de la suspension (§6-4), remise à zéro annuelle de la numérotation (§6-6).
7. **GO 7 — Périmètres affichés** : stock (implémenter/masquer), upgrade en ligne (priorité), no-ops SSL/backup (retrait ou affichage), quota disque (post-mise en prod), Hestia (métriques seulement ?).
8. **GO 8 — i18n** : support anglais oui/non (positionnement marché).
9. **GO 9 — Exploitation** : planification sauvegardes + rétention + stockage hors cible ; RPO/RTO ; alerting ; stratégie de logs ; démontage des ressources de restauration du 24/10.
10. **GO 10 — Ordre des lots** : validation du présent rapport et priorisation B → C → D/E en parallèle → F.

---

## 21. Conclusion et limites de l'audit

CODE DIALI, au commit `8dcbc9e`, est une plateforme **techniquement solide et honnête** : les parcours affichés sont câblés, les protections financières et le contrôle d'accès sont réellement implémentés et testés (historiquement), aucune fonctionnalité factice n'a été détectée, et l'abstraction panel/les gardes de paiement empêchent les fausses promesses. **Elle n'est cependant pas « production ready » au sens commercial** : deux chantiers P1 (paiements carte non validés contre Stripe réel, consentement CGV absent), des automatismes d'abonnement désactivés par défaut, et une couche de durcissement P2 (exposition Swagger, sanitisation, throttling, topologie proxy) séparent l'état actuel d'une mise en prod sereine. La preuve de restauration du commit audité couvre **uniquement** le dump PostgreSQL en environnement isolé — pas l'application, pas le déchiffrement des secrets.

**Limites de l'audit** : lecture seule sans exécution (aucun test ni requête HTTP de cet audit — les résultats de tests cités sont des faits historiques documentés) ; numéros de ligne valables au 24/10/2026 ; certaines gravités (P2-03 notamment) restent des HYPOTHÈSES dépendant de la topologie de déploiement finale ; le registre P3 est priorisé mais pas exhaustif à 100 % (axes de recherche systématique couverts) ; aucune donnée réelle, aucun fournisseur, aucune ressource de restauration ni le backup du 23/10 n'ont été touchés.

*Fin du rapport. Ce document est un constat ; toute correction requiert un GO distinct du responsable produit.*

<!-- FIN-RAPPORT -->
