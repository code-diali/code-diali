# RAPPORT — RÉTABLISSEMENT DES MOYENS DE PAIEMENT ET PARCOURS CLIENT RÉEL

**Date :** 19 novembre 2026
**Environnement :** VPS de test `203.0.113.22` / `https://test.example.invalid`
**Base :** `cdiali_test`
**Branche PC :** `feat/v1-phase1-paiements` — HEAD `bd9ec0d3ba33d0600ded1a8a0019e6f1b1d2727a`
**Périmètre :** correction des moyens de paiement et validation du tunnel client — **aucun paiement réel, aucune production, aucun LAN, aucun push GitHub, aucun déploiement de production**.

## 1. Verdict

Le blocage est **corrigé et le parcours client réel est validé jusqu'à l'état attendu `PENDING_PAYMENT`** :

- avant : `GET /api/store/payment-methods` → `[]` ;
- après : **2 moyens publics actifs** (virement TEST + transfert TEST), carte TEST présente mais inactive ;
- commande Guest réelle : **HTTP 201**, `nextStep=payment-pending`, statut SQL `PENDING_PAYMENT` ;
- aucun débit, aucune confirmation, aucun droit ouvert, aucun tracking de provisioning, aucune application Coolify créée ;
- fixture de commande/client supprimée après preuve ; compteurs de base revenus exactement à leur baseline.

## 2. Cause racine

La table `PaymentMethod` est créée par la migration `20260908120000_init_billing_store`, mais aucune migration n'insère de moyen (règle explicite : ne jamais activer automatiquement un moyen à l'installation).

Sur le VPS de test :

- les migrations étaient appliquées (**68 migrations, 59 tables**) ;
- `PaymentSettings` existait (**1 ligne**) ;
- `PaymentMethod` était vide (**0 ligne**) ;
- le job d'initialisation exécuté était `seed-admin`, qui ne crée que l'admin ;
- le seed boutique (`seed-store.ts`) contenait bien des moyens, mais il initialise aussi la vitrine et n'était pas le job exécuté sur cette base ;
- l'API d'administration ne sait que **PATCHer** un moyen existant ; elle ne sait pas créer le premier moyen d'une table vide.

Le comportement public était donc correct : aucun moyen actif en base → aucune méthode disponible → liste publique vide et tunnel bloqué.

## 3. Correctif durable

### 3.1 Définitions partagées

Nouveau fichier `apps/api/prisma/payment-methods.seed.ts` :

- `STORE_PAYMENT_METHODS` : définitions historiques de la vitrine, désormais partagées ;
- `TEST_PAYMENT_METHODS` : moyens synthétiques de recette, coordonnées explicitement fictives ;
- `seedMissingPaymentMethods()` : `createMany({ skipDuplicates: true })` sur la contrainte unique `name`.

Propriété essentielle : **un moyen existant n'est jamais UPDATE** — aucune réactivation, réécriture de configuration ou modification d'`updatedAt`.

### 3.2 Seed payment-only explicite

Nouveau fichier `apps/api/prisma/seed-payments.ts` :

- exige `PAYMENT_SEED_ALLOW_TEST_METHODS=true` (opt-in strict) ;
- exige `PAYMENT_SEED_EXPECTED_DATABASE` et un nom de base manifestement
  réservé à un environnement non productif (`test`, `recette`, `staging`,
  `e2e` ou `dev`) ;
- vérifie `current_database()` contre le nom exactement attendu ;
- refuse toute autre base ;
- crée seulement les moyens TEST absents ;
- n'initialise ni produit, ni vitrine, ni taxe, ni provisionnement ;
- n'appelle aucun prestataire de paiement.

Commande API locale :

```text
PAYMENT_SEED_ALLOW_TEST_METHODS=true \
PAYMENT_SEED_EXPECTED_DATABASE=<base-test> \
pnpm --filter @codediali/api db:seed:payments
```

### 3.3 Job ops sans activation automatique

Ajouts :

- service Compose `seed-payments` **uniquement dans `docker-compose.ops.yml`**
  (absent du Compose runtime/Coolify) ;
- job `deploy/scripts/ops.sh seed-payments` avec double confirmation explicite ;
- connexion par `DATABASE_URL_OPS`, jamais par l'URL runtime reconstruite ;
- réseau ops et contrôle live DB identiques aux autres jobs protégés ;
- aucune commande au démarrage de l'API ou du Web.

Commande :

```text
./scripts/ops.sh seed-payments \
  -e PAYMENT_SEED_ALLOW_TEST_METHODS=true \
  -e PAYMENT_SEED_EXPECTED_DATABASE=<base-test>
```

Le job utilise le fichier compilé `dist/prisma/seed-payments.js` dans l'image API.

### 3.4 Non-régression du seed historique

`apps/api/prisma/seed-store.ts` consomme désormais `STORE_PAYMENT_METHODS` : une seule source de vérité. Lors du premier correctif, le comportement historique a été conservé ; la consolidation ultérieure a durci ce chemin pour qu’il ne puisse plus modifier un moyen déjà configuré (voir le rapport de consolidation).

## 4. Validation locale

| Contrôle | Résultat |
|---|---|
| `tsc --noEmit` API | **PASS** |
| `nest build` API | **PASS** ; `dist/prisma/seed-payments.js` présent |
| `prisma validate` | **PASS** |
| Compose `--profile ops config --services` | **PASS** ; `seed-payments` présent |
| test unitaire seed payment-only | **2/2 PASS** : idempotence + non-altération d'un moyen existant |
| suites ciblées paiement/checkout | **68/68 PASS** (4 suites) |

Suites ciblées : `payment-methods.seed.spec.ts`, `payment-settings.service.spec.ts`, `checkout-pricing.spec.ts`, `checkout.service.spec.ts`.

## 5. Sauvegardes avant écriture

Dump PostgreSQL complet avant seed :

```text
/opt/code-diali/backups/payment-recovery/20261119T030643Z/cdiali_test-before.sql
```

- taille : **285 528 octets** ;
- SHA-256 : `ad96dc400bc000961da2c92ae0a5ebe398de2d110bf7a757aee87bb5d53ed07a` ;
- état associé : `PaymentMethod=0`, migrations=68, tables=59.

Les fichiers distants remplacés ont également été copiés dans le même répertoire de sauvegarde.

Archive staging limited aux 9 fichiers du correctif :

- SHA-256 : `8e9e27f26008642baf36ac758502a224e3115ab7e791b219b931704daedcf6ed` ;
- liste des membres vérifiée avant extraction ;
- aucune modification locale préexistante non liée n'a été transférée.

## 6. Exécution sur le VPS de test

### 6.1 Stack préservée

Avant et après seed :

- API : `running` + `healthy` ;
- PostgreSQL : `running` + `healthy` ;
- image API live et heure de démarrage **inchangées** ;
- aucun conteneur live recréé, aucun volume supprimé.

Le seed a utilisé une image éphémère dédiée `code-diali-test-vps-seed-payments`, sans remplacer l'API live.

### 6.2 Résultat du seed

```text
Payment methods ensured in database=cdiali_test (count=3, active=2).
- Virement bancaire (TEST) | BANK_TRANSFER | active=true
- Transfert direct (TEST) | MANUAL_TRANSFER | active=true
- Carte bancaire (TEST — désactivée) | CARD | active=false
```

### 6.3 Idempotence réelle

Deuxième exécution sans rebuild : exit réussi, toujours **3 lignes**, IDs identiques, `updatedAt` strictement identique pour les trois lignes, aucun processus résiduel.

## 7. API publique après correction

`GET https://test.example.invalid/api/store/payment-methods` :

- virement bancaire TEST — actif, coordonnées fictives ;
- transfert direct TEST — actif, instruction de ne jamais transférer réellement ;
- carte TEST — non exposée (présente en base mais inactive).

`GET /api/store/payment-capabilities` reste cohérent : carte désactivée et indisponible, aucun prestataire carte appelé.

## 8. Parcours client réel — preuve HTTP

### 8.1 Devis

Produit réel `medium-app-host` avec le virement TEST :

- produit : 2,00 US ;
- installation : 50,00 US ;
- taxe : 0 ;
- frais du moyen : 0 ;
- total : **52,00 USD** ;
- `quoteKey` SHA-256 de 64 caractères.

### 8.2 Commande

Requête réelle sur HTTPS, Guest synthétique `example.com`, CGV acceptées, acceptation explicite du devis et clé d'idempotence unique.

Résultat HTTP **201** :

```json
{
  "orderId": "cmwmzl8hj0003pe01p4jcvoyw",
  "invoiceNumber": "2026-0003",
  "email": "client-paiement-20261119-032436@example.com",
  "nextStep": "payment-pending"
}
```

### 8.3 Invariants après commande

| Contrôle | Résultat |
|---|---|
| statut SQL | `PENDING_PAYMENT` |
| moyen figé | `Virement bancaire (TEST)` |
| montant figé | 5 200 cents / USD |
| solde du client | 0 |
| transactions wallet | **5 → 5** |
| abonnements | **2 → 2** |
| déploiements | **5 → 5** |
| tracking provisioning | **0 → 0** |
| paiements carte | **0 → 0** |
| endpoint public de statut | `{ found:true, status:PENDING_PAYMENT }` |

Rejeu de la même clé d'idempotence : **HTTP 201, même `orderId`, même facture**, aucun doublon.

## 9. Preuve navigateur réelle

Chrome headless (profil temporaire isolé), page réelle `https://test.example.invalid/checkout/payment` :

- 2 moyens affichés ;
- virement TEST sélectionné par son ID ;
- aucune alerte « Paiement indisponible » ;
- devis 52,00 US affiché et calcul serveur terminé ;
- bouton de confirmation bloqué avant acceptation CGV ;
- après acceptation CGV, bouton **actionnable** ;
- aucun clic sur « Confirmer la commande » dans le contrôle navigateur (une seule commande a été créée par le test HTTP).

Capture conservée :

`docs/preuve-reset-paiements-test-20261119/checkout-paiement-virement-test.png`

SHA-256 : `692575925fc86519edac06ed7d7e66343cee17fcda892849ca8607df74a23b75`.

## 10. Preuve Coolify

Lecture directe de l'API Coolify de test avec le token chiffré de CODE DIALI déchiffré **en mémoire** (jamais affiché) :

- `panelOk=true` ;
- 5 applications existantes ;
- dates de création : 11 et 16 novembre 2026 ;
- commande de test : 19 novembre 2026 à 03:24 UTC ;
- **aucune application créée par le parcours paiement**.

Le tracking de provisioning de la commande est resté à 0.

## 11. Nettoyage de la fixture

Après conservation des preuves, suppression transactionnelle avec gardes exactes :

- audit `payment.checkout` de la commande ;
- facture de test ;
- commande de test ;
- client de test ;
- utilisateur de test.

Résidus après purge : commandes/clients/utilisateurs/audits liés = **0**.

Compteurs restaurés : commandes 2, factures 2, abonnements 2, wallet 5, déploiements 5, tracking 0, paiements carte 0.

Les **3 moyens TEST sont conservés** : ils constituent la correction fonctionnelle demandée.

## 12. Limites et réserves honnêtes

1. Les CGV restent marquées `draft` ; le parcours les accepte techniquement, mais la validation juridique reste requise.
2. `MailSetting.enabled=true` sur le VPS. Aucun audit d'erreur email n'a été produit pour la commande de test, mais le checkout a pu submitter le message au domaine réservé `example.com`. Une soumission SMTP déjà acceptée ne peut pas être annulée après coup ; aucune adresse client commerciale n'a été ciblée.
3. Aucun paiement n'a été confirmé : le parcours s'arrête volontairement à `PENDING_PAYMENT`. La confirmation/provisioning n'est pas couverte par ce correctif.
4. L'API live n'a pas été reconstruite : elle n'a pas besoin de changement de code pour lire les moyens restaurés. Le job et les sources corrigées sont présents sur le VPS pour les prochains rebuilds contrôlés.
5. Les moyens de test portent des coordonnées fictives et ne doivent jamais être utilisés comme instructions bancaires de production.
6. Aucun commit, push, merge, stash, reset, clean ou changement de worktree n'a été effectué.

## 13. Reprise du correctif — durcissement fail-closed

Une reprise du travail le 19/11 a auditsé le job précédent et a corrigé une
défense manquante : la seule égalité entre `PAYMENT_SEED_EXPECTED_DATABASE` et
`current_database()` ne protégeait pas une base de production si l'opérateur
fournissait son nom exact. Le job était en outre déclaré dans le Compose
runtime et utilisait l'URL runtime.

La version durcie ajoute désormais :

- `PAYMENT_SEED_ALLOW_TEST_METHODS=true` obligatoire (comparaison stricte) ;
- refus de tout nom de base sans marqueur explicite d'environnement test ;
- double concordance avec `EXPECTED_DB_NAME` et `current_database()` ;
- service `seed-payments` déplacé dans le Compose ops protégé uniquement ;
- connexion via `DATABASE_URL_OPS` ;
- gardes factorisées dans `payment-seed.guard.ts` et couvertes par des tests
  unitaires (opt-in absent/faux, nom productif, identité SQL différente).

**Portée de la reprise :** validation locale uniquement ; la version durcie
n'a pas été redéployée ni réexécutée sur le VPS pendant cette reprise. Les
preuves live des sections 6 à 11 restent celles de la première version, avant
durcissement. Aucun paiement, aucune commande, aucune production, aucun commit
ni push n'ont été effectués pendant la reprise.

## 14. Git local préservé

État final :

- branche : `feat/v1-phase1-paiements` ;
- HEAD : `bd9ec0d3ba33d0600ded1a8a0019e6f1b1d2727a` ;
- stash `stash@{0}` intact ;
- 4 worktrees intacts ;
- toutes les modifications et tous les fichiers non suivis préexistants conservés.

Fichiers ajoutés/modifiés par ce correctif :

- `apps/api/package.json` ;
- `apps/api/prisma/seed-store.ts` ;
- `apps/api/prisma/payment-methods.seed.ts` (nouveau) ;
- `apps/api/prisma/seed-payments.ts` (nouveau) ;
- `apps/api/src/store/payment-methods.seed.spec.ts` (nouveau) ;
- `deploy/docker-compose.yml` ;
- `deploy/docker-compose.ops.yml` ;
- `deploy/scripts/ops.sh` ;
- `deploy/README.md` ;
- `docs/RAPPORT-RESET-PAIEMENTS-TEST-20261119.md` (nouveau) ;
- `docs/preuve-reset-paiements-test-20261119/checkout-paiement-virement-test.png` (nouveau).
