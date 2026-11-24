# RAPPORT E3.1 — VALIDATION RÉELLE CODE DIALI × COOLIFY (PHASES A + B)

| | |
|---|---|
| **Date** | 2026-11-09 |
| **Périmètre** | VPS de test CODE DIALI (`203.0.113.22`) + serveur Coolify de test `PROD-FR-01` (`server-fr-n1.example.invalid:8000`) |
| **Git PC** | `feat/v1-phase1-paiements` @ `bd9ec0d3…` — inchangé · stash intact |
| **Phases réalisées** | A (audit) + B (tests API réels de lecture) ✔ · **C/D/E/F : NON RÉALISÉES — blocage de configuration produit (détail §5), arrêt conforme au GO** |

## 1. État initial
- Stack CODE DIALI VPS : web/api/db **Up, healthy** — 0 erreur logs 30 min.
- Coolify de test : joignable, version réelle détectée **4.7.3** (le GO annonçait 4.7.2 — mineure supérieure).

## 2. Inventaire produit et module (base `cdiali_test`, lecture seule)

### Serveur Coolify enregistré dans CODE DIALI ✔
| Champ | Valeur |
|---|---|
| id | `cmw9prjsn001cpe01x7pbg6mg` |
| name / hostname | `PROD-FR-01` / `server-fr-n1.example.invalid` |
| panelProvider | `COOLIFY` |
| **panelOk** | **true** (vérification connexion réussie) |
| apiBaseUrl / apiTokenEnc | présents (token chiffré au repos, jamais affiché) |

### Modules de déploiement (DeploymentModule) — 2, tous liés à PROD-FR-01 ✔
| id | name | code | kind | server lié |
|---|---|---|---|---|
| `cmw9rfsrr0054pe01n3kucdwc` | Projet par client (B) | B | PER_CLIENT_PROJECT | **PROD-FR-01** ✔ |
| `cmw9u254h00cbpe01fffh8uap` | B-Projet par client | B2 | PER_CLIENT_PROJECT | **PROD-FR-01** ✔ |

### Produits créés par le propriétaire — 2, **incomplets pour le provisionnement** ⚠️
| Produit | id | kind | packId | provisionModuleId | moduleParams |
|---|---|---|---|---|---|
| **Starter 2** | `cmw9u3es900cvpe01598gojkk` | generic | `cmw9u077b00c7pe01hyfgzves` (Starter 2G) | **VIDE** | **VIDE** |
| **Pack Medium** | `cmw9rlhvg0064pe01g8j60a3v` | **App Hosting** | `cmw9rjmkn005qpe01j1ndwmmk` (Basic 2 vCPU 2G RAM) | **VIDE** | `{"branch":"main","repoUrl":null,"isStatic":true,"buildPack":null,"publishDirectory":"/dist"}` |

### Autres paramètres du parcours
- **ProvisionMethod** : **0 ligne** (aucune méthode avec action CREATE_APP) — table vide.
- **HostingPack → deploymentModuleId** : **VIDE** pour les 2 packs.
- **deployEnabled** : **ACTIF** (défaut `true`, 0 ligne SecuritySetting) ✔.

## 3. Architecture réellement utilisée (vérifiée dans le code)
- **Connecteur** : `PanelTransportFactory` → `CoolifyPanelTransport` (`panel-transport.factory.ts`) — `verify()` (`/version`, Bearer), `listServers()`, `listProjects()`, `createGitApp()`, `deployApp()`, `deploymentStatus()`, `stopApplication()`, `deleteApplication()`, `applyAppLimits()`, `createProject()`.
- **Parcours produit → provisionnement** (`provisioning.service.ts`) : Order payée → produit → **`provisionModule`** (action CREATE_APP) → **`moduleParams`** (repoUrl/branch/isStatic…) → serveur résolu via **`product.pack.deploymentModule.server`** (l. 377) → création app Coolify → attente readiness → statut.
- **Parcours client → déploiement** (`deployments.service.ts`) : `resolveCoolifyTarget` = Service ACTIVE du client + serveur COOLIFY `panelOk=true` + `deployEnabled` + token GitHub du client.

## 4. Phase B — Tests API RÉELS via le connecteur compilé CODE DIALI ✅

Exécutés **dans le conteneur API réel** (CryptoService + PanelTransportFactory compilés de l'image — token déchiffré en mémoire, **jamais affiché** ; timeouts 8 s natifs du transport) :

| # | Appel (méthode du connecteur) | Endpoint Coolify | Résultat réel |
|---|---|---|---|
| 1 | `verify(target)` | `GET {base}/version` | **PASS** — `{"ok":true,"detail":"Coolify API : joignable + authentifié (version 4.7.3) (147 ms)","version":"4.7.3"}` |
| 2 | `listServers(target)` | `GET {base}/servers` | **PASS** — 1 serveur : uuid `b7fcoctf9gsceavqhtkuyalz`, name `localhost`, ip `host.docker.internal` |
| 3 | `listProjects(target)` | `GET {base}/projects` | **PASS** — 1 projet : uuid `maohetbxjjlqwqoormsgeh8v`, name `My first project` |

## 5. Phases C/D/E/F — NON RÉALISÉES : blocages de configuration (arrêt conforme au GO)

Le parcours **produit → commande payée → provisioning Coolify** exige une chaîne de configuration actuellement incomplète. Ce sont des **paramètres produit** (le GO interdit de les modifier sans validation préalable) :

| # | Manque | Preuve | Effet |
|---|---|---|---|
| 1 | `Pack Medium.provisionModuleId` **vide** + table `ProvisionMethod` **vide** | SELECT (§2) | Aucune action CREATE_APP associée au produit → pas de provisionnement déclenchable |
| 2 | `Pack Medium.moduleParams.repoUrl` = **null** | SELECT (§2) | `provisioning.service` l. 494 : « **Produit sans repoUrl — création Coolify impossible.** » |
| 3 | `HostingPack.deploymentModuleId` **vide** (les 2 packs) | SELECT (§2) | Le serveur Coolify est résolu via `product.pack.deploymentModule.server` (l. 377) → **serveur non résoluble** (« Aucun serveur Coolify configuré pour ce produit », l. 497) |
| 4 | Repo public de démo à choisir (sans secrets) | — | Pré-requis de la création d'app |

**Ce qui est prêt** : serveur PROD-FR-01 connecté ✔, 2 modules B pointant vers lui ✔, `deployEnabled` actif ✔, connecteur fonctionnel ✔.

### Modifications requises pour la Phase C (soumises à GO — aucune appliquée)
1. Créer une `ProvisionMethod` (ex. code `coolify-app`, 1 action CREATE_APP) et la lier à `Pack Medium.provisionModuleId`.
2. Renseigner `Pack Medium.moduleParams.repoUrl` avec un dépôt public de démo (`isStatic: true`, `publishDirectory` à ajuster au repo choisi).
3. Lier `HostingPack.deploymentModuleId` (Basic 2 vCPU 2G RAM) au module B `Projet par client (B)` (`cmw9rfsrr0054pe01n3kucdwc`).
4. Pour le parcours réel commande→service : création d'un **client de test synthétique** (email jetable sur la base dédiée du VPS) + commande réglée en wallet de test — nécessite votre GO (aucun paiement réel, aucun email commercial).
   *Alternative sans parcours commercial* : un chemin admin direct n'existe pas (la création d'app Coolify n'est exposée que sur les routes client) — fonctionnalité manquante documentée.

## 6. Tests exécutés / non réalisés

| Test | Statut |
|---|---|
| Phase A — audit architecture + produit/module + environnement | **PASS** |
| Phase B — version (via connecteur) | **PASS** (4.7.3, 147 ms) |
| Phase B — listServers | **PASS** |
| Phase B — listProjects | **PASS** |
| Phase B — applications (direct) | **PASS** ([]) |
| Phase B — environments (direct) | **404** — endpoint absent de Coolify 4.7.3 (non utilisé par le connecteur) |
| Phases C/D/E/F (création, déploiement, cycle de vie, suppression) | **NON TESTÉS** — blocage configuration produit (§5) |
| Tests unitaires/E2E de non-régression | **NON RÉALISÉS à cette étape** (aucun code modifié) |

## 7. Prochaines étapes recommandées
1. **GO config produit** : appliquer les modifications 1-3 du §5 (via API admin ou SQL ciblé sur la base dédiée du VPS).
2. **Fournir le dépôt public de démo** (ou valider celui proposé).
3. **GO client de test synthétique** pour le parcours complet commande→paiement wallet→provisionnement.
4. Alors seulement : Phases C→F (création `cdiali-e31-test`, déploiement réel, cycle de vie, suppression) + campagne de non-régression.

| 4 | Appel direct `GET /applications` (endpoint **non exposé** par le connecteur) | — | **PASS — 200, `[]`** (aucune application) |
| 5 | Appel direct `GET /environments` | — | **404 Not found** — endpoint inexistant en 4.7.3 (le connecteur n'y recourt pas : **pas d'incompatibilité**) |

**Conclusion compatibilité Coolify 4.7.3** : les endpoints de lecture du connecteur (`/version`, `/servers`, `/projects`) sont **fonctionnels et authentifiés** sur cette version. Aucune ressource de test n'a été créée.

### Diagnostic du timeout précédent (transparence)
Le premier essai de sonde a échoué avec « ENCRYPTION_KEY manquante » : le `CryptoService` lit `config.get('encryptionKey')` (clé de config **mappée** par la configuration Nest, l. 24) — la sonde initiale passait `process.env` brut. Corrigé (`ConfigService({encryptionKey: …})`). **Ni le connecteur ni le réseau n'étaient en cause** ; aucun effet secondaire (aucune ressource créée, fichiers temporaires supprimés, conteneur nettoyé).
