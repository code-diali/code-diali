# AUDIT DE COMMERCIALISATION — CODE DIALI / iCode Host Pro

| | |
|---|---|
| **Date de l'audit** | 28 octobre 2026 |
| **Dépôt audité** | `<LOCAL_WORKSPACE>` |
| **Branche** | `feat/v1-phase1-paiements` |
| **HEAD audité** | `76b9735fd10ec0f9fa5bb6331933974ca7737887` |
| **Merge-base avec `main`** | `064a9a1af1b8f1f838ab5ff30ed04b4ce8191148` |
| **Nature** | Phase 0 — audit en **lecture seule** |
| **Statut** | Rapport final de phase 0 — **arrêt avant « GO PHASE 1 »** |
| **Audit de référence** | `docs/AUDIT-FONCTIONNEL-PRODUCTION-READY-20261024.md` (non suivi, rédigé sur `8dcbc9e`) |

**Portée et méthode.** Cet audit repart de l'application réellement présente dans le dépôt. Il ne réutilise pas les conclusions de l'audit du 24/10 sans les re-vérifier : chaque constat ci-dessous a été confronté au code au HEAD `76b9735`, qui contient les corrections M1–M10 postérieures à cet audit. Les preuves sont des chemins de fichiers et des numéros de ligne relevés pendant la session. Les tests listés en section 9 ont réellement été exécutés ; tout le reste est explicitement signalé comme **non exécuté**.

**Conventions de lecture.**

- **FAIT** : vérifié directement dans le dépôt (code, configuration, sortie de commande).
- **HYPOTHÈSE** : déduction raisonnable, non prouvée par une exécution.
- **RECOMMANDATION** : action proposée, non encore réalisée.
- **NON VÉRIFIÉ** : impossible à trancher localement sans accès externe ou sans écriture en base.

---

## 1. Résumé exécutif

### 1.1 Verdict

Le socle technique est **solide et nettement au-dessus de la moyenne** pour un projet à ce stade : architecture NestJS/Next.js cohérente, 58 modèles Prisma et 68 migrations, 48 contrôleurs, 74 suites de tests unitaires (1 440 tests) qui passent, typechecks API et Web verts, idempotence et verrous sur les flux financiers, scoping utilisateur systématique, secrets chiffrés, webhook à signature en temps constant, simulateur de paiement doublement verrouillé.

**Mais le produit n'est pas commercialisable en l'état.** Le blocage n'est pas technique au sens « ça ne compile pas » : c'est un blocage de **chaîne de valeur** (on ne peut pas encaisser réellement) et de **conformité de la vente** (on ne peut pas vendre légalement), doublé d'un déficit d'**exploitation** (rien n'alerte, rien ne se répare tout seul).

### 1.2 Les cinq constats qui décident du GO

| # | Constat | Nature | Conséquence |
|---|---|---|---|
| 1 | **L'encaissement par carte réelle est impossible par construction** : `environment=live` et `liveEnabled=true` sont refusés, seules les clés `sk_test_` sont acceptées, et `livemode:true` est rejeté à la confirmation. | Bloquant commercial | Aucun euro ne peut entrer par carte. |
| 2 | **La conformité de la vente est incomplète** : CGV à l'état de texte provisoire, pas de politique de confidentialité, pas de mentions légales publiques, pas de consentement cookies. | Bloquant juridique | Vente non conforme (RGPD / droit de la consommation). |
| 3 | **L'exploitation n'est pas supervisée** : `ORDER_SWEEP_ENABLED`, `RENEWAL_SWEEP_ENABLED` et `RECONCILE_ENABLED` valent `"false"` dans le compose de production ; aucune alerte, aucun APM, aucun log structuré. | Bloquant opérationnel | Abonnements et commandes ne « vivent » pas ; panne silencieuse. |
| 4 | **Le provisionnement peut rester bloqué en `PROVISIONING` sans reprise automatique ni alerte** : le client a payé, le service n'existe pas, personne n'est prévenu. | Bloquant opérationnel | Perte de confiance, remboursements, support. |
| 5 | **Plusieurs fonctions annoncées sont inopérantes** : stock produit jamais appliqué au checkout (survente), changement d'offre indisponible en ligne, pagination quasi absente. | Dette fonctionnelle | Promesse commerciale non tenue. |

### 1.3 Ce qui est réellement prêt

Sont **vérifiés comme fonctionnels dans le code et couverts par des tests** : authentification (JWT + refresh en cookie `httpOnly`, MFA, OAuth, réinitialisation), contrôle d'accès par rang avec vérification d'appartenance, catalogue et panier, devis et commande avec prix recalculés côté serveur, idempotence des commandes et des recharges, portefeuille et grand livre, factures et PDF, webhook Stripe (HMAC `timingSafeEqual`, tolérance 300 s, corps brut), remboursements carte, gestion des déploiements et domaines, support/tickets, journal d'audit, thème de marque.

### 1.4 Recommandation de séquence

Ne pas ouvrir de chantier « nouvelle fonctionnalité ». Traiter dans cet ordre :

1. **Phase 1 — Conformité de la vente** (juridique + pages légales + consentement). C'est le prérequis le moins coûteux et le plus bloquant.
2. **Phase 2 — Encaissement réel** (Stripe test réel puis live, webhook public, réconciliation).
3. **Phase 3 — Exploitation** (sweeps, alerting, logs, runbooks).
4. **Phase 4 — Robustesse du provisionnement** (reprise, idempotence, états terminaux).
5. **Phase 5 — Dette fonctionnelle** (stock, upgrade, pagination).
6. **Phase 6 — Durcissement transverse** (headers, filtre d'exceptions, ESLint, i18n).
7. **Phase 7 — Validation finale** (e2e complet, charge, restauration, go/no-go).

---

## 2. État technique réel du dépôt

### 2.1 Git — FAIT

```
branche        : feat/v1-phase1-paiements
HEAD           : 76b9735fd10ec0f9fa5bb6331933974ca7737887
main           : 064a9a1af1b8f1f838ab5ff30ed04b4ce8191148
merge-base     : 064a9a1
index          : vide
non suivis     : docs/AUDIT-FONCTIONNEL-PRODUCTION-READY-20261024.md
                 start-local.ps1
stash          : stash@{0} — « docs/suivi-projet.html pre-alignement 463f0146 » (intact)
```

**Historique de la branche au-dessus de `main`** :

```
76b9735  feat(security): V1 phase 1 - durcissements (M8-M10)
c79c9ae  feat(provisioning): V1 phase 1 - garde produit desactive (M7)
f59917c  feat(store): V1 phase 1 - CGV obligatoires + parcours paiements (M1-M6)
8dcbc9e  docs(restauration): test de restauration PostgreSQL du backup reussi
```

Aucun commit n'a été créé, modifié, déplacé ni poussé pendant cet audit. `dev/next` pointe sur `8dcbc9e` (local, non poussé).

**Worktrees (inchangés)** :

| Chemin | HEAD | Branche |
|---|---|---|
| `Documents\Projet iCode Host` | `064a9a1` | `main` |
| `Documents\iCode-Host-DevNext` | `76b9735` | `feat/v1-phase1-paiements` |
| `Documents\iCode-Host-Recette` | `064a9a1` | `feat/preprod-reproductible-v3` |
| `...\.kilo\worktrees\lackadaisical-clipper` | `a55ffcd` | detached |

Le dépôt principal (`Projet iCode Host`) conserve ses 32 entrées de `git status` préexistantes. Le backup `BACKUP-CODE-DIALI-20261023-004050` est présent et n'a pas été touché.

### 2.2 Structure du monorepo — FAIT

```
pnpm-workspace: apps/*, packages/*
apps/api   NestJS 11, Prisma 6, PostgreSQL 16
apps/web   Next.js 15 (App Router), React
packages/* bibliothèques partagées
deploy/    compose, scripts ops, preflight, backup/restore
docs/      documentation projet (~20 documents)
.github/workflows/ci.yml
```

**Volumétrie mesurée** :

| Élément | Nombre |
|---|---|
| Modules NestJS | 26 |
| Contrôleurs | 48 |
| Services | 53 |
| DTO | 62 |
| Suites de tests unitaires | 74 |
| Fichiers e2e | 55 |
| Modèles Prisma | 58 |
| Enums Prisma | 43 |
| Migrations | 68 |
| Pages Web (`page.tsx`) | 44 |
| Composants Web | 23 |
| Route handlers Next (`route.ts`) | 0 |
| Workflows CI | 1 (`ci.yml`) |

### 2.3 Scripts de développement, compilation, production — FAIT

**API (`apps/api/package.json`)** : `build` (nest build), `start`, `start:dev`, `start:prod`, `prisma generate`, `migrate`, `migrate:deploy`, `db:seed`, `db:seed:knowledge`, `db:seed:store`, `db:seed:catalog`, `test`, `test:e2e`, `lint`.

> **Anomalie** : le script `lint` est déclaré mais **aucune configuration ESLint n'existe** dans le checkout (voir ANO-P2-08).

**Web (`apps/web/package.json`)** : `dev` (`next dev`), `build` (`next build`), `start` (`next start`) — **et rien d'autre**. Pas de `typecheck`, pas de `lint`, pas de `test`.

**Racine** : orchestration pnpm. Le démarrage local Windows est assuré par `start-local.ps1` (non suivi par Git, SHA-256 `f583e5ad…bb5ef4`), qui n'a pas été modifié pendant cet audit.

### 2.4 Configuration locale — FAIT (aucune valeur de secret lue)

- Base de validation : `icode_host_pro_v1phase2`, PostgreSQL 16.15, conteneur `icode-postgres` sain sur `5432`.
- API : `http://localhost:3001`, PID 32108. Web : `http://localhost:3000`, PID 35068.
- `GET /api/health` → **HTTP 200** `{"status":"ok","database":"ok"}`.
- `GET /` (Web) → **HTTP 200**.
- Swagger : `/api/docs`, **conditionné à `NODE_ENV !== 'production'`** (vérifié dans `apps/api/src/main.ts`).

**`.env` de production (compose)** — variables présentes, valeurs non lues : `NODE_ENV=production`, `JWT_SECRET`, `ENCRYPTION_KEY`, `TRUST_PROXY=uniquelocal`, `PAYMENT_SIMULATOR_ENABLED="false"`, `ORDER_SWEEP_ENABLED="false"`, `RENEWAL_SWEEP_ENABLED="false"`, `RECONCILE_ENABLED="false"`.

**Secrets — FAIT** : un balayage des fichiers suivis à la recherche de motifs `sk_live_`, `sk_test_`, `whsec_`, clés privées PEM et URLs PostgreSQL avec mot de passe n'a produit **aucun secret réel**. Les 24 occurrences trouvées sont des placeholders (`.env.example`), des identifiants de test (CI, base locale `icode`), ou des exemples documentaires. Aucune valeur n'a été affichée pendant l'audit.

### 2.5 Tests — FAIT (exécutés)

| Contrôle | Commande | Résultat |
|---|---|---|
| Typecheck API | `tsc --noEmit --incremental false -p tsconfig.json` | **exit 0** |
| Typecheck Web | idem dans `apps/web` | **exit 0** |
| Tests unitaires API | `jest --ci --silent` | **74/74 suites, 1 440/1 440 tests, exit 0** (~119 s) |

Les tests unitaires sont **mockés** : aucun n'ouvre de connexion Prisma réelle (vérifié par recherche de `new PrismaClient`, `$connect`, `DATABASE_URL` dans `src/**/*.spec.ts`). Les e2e, eux, écrivent en base et **n'ont pas été exécutés** (interdit en phase 0).

### 2.6 Prisma et migrations — FAIT

- 58 modèles, 43 enums, 68 migrations.
- Migrations **inchangées** pendant l'audit : `_prisma_migrations.finished_at` maximal = `2026-10-26 01:18:53`.
- Enums clés vérifiés : `OrderStatus` (`PENDING_PAYMENT, PAID, PROVISIONING, ACTIVE, SUSPENDED, CANCELLED, REFUNDED`), `SubscriptionStatus`, `DeploymentStatus`, `CardPaymentStatus` (dont `NEEDS_REVIEW`).
- Seeds disponibles : `seed.ts`, `seed-catalog.ts`, `seed-knowledge.ts`, `seed-store.ts`.

### 2.7 Documentation — FAIT

`docs/` contient une vingtaine de documents, dont `CHECKLIST-PRODUCTION.md`, `PLAN-DEPLOIEMENT-CODE-DIALI.md`, `DESIGN_SYSTEM.md`, `GO-CLOTURE-*.md`, `DOSSIER-CLOTURE-PAIEMENTS.md`, `DOSSIER-INCIDENT-MIGRATIONS.md`, `audit-socle-commercial.md`, et l'audit du 24/10.

**Constat** : la documentation est abondante mais **les statuts se contredisent** d'un document à l'autre (certains décrivent un état d'avant les correctifs M1–M10). Voir ANO-P3-05.

### 2.8 CI et déploiement — FAIT (lecture)

`.github/workflows/ci.yml` : un seul job « Unit + e2e (Postgres) » qui enchaîne checkout, pnpm, Node 22, génération d'une `ENCRYPTION_KEY` synthétique, vérification des prérequis d'environnement, `pnpm install --frozen-lockfile`, `prisma generate`, `migrate deploy`, typecheck API, typecheck Web, tests, e2e.

**Non vérifié** : le fait que ce workflow soit vert au HEAD `76b9735` (pas d'accès réseau / pas d'exécution GitHub Actions autorisée).

`deploy/scripts/` contient : `backup.sh`, `restore.sh`, `preflight.sh`, `ops.sh`, `ops-live-check.sh`, `migrate-guarded.sh`, `bootstrap-check.mjs`, `envrc.sh`, `paths.sh`, `pg-conn.sh`, `gen-preprod-cert.sh`.

---

## 3. Inventaire des fonctionnalités existantes

Statut : **V** = vérifié dans le code et couvert ; **P** = présent, partiellement vérifié ; **I** = incomplet ; **D** = défectueux ; **A** = absent ; **?** = non vérifié.

### 3.1 Installation et configuration

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Bootstrap base (migrations + seeds) | P | `apps/api/prisma/`, scripts `migrate:deploy`, `db:seed*` |
| Installateur Web `/install` | A | `apps/web/src/app/install` inexistant |
| Vérification d'environnement au démarrage | V | `deploy/scripts/bootstrap-check.mjs`, `preflight.sh` |
| Configuration initiale guidée (admin, produit, pack) | I | seeds uniquement, pas de parcours guidé |
| Démarrage local Windows | V | `start-local.ps1` testé (start, stop, idempotence, health) |

### 3.2 Authentification, sessions, rôles

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Login email/mot de passe | V | `auth/auth.service.ts`, `auth.controller.ts` |
| JWT access + refresh en cookie `httpOnly` | V | `auth-cookies.service.ts` (`httpOnly`, `sameSite=lax`, `secure` si prod) |
| Rotation du refresh + single-flight côté Web | V | `apps/web/src/lib/api.ts` |
| MFA (TOTP + email) | V | `auth/mfa/*`, rate limit `mfaVerify` 5/min |
| OAuth | P | `auth/oauth/oauth.controller.ts` — dépend d'un fournisseur externe non testé |
| Réinitialisation mot de passe | V | rate limits `passwordReset` 5/min, `passwordResetConfirm` 10/min |
| Vérification d'email | V | `/auth/verifier-email` |
| Rôles et rang hiérarchique | V | `auth/roles.ts`, `roles.guard.ts` |
| Impersonation lecture seule | V | `jwt-auth.guard.ts` : refus sur POST/PUT/PATCH/DELETE si `imp` |
| **Garde globale (`APP_GUARD`)** | A | aucune occurrence — protection **par contrôleur** (100 `@UseGuards`, 93 `@Roles`) |

> Un contrôleur ajouté demain sans `@UseGuards` serait **public par défaut**. C'est un risque de gouvernance, pas une faille actuelle (les 10 contrôleurs sans garde sont tous publics par nature et justifiés, voir §6.2).

### 3.3 Entreprises, clients, administration

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Espace client | V | `apps/web/src/app/client/*` (commandes, factures, portefeuille, projet) |
| Espace manager | V | 22 pages `manager/*` |
| Gestion utilisateurs + invitations | V | `users`, `invitations`, `manager/utilisateurs`, `manager/invitations` |
| Journal d'audit | V | `audit/audit.controller.ts`, `manager/journal` |
| Sécurité du compte (2FA, sessions) | V | `auth/security/security-settings.controller.ts`, `manager/securite` |
| Marque / apparence | V | `branding/*`, `manager/apparence` |

### 3.4 Catalogue, packs, tarification

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Produits (CRUD, slugs, publication) | V | `products/*`, `manager/produits`, `manager/produits/[id]` |
| Packs d'hébergement et limites | V | `packs/*`, `manager/packs` |
| Catégories | V | `categories/*`, `manager/categories` |
| Taxe | P | `manager/taxe` — règles présentes, application non re-vérifiée |
| Vitrine publique | V | `/shop`, `/shop/[slug]`, `/offres`, `products/public-products.controller.ts` |
| **Stock produit** | D | `stockEnabled`/`stockQty` stockés mais **jamais lus au checkout** (ANO-P2-03) |
| Sanitisation des contenus produit | V | `lib/sanitize.ts` (M-correctif) |

### 3.5 Panier, devis, commande

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Panier | V | `/cart` |
| Devis serveur (`POST /store/quote`) | V | `store/checkout.controller.ts:52` — mais **non throttlé** (ANO-P2-01) |
| Commande invité / membre | V | `checkoutGuest`, `OptionalJwtAuthGuard` |
| Prix recalculés côté serveur | V | `checkout.service.ts` |
| Idempotence commande | V | en-tête `Idempotency-Key`, hash déterministe sur `Order` |
| Consentement CGV | V (code) / I (texte) | `Order.termsAcceptedAt`, `Order.termsVersion`, `TERMS_VERSION` |
| Commande gratuite (total 0) | V | M2 — passe sans moyen de paiement |
| **Pagination des listes** | I | un seul contrôleur paginé (`admin-deployments`) |
| **Changement d'offre en ligne** | A | message explicite « pas encore disponible » (`client/page.tsx:1435`, `checkout/payment/page.tsx:313`) |

### 3.6 Paiements, factures, remboursements, portefeuille

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Portefeuille + grand livre | V | `wallet/*`, `manager/recharges` |
| Recharge par virement (admin) | V | `PaymentSettings.bankTransferTopupEnabled`, référence obligatoire 3–120 |
| Recharge par carte (Stripe test) | P | `card-payments.service.ts` — **test uniquement**, `livemode:true` rejeté |
| **Encaissement carte réel (live)** | A (volontaire) | `payment-provider.service.ts:160-205` refuse `live`/`liveEnabled` |
| Webhook Stripe signé | V | `stripe-signature.ts` (HMAC, `timingSafeEqual`, tolérance 300 s), `rawBody: true` |
| Simulateur de paiement | V (verrouillé) | double gate : `NODE_ENV !== 'production'` **et** `PAYMENT_SIMULATOR_ENABLED === 'true'` ; 404 sinon |
| Remboursements carte | V | `card-refunds.service.ts` (plafonds, refus des mixtes) |
| Factures + PDF figés | V | `client/invoices`, `invoices/:id/pdf`, `manager/facturation` |
| Réconciliation | P | `manager/reconciliation`, `RECONCILE_ENABLED="false"` par défaut |
| **Paiement par prélèvement/SEPA** | A | non présent |

### 3.7 Provisionnement, déploiements, Coolify

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Provisionnement après paiement | P | `store/provisioning.service.ts` — transitions tracées, mais reprise incomplète |
| Intégration Coolify (projets, déploiements) | P | `deployments/*`, `coolflare`, `servers/*` — dépend d'un Coolify réel |
| Déploiements Git (repos, détection) | P | `deployments.controller.ts` (GitHub) |
| Domaines / sous-domaines / DNS | P | `store-subdomain.controller.ts` (20/min), `manager/dns`, `cloudflare/*` |
| Vérification DNS/HTTPS | P | `deploy/scripts/ops-live-check.sh` — non exécuté |
| WordPress / e-mail | ? | modules `mail`, `hosting` présents ; parcours non re-vérifié |
| **Reprise automatique d'un provisioning échoué** | A | aucune alerte, aucun retry planifié (ANO-P1-04) |

### 3.8 Support, notifications, journalisation

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Tickets client | V | `tickets/*`, `client` (45 occurrences), `listMyTickets`, `createTicket` |
| Console support | V | `support/*`, `manager/support`, impersonation lecture seule |
| Base de connaissances | V | `knowledge/*`, `manager/connaissance` |
| Notifications e-mail | P | `mail/*` — dépend d'un SMTP réel non testé |
| Journal d'audit | V | `audit/*` |
| **Logs structurés / APM** | A | aucun `pino`, `winston`, `sentry`, `opentelemetry`, `prom-client` |
| **Alerting** | A | `monitoring.service.ts` = agrégation offline, aucune alerte |

### 3.9 Sécurité applicative, abus, limitation de débit

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Validation des entrées | V | `ValidationPipe` global (`main.ts`), 62 DTO `class-validator` |
| Rate limiting | P | `SaRateLimiter` en mémoire, presets ciblés — **pas de garde globale**, **pas de `/store/quote`** |
| **Helmet / en-têtes de sécurité / CSP** | A | aucun `helmet`, aucune CSP |
| **Filtre d'exception global** | A | aucune occurrence `@Catch(` / `useGlobalFilters` |
| CORS restreint | V | `WEB_ORIGIN` dans `main.ts` |
| `trust proxy` | V | `TRUST_PROXY=uniquelocal` en prod |
| Chiffrement des secrets | V | AES-256-GCM (`crypto/*`, `MailCryptoError`) |
| Webhook : anti-rejeu | V | tolérance 300 s + signature temps constant |
| Montants en centimes, calcul serveur | V | vérifié sur `checkout` et `card-payments` |
| CAS / verrous `FOR UPDATE` | V | flux financiers |

### 3.10 Paramètres, langues, expérience utilisateur

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Paramètres plateforme | V | `manager/*` (paiement, taxe, mail, dns, monitoring) |
| **i18n / multilingue** | A | 0 fichier de traduction ; français codé en dur |
| **Pages d'erreur / 404 / chargement** | A | ni `error.tsx`, ni `not-found.tsx`, ni `loading.tsx` |
| Design system | V | `DESIGN_SYSTEM.md`, `components/*` |
| Accessibilité | ? | non auditée |

### 3.11 Sauvegarde, restauration, incident

| Fonction | Statut | Preuve / remarque |
|---|---|---|
| Sauvegarde PostgreSQL | V | `deploy/scripts/backup.sh` |
| **Restauration PostgreSQL testée** | V | rapport du 24/10 (`8dcbc9e`) — dump restauré avec succès |
| Restauration applicative complète | ? | non testée de bout en bout |
| **Déchiffrement après restauration (`ENCRYPTION_KEY`)** | ? | non testé — risque majeur (ANO-P2-11) |
| Procédure d'incident | P | `DOSSIER-INCIDENT-MIGRATIONS.md` |

---

## 4. Matrice de maturité par domaine

| Domaine | Vérifié | Partiel | Incomplet | Défectueux | Absent | Non vérifié |
|---|---|---|---|---|---|---|
| Authentification & sessions | ● | | | | | |
| Rôles & permissions | ● | | | | | |
| Entreprises / clients | ● | | | | | |
| Administration & tableaux de bord | ● | | | | | |
| Catalogue & packs | ● | | | | | |
| Tarification & taxe | | ● | | | | |
| Panier & devis | | ● | | | | |
| Commande & idempotence | ● | | | | | |
| **Conformité de la vente (CGV, RGPD)** | | | ● | | | |
| Paiement carte (test) | | ● | | | | |
| **Paiement carte (réel)** | | | | | ● | |
| Portefeuille & grand livre | ● | | | | | |
| Factures & PDF | ● | | | | | |
| Remboursements | ● | | | | | |
| Provisionnement | | ● | | | | |
| Coolify / déploiements | | ● | | | | |
| Domaines & DNS | | ● | | | | |
| WordPress / e-mail | | | | | | ● |
| Support & tickets | ● | | | | | |
| Notifications e-mail | | ● | | | | |
| Journal d'audit | ● | | | | | |
| **Observabilité & alerting** | | | | | ● | |
| Rate limiting | | ● | | | | |
| En-têtes de sécurité / CSP | | | | | ● | |
| Gestion d'erreurs transverse | | | | | ● | |
| Pagination | | | ● | | | |
| Stock produit | | | | ● | | |
| Changement d'offre | | | | | ● | |
| i18n | | | | | ● | |
| Pages d'erreur UI | | | | | ● | |
| Installateur | | | | | ● | |
| Sauvegarde / restauration | | ● | | | | |
| CI | | ● | | | | |
| **Dépendances (CVE)** | | | | | | ● |

---

## 5. Anomalies détaillées

Chaque anomalie suit le même format : **gravité**, **preuve**, **impact**, **correction proposée**, **test de validation**.

### 5.1 Bloquants (P1)

---

#### ANO-P1-01 — L'encaissement par carte réelle est impossible

**Gravité** : P1 — bloquant commercial.
**Statut** : confirmé au HEAD `76b9735` (déjà identifié comme P1-01 dans l'audit du 24/10).

**Preuve (FAIT)**

- `apps/api/src/payments/payment-provider.service.ts:165-177` :
  - `dto.environment !== 'test'` → `BadRequestException('Environnement « live » refusé : mode test uniquement.')`
  - `dto.liveEnabled === true` → refus explicite
  - `dto.secretKey` non préfixée `sk_test_` → refus
- `apps/api/src/payments/card-payments.service.ts` : `livemode: true` rejeté à la confirmation.
- `apps/api/src/payments/payment-provider.service.ts:403-414` : `assertSimulatorUsable()` refuse la production — donc **ni live, ni simulateur** en prod.
- `deploy/docker-compose.yml:52` : `PAYMENT_SIMULATOR_ENABLED: "false"`.

**Impact** : aucun paiement carte ne peut être encaissé. Les seuls flux monétaires réellement opérationnels sont le virement bancaire validé manuellement par un administrateur et le portefeuille. Le modèle « self-service » promis n'existe pas.

**Correction proposée**

1. Créer un compte Stripe **test** réel et enregistrer `sk_test_`, `pk_test_`, `whsec_` via l'écran `manager/moyens-paiement`.
2. Exposer un endpoint webhook HTTPS public et vérifier la signature sur le corps brut.
3. Rejouer les parcours e2e carte contre ce compte test (top-up, commande, échec, remboursement).
4. **Ensuite seulement**, ouvrir un chantier distinct « live » : lever les gardes de `payment-provider.service.ts` derrière un drapeau explicite, avec double confirmation, audit trail et procédure de retour arrière.
5. Vérifier `livemode` de façon cohérente entre création et confirmation.

**Test de validation** : e2e `card-topup.e2e-spec.ts` + scénario manuel documenté (capture d'écran Stripe Dashboard, ID de paiement, montant). Critère : 1 € encaissé en live puis remboursé, avec traces dans `CardPayment` et le grand livre.

---

#### ANO-P1-02 — Conformité de la vente incomplète

**Gravité** : P1 — bloquant juridique.
**Statut** : partiellement corrigé (M4) — la mécanique existe, le contenu manque.

**Preuve (FAIT)**

- `apps/api/src/store/terms-version.ts` : `TERMS_VERSION = 'cgv-2026-10-draft'`.
- `apps/api/prisma/schema.prisma:1793-1794` : `Order.termsAcceptedAt`, `Order.termsVersion`.
- `apps/api/src/store/checkout.service.ts:243` : `if (dto.termsAccepted !== true) throw ...` — refus serveur.
- `apps/web/src/app/checkout/payment/page.tsx:432-481` : case bloquante + lien `/cgv`.
- `apps/web/src/app/cgv/page.tsx:6-10` : le texte est **explicitement provisoire** (« EN COURS DE VALIDATION »).
- Recherche `RGPD|confidentialité|mentions légales|consentement cookie` dans `apps/web/src` : **aucune page publique**.
- Aucune page « politique de confidentialité », aucune page « mentions légales », aucune bannière de consentement cookies.

**Impact** : la vente en ligne est exposée à un risque juridique direct (information précontractuelle, droit de rétractation, RGPD, cookies non essentiels déposés sans consentement). Le blocage est déjà reconnu dans le code lui-même.

**Correction proposée**

1. Rédiger (ou faire valider) : CGV définitives, politique de confidentialité, mentions légales, politique cookies.
2. Publier les quatre pages ; incrémenter `TERMS_VERSION` (ex. `cgv-2026-11`) et archiver la version acceptée.
3. Ajouter le consentement cookies **granulaire** (essentiels / mesure d'audience) et un journal de consentement.
4. Ajouter les mentions de rétractation et les coordonnées du médiateur de la consommation.
5. Ajouter le lien vers les CGV dans le pied de page global.

**Test de validation** : parcours e2e « refus sans CGV » (déjà couvert côté serveur) + **test manuel** : commande réelle avec case cochée, vérification de `termsVersion` en base, vérification que les 4 pages sont accessibles sans JavaScript et que la bannière cookies bloque les scripts non essentiels.

---

#### ANO-P1-03 — L'exploitation n'est pas supervisée

**Gravité** : P1 — bloquant opérationnel.

**Preuve (FAIT)**

- `deploy/docker-compose.yml:56-58` : `ORDER_SWEEP_ENABLED: "false"`, `RENEWAL_SWEEP_ENABLED: "false"`, `RECONCILE_ENABLED: "false"`.
- `apps/api/src/store/order-lifecycle.service.ts:65` : `if (process.env[ORDER_SWEEP_ENABLED_ENV] !== 'true') return;`
- `apps/api/src/store/renewal.service.ts:123` : même logique.
- `apps/api/package.json` : **aucune** dépendance `pino`, `winston`, `sentry`, `@opentelemetry/*`, `prom-client`.
- `apps/api/src/monitoring/monitoring.service.ts` : agrégation **offline** des consommations, aucune alerte, aucun historique.
- Aucun canal d'alerte (mail d'incident, webhook, SMS) identifié.

**Impact** : les commandes non payées ne sont jamais expirées, les abonnements ne sont jamais renouvelés ni suspendus automatiquement. En cas de panne (base lente, webhook en échec, provisioning bloqué), **personne n'est prévenu**. Le service peut être indisponible plusieurs heures sans que l'exploitant le sache.

**Correction proposée**

1. Activer les trois sweeps en production **après** avoir vérifié leur idempotence et leur verrou multi-processus.
2. Introduire un logger structuré (JSON) avec corrélation `requestId`.
3. Ajouter des métriques minimales : latence HTTP, taux d'erreur 5xx, profondeur de file de provisioning, webhooks en échec.
4. Brancher un canal d'alerte (e-mail + webhook) sur : `/api/health` non-200, 5xx > seuil, webhook en échec > N, commande en `PROVISIONING` > 15 min.
5. Documenter un runbook « incident » avec les commandes de diagnostic.

**Test de validation** : test d'intégration forçant un échec de provisioning et vérifiant l'émission d'une alerte ; test de charge léger vérifiant que les sweeps ne se chevauchent pas ; simulation d'arrêt de la base et vérification de l'alerte sous 2 minutes.

---

#### ANO-P1-04 — Provisionnement bloqué sans reprise ni alerte

**Gravité** : P1 — bloquant opérationnel.

**Preuve (FAIT)**

- `apps/api/src/store/provisioning.service.ts:291-292` : passage en `PROVISIONING` puis exécution.
- `:365-372` : retour possible en `PROVISIONING` sans planification de reprise.
- `:386` : `act.orderIsActive ? OrderStatus.ACTIVE : OrderStatus.PROVISIONING`.
- Aucun `setInterval`, aucun job planifié, aucune alerte sur ce chemin (contrairement aux sweeps qui ont un timer).
- Aucun champ « tentative » / « dernière erreur » exploitable par un superviseur n'a été identifié dans le flux.

**Impact** : un client peut payer, recevoir une confirmation, et n'avoir **aucun service**, sans que quiconque soit alerté. C'est le scénario qui génère le plus de remboursements et de dégâts de réputation.

**Correction proposée**

1. Rendre chaque étape de provisioning idempotente et reprenable (clé d'étape + statut).
2. Ajouter un job de reprise : toute commande en `PROVISIONING` depuis plus de N minutes est reprise, avec un nombre maximal de tentatives.
3. Ajouter des états terminaux explicites (`FAILED_PROVISIONING`) plutôt qu'un `PROVISIONING` éternel.
4. Exposer une vue admin « provisionnements bloqués » avec action de reprise manuelle.
5. Alerter à chaque échec définitif.

**Test de validation** : e2e simulant un échec du connecteur au milieu du flux, puis vérifiant (a) l'état terminal, (b) la reprise au tick suivant, (c) l'alerte émise, (d) l'absence de double création de ressource.

---

### 5.2 Majeurs (P2)

---

#### ANO-P2-01 — `POST /store/quote` public et non limité en débit

**Gravité** : P2 (abus / disponibilité).
**Preuve (FAIT)** : `apps/api/src/store/checkout.controller.ts:52-59` — route `@Post('quote')` **sans** `@UseGuards` ni `limiter.consume`. Le commentaire de classe (ligne ~40) affirme pourtant « Rate-limité ». Le limiteur n'est utilisé que sur `checkout`, `orders/:id/simulate-payment` et le statut de commande.
**Impact** : endpoint anonyme qui recalcule des prix (lecture Prisma + règles) sans plafond. Abus possible pour saturer l'API ou cartographier la tarification. Contradiction documentaire dangereuse (un relecteur croit la route protégée).
**Correction** : appliquer `RATE.quote` (ex. 60/min/IP) et corriger le commentaire. **Test** : test unitaire du contrôleur vérifiant le 429 au-delà du seuil.

---

#### ANO-P2-02 — Limiteur de débit contournable et non scalable

**Gravité** : P2.
**Preuve (FAIT)** : `apps/api/src/auth/rate-limiter.ts:18-24` — `Map` en mémoire, `maxBuckets = 10_000`, et `if (this.buckets.size >= this.maxBuckets) this.buckets.clear();`. Le commentaire ligne 13 assume « single API instance ».
**Impact** : (a) en remplissant 10 000 clés distinctes, un attaquant **remet tous les compteurs à zéro**, y compris ceux de `login` ; (b) dès qu'une seconde instance existe (scaling, rolling deploy), chaque instance a ses propres compteurs → le seuil effectif est multiplié par le nombre d'instances ; (c) un redémarrage remet tout à zéro.
**Correction** : remplacer `clear()` par une éviction LRU des buckets les plus anciens ; migrer vers un stockage partagé (Redis) ou un limiteur au niveau du reverse proxy ; ajouter un plafond par route. **Test** : test unitaire montrant que le dépassement de capacité n'efface pas les buckets actifs ; test multi-instances.

---

#### ANO-P2-03 — Le stock produit n'est jamais appliqué

**Gravité** : P2 (promesse commerciale).
**Preuve (FAIT)** : `stockEnabled` et `stockQty` existent dans `products/dto/create-product.dto.ts:101-106` et sont écrits par `products.service.ts:184-185, 346-347`. La recherche dans `apps/api/src` ne trouve **aucune** lecture de `stockQty` dans `store/checkout.service.ts` ni dans un service de commande.
**Impact** : un produit « stock limité à 5 » peut être commandé un nombre illimité de fois. Survente, litiges, remboursements. L'UI laisse croire à une gestion de stock qui n'existe pas.
**Correction** : soit implémenter la décrémentation transactionnelle au moment de la confirmation de paiement (avec verrou et refus si stock épuisé), soit **retirer l'option de l'UI** tant qu'elle n'est pas implémentée. **Test** : e2e de 6 commandes concurrentes sur un stock de 5 → 5 succès, 1 refus, stock final 0.

---

#### ANO-P2-04 — Changement d'offre indisponible en ligne

**Gravité** : P2 (commercial).
**Preuve (FAIT)** : `apps/web/src/app/client/page.tsx:1435` et `apps/web/src/app/checkout/payment/page.tsx:313` affichent « Le changement d'offre n'est pas encore disponible en ligne ». Aucun endpoint `upgradeMySubscription` côté API.
**Impact** : un client qui veut monter en gamme doit passer par le support. Frein direct à l'expansion de revenu (upsell), et charge support.
**Correction** : implémenter un flux de changement d'offre avec calcul au prorata, confirmation, et transition d'état atomique. **Test** : e2e upgrade mi-cycle vérifiant le prorata et l'absence de double facturation.

---

#### ANO-P2-05 — Pagination quasi inexistante

**Gravité** : P2 (performance / robustesse).
**Preuve (FAIT)** : recherche `@Query('page'|'limit'|'take'|'skip'|'cursor'|'offset')` dans les 48 contrôleurs → **un seul** fichier concerné (`admin-deployments.controller.ts`).
**Impact** : les listes (`orders`, `invoices`, `tickets`, `deployments`, `audit`) renvoient tout. Dégradation progressive avec le volume, risque mémoire et temps de réponse, mauvaise expérience client à mesure que le compte grandit.
**Correction** : introduire un DTO de pagination commun (curseur + limite plafonnée), l'appliquer aux listes principales, et adapter le Web. **Test** : test unitaire de la borne maximale ; test de performance sur 10 000 lignes.

---

#### ANO-P2-06 — Aucun filtre d'exception global, aucun en-tête de sécurité

**Gravité** : P2.
**Preuve (FAIT)** : aucune occurrence de `@Catch(`, `useGlobalFilters`, `APP_FILTER` dans `apps/api/src`. Aucune dépendance `helmet` dans `apps/api/package.json`. `main.ts` configure CORS, `trust proxy`, `rawBody`, Swagger — mais pas de `helmet`, pas de CSP, pas de `X-Frame-Options` applicatif.
**Impact** : (a) toute exception non `HttpException` remonte avec un format par défaut, potentiellement bavard ; (b) pas de protection cliquablejacking / sniffing / referrer ; (c) pas de politique de divulgation cohérente.
**Correction** : filtre global normalisant le corps d'erreur (code, message générique, `requestId`) sans fuite de stack ; `helmet` avec CSP adaptée à Next ; `Referrer-Policy`, `X-Content-Type-Options`, `Permissions-Policy`. **Test** : test e2e provoquant une erreur 500 et vérifiant l'absence de stack dans la réponse ; scan d'en-têtes.

---

#### ANO-P2-07 — Aucune page d'erreur, 404 ou chargement

**Gravité** : P2 (UX / perception de qualité).
**Preuve (FAIT)** : `apps/web/src/app/error.tsx`, `global-error.tsx`, `not-found.tsx`, `loading.tsx` → **tous absents**.
**Impact** : une erreur de rendu ou une route inconnue affiche l'écran par défaut de Next (peu soigné, en anglais), ce qui est immédiatement visible pour un client payant.
**Correction** : ajouter `error.tsx` (avec bouton « réessayer » et identifiant d'incident), `global-error.tsx`, `not-found.tsx`, et des `loading.tsx` sur les segments lourds. **Test** : navigation vers une URL inexistante ; simulation d'erreur de composant.

---

#### ANO-P2-08 — ESLint absent malgré un script déclaré

**Gravité** : P2 (qualité / dérive).
**Preuve (FAIT)** : `apps/api/package.json` déclare `"lint"`, mais aucun `.eslintrc*` ni `eslint.config.*` n'existe à la racine ni dans `apps/api` / `apps/web`. Aucune dépendance ESLint vérifiée dans le checkout.
**Impact** : pas de garde automatique contre les variables inutilisées, les `any` implicites, les promesses non attendues, les imports morts. La qualité repose uniquement sur la revue humaine — non tenable à l'échelle.
**Correction** : installer/configurer ESLint + TypeScript ESLint (phase dédiée, car cela implique une installation de dépendances), ajouter au CI, corriger les erreurs par lots. **Test** : `pnpm lint` doit échouer sur un fichier volontairement fautif.

---

#### ANO-P2-09 — Aucune internationalisation

**Gravité** : P2 (marché).
**Preuve (FAIT)** : 0 fichier de traduction ; 0 occurrence d'un mécanisme i18n ; chaînes françaises codées en dur dans les pages.
**Impact** : le produit est vendable uniquement en français. Toute ambition multi-pays (Maghreb, Afrique de l'Ouest, Europe) exige une refonte transverse coûteuse si elle est faite tard.
**Correction** : introduire un catalogue de messages (next-intl ou équivalent), extraire les chaînes, ajouter `fr` + `en` au minimum. **Test** : bascule de langue et vérification qu'aucune chaîne codée en dur ne subsiste dans le parcours critique.

---

#### ANO-P2-10 — Pas d'installateur : le bootstrap reste manuel

**Gravité** : P2 (déploiement client).
**Preuve (FAIT)** : `apps/web/src/app/install` inexistant ; `apps/api/prisma/` contient `seed.ts`, `seed-catalog.ts`, `seed-knowledge.ts`, `seed-store.ts` mais aucun parcours applicatif de première installation.
**Impact** : chaque nouveau client (ou chaque nouvelle instance) exige des commandes manuelles et un opérateur compétent. Ce n'est pas compatible avec une commercialisation « produit ».
**Correction** : soit un `bootstrap` documenté et scripté de bout en bout (recommandé à court terme), soit un véritable parcours `/install` protégé par un jeton à usage unique. **Test** : installation sur une base vierge, de zéro jusqu'à la première commande.

---

#### ANO-P2-11 — Restauration applicative et clé de chiffrement non validées

**Gravité** : P2 (continuité).
**Preuve (FAIT)** : la restauration PostgreSQL a été testée (commit `8dcbc9e`). En revanche, aucun test ne vérifie que les données chiffrées (jetons de serveurs, secrets de paiement) restent **déchiffrables** après restauration — elles dépendent de `ENCRYPTION_KEY`, qui n'est pas dans le dump.
**Impact** : une restauration « réussie » peut produire une base dont les secrets sont illisibles. Symptôme observé dans les tests : `jeton API du serveur srv1 indéchiffrable (ENCRYPTION_KEY ?)`. En production, cela signifie des déploiements impossibles après incident.
**Correction** : documenter la conservation hors site de `ENCRYPTION_KEY`, ajouter un test de restauration incluant un déchiffrement réel, et une procédure de rotation avec re-chiffrement. **Test** : restauration sur environnement neuf + déchiffrement d'un secret connu + déploiement réussi.

---

#### ANO-P2-12 — Vulnérabilités des dépendances non évaluées

**Gravité** : P2 (sécurité).
**Preuve (FAIT)** : `pnpm audit` n'a pas pu être exécuté (réseau non autorisé). Aucun fichier de configuration Dependabot/Renovate vérifié.
**Impact** : impossible d'affirmer aujourd'hui que la chaîne de dépendances est exempte de CVE connues.
**Correction** : exécuter `pnpm audit --prod` dans un environnement autorisé, ajouter Dependabot + `pnpm audit` bloquant au CI. **Test** : rapport d'audit daté, sans vulnérabilité `high`/`critical` non traitée.

---

### 5.3 Mineurs (P3)

| ID | Anomalie | Preuve | Correction | Test |
|---|---|---|---|---|
| ANO-P3-01 | Protection des routes Web uniquement côté client (`useEffect` + `router.replace`), pas de `middleware.ts` ni de layout garde | `apps/web/src/lib/session.ts:50`, `client/*/page.tsx` ; `middleware.ts` absent | Ajouter un middleware Next ou des layouts serveur pour rediriger avant rendu | Navigation directe vers `/client` sans session → redirection sans flash |
| ANO-P3-02 | Web sans scripts `typecheck` / `lint` / `test` | `apps/web/package.json` | Ajouter les scripts et les brancher au CI | `pnpm -C apps/web typecheck` |
| ANO-P3-03 | Aucun route handler Next : proxy uniquement par `rewrites` + `API_UPSTREAM` | `next.config.mjs` | Documenter la variable et vérifier le comportement en prod | Test de fumée derrière le reverse proxy |
| ANO-P3-04 | Monitoring = agrégation offline, pas de métriques ni d'historique | `monitoring.service.ts` | Exposer `/metrics` et historiser | Scrape Prometheus |
| ANO-P3-05 | Documentation contradictoire (statuts d'avant M1–M10) | `docs/*.md` | Ajouter un index avec date et statut unique | Revue documentaire |
| ANO-P3-06 | `Swagger` désactivé en prod (correct) mais aucune doc d'API publiée pour les intégrateurs | `main.ts` | Publier un OpenAPI figé hors ligne | Génération + publication |
| ANO-P3-07 | Aucune limite de taille de corps explicite | `main.ts` | Plafonner (`bodyParser` limit) | Envoi d'un corps volumineux → 413 |

---

## 6. Risques de sécurité et de fiabilité

### 6.1 Risques de sécurité

| Risque | Niveau | État | Détail |
|---|---|---|---|
| Fuite inter-clients (BOLA/IDOR) | **Faible** | Vérifié | Scoping `userId` confirmé sur deployments, wallet, subscriptions, tickets, card-payments ; `getOwn`/`listOwn` filtrés ; `order.customer.userId !== user.sub` contrôlé |
| Élévation de privilèges | **Faible** | Vérifié | `roles.guard.ts` + rang de rôle ; impersonation en lecture seule |
| Secret en dur | **Faible** | Vérifié | Aucun secret réel dans les fichiers suivis |
| Contournement du rate limit | **Moyen** | Confirmé | `buckets.clear()` + limiteur mémoire (ANO-P2-02) |
| Abus d'endpoint public | **Moyen** | Confirmé | `/store/quote` non throttlé (ANO-P2-01) |
| Fuite d'information par erreur | **Moyen** | Confirmé | Pas de filtre global (ANO-P2-06) |
| XSS via contenu produit | **Faible** | Vérifié | `lib/sanitize.ts` |
| Rejeu de webhook | **Faible** | Vérifié | HMAC temps constant + tolérance 300 s |
| CSRF | **Faible** | Vérifié | Cookie `SameSite=Lax` + access token en mémoire (pas de cookie auth pour l'API) |
| Simulateur activé par erreur en prod | **Très faible** | Vérifié | Double gate, refus si `NODE_ENV=production` |
| CVE dépendances | **Inconnu** | Non vérifié | ANO-P2-12 |
| Déni de service applicatif | **Moyen** | Partiel | Pas de garde globale, pas de plafond de corps, pagination absente |

### 6.2 Les 10 contrôleurs sans garde (revue)

`auth/checkout.controller.ts`, `auth/public-config.controller.ts`, `branding/brand-public.controller.ts`, `branding/branding-assets.controller.ts`, `health/health.controller.ts`, `payments/controllers/payment-webhook.controller.ts`, `payments/controllers/simulated-payment.controller.ts`, `products/public-products.controller.ts`, `store/payment-methods.controller.ts`, `store/store-subdomain.controller.ts`.

Tous sont **légitimement publics** : configuration d'auth publique, assets de marque, santé, webhook signé, simulateur verrouillé, catalogue public, moyens de paiement disponibles, vérification de sous-domaine (throttlée 20/min). **Aucun n'expose de donnée d'un client.** Le risque est prospectif : l'absence de `APP_GUARD` signifie qu'un futur contrôleur oublié sera public.

### 6.3 Risques de fiabilité

| Risque | Impact | Mitigation actuelle | Manque |
|---|---|---|---|
| Panne silencieuse | Indisponibilité prolongée | `/api/health` | Alerting (ANO-P1-03) |
| Provisionnement bloqué | Client payé sans service | Tracé des étapes | Reprise auto (ANO-P1-04) |
| Sweeps désactivés | Abonnements figés | Aucun | Activation + supervision |
| Double traitement paiement | Perte financière | Idempotence, CAS, verrous | Vérifié — solide |
| Survente | Litige | Aucun | Stock (ANO-P2-03) |
| Restauration incomplète | Perte de service après incident | Dump testé | Test déchiffrement (ANO-P2-11) |
| Croissance des listes | Lenteur, OOM | Aucun | Pagination (ANO-P2-05) |

---

## 7. Blocages avant commercialisation

Classés par nature, avec le critère objectif de levée.

| # | Blocage | Critère de levée | Phase |
|---|---|---|---|
| 1 | Encaissement carte réel impossible | 1 paiement live encaissé puis remboursé, preuve en base | 2 |
| 2 | CGV provisoires | Texte définitif publié, `TERMS_VERSION` incrémenté | 1 |
| 3 | Pas de politique de confidentialité | Page publiée et liée | 1 |
| 4 | Pas de mentions légales | Page publiée (identité, RCS, TVA, hébergeur) | 1 |
| 5 | Pas de consentement cookies | Bannière granulaire + journal | 1 |
| 6 | Sweeps désactivés | 3 drapeaux `true` + preuve d'exécution sur 24 h | 3 |
| 7 | Aucun alerting | Alerte reçue sur panne simulée | 3 |
| 8 | Provisionnement sans reprise | Reprise automatique prouvée par test | 4 |
| 9 | Restauration applicative non validée | Restauration + déchiffrement + déploiement | 7 |
| 10 | CVE inconnues | Rapport `pnpm audit` sans `high`/`critical` | 7 |
| 11 | Pas de VPS de production dédié + DNS + HTTPS | Environnement isolé accessible en HTTPS | 2 |
| 12 | E2E non rejoués au HEAD courant | 55 suites e2e vertes sur base dédiée | 6/7 |

> Les points 11 et 12 dépendent d'un accès externe (VM, DNS, Stripe) qui n'était **pas autorisé** pendant cette phase.

---

## 8. Plan de correction par phases

Chaque phase suppose : vérification Git avant intervention, périmètre annoncé, tests réels, bilan des fichiers modifiés, et **arrêt** avant toute action hors périmètre. Aucune phase n'autorise implicitement une migration, une installation de dépendances ou une action distante.

### Phase 1 — Conformité de la vente (PRIORITÉ 1)

**Périmètre** : textes juridiques (CGV, confidentialité, mentions légales, cookies) ; pages Web correspondantes ; consentement cookies granulaire ; incrément de `TERMS_VERSION` ; liens de pied de page.

**Dépendances** : aucune technique. Dépend d'une **décision produit/juridique** (fourniture des textes).

**Risques** : faible techniquement ; le risque est de publier un texte juridiquement incomplet. Mitigation : validation par un juriste avant publication.

**Critères de réussite** : 4 pages accessibles ; `TERMS_VERSION` ≠ `draft` ; une commande enregistre la version acceptée ; bannière cookies fonctionnelle ; aucun script non essentiel avant consentement.

**Pourquoi en premier** : c'est le blocage le moins coûteux à lever, il conditionne toute vente, et il ne dépend d'aucun accès externe.

---

### Phase 2 — Encaissement réel

**Périmètre** : compte Stripe test, webhook public HTTPS, rejeu des e2e carte, puis ouverture du mode live derrière un drapeau explicite et audité.

**Dépendances** : Phase 1 terminée (on ne vend pas sans CGV) ; VPS + domaine + HTTPS ; accès Stripe.

**Risques** : **élevé** (argent réel). Mitigation : mode test d'abord, plafonds de montant, double validation, procédure de remboursement, surveillance renforcée pendant 2 semaines.

**Critères de réussite** : 1 € encaissé et remboursé en live ; `CardPayment` et grand livre cohérents ; webhook reçu et vérifié ; aucun `livemode` incohérent ; runbook d'incident paiement.

---

### Phase 3 — Exploitation et supervision

**Périmètre** : activation des 3 sweeps, logs structurés, métriques, canal d'alerte, runbooks.

**Dépendances** : Phase 2 (le trafic réel rend la supervision indispensable).

**Risques** : moyen — un sweep mal réglé peut suspendre des clients à tort. Mitigation : mode « dry-run » d'abord, seuils larges, journalisation de chaque décision.

**Critères de réussite** : 24 h de sweeps sans incident ; alerte reçue en < 2 min sur panne simulée ; tableau de bord accessible.

---

### Phase 4 — Robustesse du provisionnement

**Périmètre** : idempotence par étape, états terminaux, job de reprise, vue admin, alertes.

**Dépendances** : Phase 3 (l'alerte doit exister pour être branchée).

**Risques** : moyen — risque de double provisioning si l'idempotence est mal implémentée. Mitigation : clé d'étape unique en base + test de concurrence.

**Critères de réussite** : échec injecté → reprise automatique → état terminal correct → aucune ressource dupliquée.

---

### Phase 5 — Dette fonctionnelle

**Périmètre** : stock (ou retrait de l'option), changement d'offre en ligne, pagination générale.

**Dépendances** : Phase 2 (le stock et l'upgrade n'ont de sens qu'avec un paiement réel).

**Risques** : moyen — le stock touche au cœur transactionnel ; l'upgrade touche à la facturation.

**Critères de réussite** : test de concurrence stock (5/5 + 1 refus) ; upgrade avec prorata correct ; toutes les listes paginées avec plafond.

---

### Phase 6 — Durcissement transverse

**Périmètre** : `helmet` + CSP, filtre d'exceptions global, ESLint + CI, pages `error`/`not-found`/`loading`, plafond de corps, correction du rate limiter, throttle de `/store/quote`.

**Dépendances** : aucune ; peut démarrer en parallèle de la Phase 5.

**Risques** : faible à moyen — une CSP mal réglée casse le front. Mitigation : déploiement en `report-only` d'abord.

**Critères de réussite** : score d'en-têtes correct, aucune stack dans les réponses d'erreur, `pnpm lint` vert, 429 effectif sur les routes sensibles.

---

### Phase 7 — Validation finale et go/no-go

**Périmètre** : exécution complète des 55 suites e2e sur base dédiée, test de charge léger, test de restauration complet (dont déchiffrement), `pnpm audit`, revue de sécurité finale, dossier de mise en production.

**Dépendances** : Phases 1 à 6.

**Risques** : faible (phase de mesure), mais c'est elle qui décide du GO.

**Critères de réussite** : tous les tests verts, aucun `high`/`critical` CVE, restauration prouvée, checklist production entièrement cochée avec preuves datées.

---

### 8.1 Tableau de dépendances

```
Phase 1 (conformité) ──► Phase 2 (paiement réel) ──► Phase 3 (exploitation) ──► Phase 4 (provisioning)
                                   │
                                   └──► Phase 5 (dette fonctionnelle)
Phase 6 (durcissement) ──► (parallélisable)
Toutes ──► Phase 7 (validation finale)
```

### 8.2 Pourquoi la Phase 1 en premier

Elle ne dépend d'aucun accès externe, d'aucune migration, d'aucune installation, et elle est **bloquante pour toute vente**. Elle peut être livrée en quelques jours une fois les textes fournis. Commencer par la technique (Stripe) sans conformité reviendrait à construire une caisse enregistreuse dans un magasin qui n'a pas le droit d'ouvrir.

---

## 9. Tests réellement exécutés

### 9.1 Exécutés (résultats réels)

| # | Test | Commande | Résultat | Durée |
|---|---|---|---|---|
| 1 | Typecheck API | `apps/api/node_modules/.bin/tsc.cmd --noEmit --incremental false -p tsconfig.json` | **exit 0** | — |
| 2 | Typecheck Web | idem dans `apps/web` | **exit 0** | — |
| 3 | Tests unitaires API | `apps/api/node_modules/.bin/jest.cmd --ci --silent` | **74/74 suites, 1 440/1 440 tests, exit 0** | ~119 s |
| 4 | Santé API | `GET http://localhost:3001/api/health` | **HTTP 200**, `status=ok`, `database=ok` | < 1 s |
| 5 | Disponibilité Web | `GET http://localhost:3000/` | **HTTP 200** | < 1 s |
| 6 | État Git (index, stash, worktrees) | `git status`, `git stash list`, `git worktree list` | conforme, aucune modification | — |
| 7 | Intégrité base (lecture seule) | `_prisma_migrations.finished_at` max | `2026-10-26 01:18:53`, inchangé | — |
| 8 | Balayage de secrets (fichiers suivis) | motifs `sk_live_`, `sk_test_`, `whsec_`, PEM, URL avec mot de passe | 24 occurrences, **toutes placeholders/tests/doc** | — |
| 9 | Inventaire statique | comptages contrôleurs/services/specs/DTO/modules/pages/modèles/migrations | cf. §2.2 | — |

### 9.2 Non exécutés (et pourquoi)

| Test | Raison |
|---|---|
| **55 suites e2e** | Écrivent en base — interdit en phase 0 |
| **`next build` de production** | Non exécuté (aurait écrit `.next/`) |
| **`pnpm audit`** | Réseau non autorisé |
| **`docker compose` de production** | Aucune action distante/Docker autorisée |
| **Restauration complète** | Écriture en base interdite |
| **Tests de charge** | Non autorisés en phase 0 |
| **Parcours Stripe (même test)** | Aucun compte Stripe disponible |
| **Versionnage CI (GitHub Actions)** | Pas d'accès réseau |

### 9.3 Portée des tests unitaires

Les 1 440 tests sont **mockés** : ils valident la logique métier, les gardes, les transitions d'état et les cas limites, mais **pas** l'intégration réelle (Prisma, HTTP, Stripe, Coolify). Ils ne remplacent pas les e2e.

---

## 10. Points non vérifiables localement

| # | Point | Raison | Comment le vérifier |
|---|---|---|---|
| 1 | Comportement réel de Stripe (test et live) | Aucun compte, réseau non autorisé | Compte test + e2e |
| 2 | E2E complets | Écriture en base interdite en phase 0 | Base dédiée + exécution encadrée |
| 3 | Build de production Next | Non exécuté | `next build` en CI |
| 4 | CI GitHub verte au HEAD `76b9735` | Pas d'accès réseau | Consultations Actions |
| 5 | CVE des dépendances | `pnpm audit` impossible | Environnement autorisé |
| 6 | Intégration Coolify réelle | Aucun Coolify accessible | Environnement de recette |
| 7 | DNS / sous-domaines / HTTPS réels | Aucun accès DNS/VM | Environnement de préprod |
| 8 | Envoi d'e-mails (SMTP) | Aucun serveur | Compte SMTP de test |
| 9 | Restauration + déchiffrement `ENCRYPTION_KEY` | Écriture en base interdite | Environnement isolé |
| 10 | Comportement multi-instances (rate limit, sweeps) | Une seule instance locale | Déploiement à 2 réplicas |
| 11 | Charge et performance | Non autorisé | Test de charge dédié |
| 12 | Conformité juridique des textes | Compétence juridique externe | Revue par un juriste |
| 13 | Accessibilité (RGAA/WCAG) | Non auditée | Audit dédié |
| 14 | WordPress / e-mail hosting (parcours complet) | Dépend de services externes | Recette |
| 15 | Données de production | Interdites | Jamais en local |

---

## Annexes

### A. Fichiers et zones inspectés (principaux)

- `apps/api/src/main.ts`, `app.module.ts`
- `apps/api/src/auth/*` (guards, cookies, rate-limiter, mfa, oauth, security)
- `apps/api/src/store/*` (checkout, provisioning, lifecycle, renewal, reconcile, terms-version)
- `apps/api/src/payments/*` (provider, card-payments, card-refunds, webhook, stripe-signature, controllers)
- `apps/api/src/products/*`, `packs/*`, `categories/*`
- `apps/api/src/deployments/*`, `cloudflare/*`, `servers/*`, `hosting/*`
- `apps/api/src/wallet/*`, `subscriptions/*`, `tickets/*`, `support/*`, `audit/*`, `monitoring/*`
- `apps/api/prisma/schema.prisma`, `prisma/migrations/*`
- `apps/web/src/app/*` (44 pages), `apps/web/src/lib/api.ts`, `session.ts`, `next.config.mjs`
- `deploy/docker-compose.yml`, `deploy/scripts/*`, `.github/workflows/ci.yml`
- `docs/*` (index documentaire)

### B. Commandes utilisées (toutes en lecture seule)

```
git rev-parse / status --porcelain / stash list / worktree list / log / diff --stat
tsc --noEmit --incremental false
jest --ci --silent
Get-ChildItem / Select-String / Get-Content  (inspection)
Invoke-WebRequest  (health, page d'accueil)
```

Aucune commande d'écriture, aucune migration, aucune installation, aucun commit, aucun accès distant.

### C. Correspondance avec l'audit du 24/10

| Audit 24/10 | Statut au 28/10 |
|---|---|
| ANO-P1-01 Stripe live | **Toujours ouvert** (ANO-P1-01) |
| ANO-P1-02 CGV | **Mécanique livrée** (M4), **texte toujours manquant** (ANO-P1-02) |
| ANO-P2-06 sweeps OFF | **Toujours ouvert** (ANO-P1-03, reclassé P1) |
| M1–M10 | **Confirmés dans le code** |
| Aucune anomalie P0 | **Confirmé** |

### D. Modifications apportées par cet audit

**Une seule** : création de ce document (`docs/AUDIT-COMMERCIALISATION-CODE-DIALI.md`). Aucun autre fichier créé, modifié ou supprimé. Les deux fichiers non suivis préexistants (`docs/AUDIT-FONCTIONNEL-PRODUCTION-READY-20261024.md`, `start-local.ps1`) sont intacts.

---

## Conclusion

Le produit a un **socle d'ingénierie crédible**. Ce qui manque n'est pas de la technique invisible : c'est la **capacité à encaisser légalement de l'argent et à opérer le service sans surveillance humaine permanente**. Les deux premiers chantiers (conformité, paiement réel) sont identifiés, bornés et réalisables. Les deux suivants (exploitation, provisioning) sont des chantiers d'ingénierie classiques. Le reste est de la dette fonctionnelle et du durcissement.

**Recommandation : engager la Phase 1 (conformité de la vente) en premier.**

---

*Fin du rapport de phase 0. Aucune correction applicative n'a été commencée. En attente de l'autorisation explicite « GO PHASE 1 ».*
