# RAPPORT E3.0 — DIAGNOSTIC CONNECTEUR COOLIFY (LECTURE SEULE)

| | |
|---|---|
| **Date** | 2026-11-07 |
| **Cible** | Coolify `server-fr-n1.example.invalid` / `203.0.113.25` :8000 (API `/api/v1`) |
| **Backend testé** | Conteneur API CODE DIALI réel — VPS de test `203.0.113.22` |
| **Git PC** | `bd9ec0d3…` inchangé · stash intact · aucune modification |

## 1. Fichiers et fonctions concernés

| Fichier | Élément | Lignes | Rôle |
|---|---|---|---|
| `apps/api/src/servers/panel-transport.factory.ts` | `coolifyVerify()` | **314-345+** | **Cœur du test de connexion** : `GET {apiBaseUrl}/version` + `Authorization: Bearer <token>` (l. 316-318) ; 200 → « Coolify API : joignable + authentifié (version X) » ; 401/403 → « Jeton API rejeté » ; sinon « Coolify API : HTTP n » |
| id. | `networkDetail()` | **302-312** | Mapping erreurs réseau : `ECONNREFUSED`→« Connexion refusée », `ENOTFOUND`/`EAI_AGAIN`→« **Hôte introuvable** », `ETIMEDOUT`→« Délai dépassé », sinon « Erreur TLS » |
| `apps/api/src/servers/servers.service.ts` | `create()` | **96-104** | Auto-détection IP via DNS (`resolveIp`, **silencieuse** — échec = null, jamais d'erreur) + dérivation du port de gestion depuis l'URL (`derivePortFromUrl` l. 23-28) |
| id. | `verifyPanel()` | **257-282** | Point d'entrée du bouton « Vérifier la connexion » : exige `apiBaseUrl` + `apiTokenEnc`, déchiffre le token, appelle le transport |
| `apps/api/src/servers/host-resolver.factory.ts` | `NodeHostResolver` | **16-27** | `dns.lookup` du hostname — échec = **null silencieux** (ne produit jamais « Hôte introuvable ») |
| `apps/api/src/servers/dto/create-server.dto.ts` | `apiBaseUrl` | **67-70** | String libre ≤255 — **aucune validation d'URL, de schéma ni de chemin** |
| `apps/web/src/app/manager/serveurs/page.tsx` | champ + placeholder | **799-802** | Placeholder `https://panel.exemple.com/api/v1` (format attendu, non contraint) ; bouton « Vérifier » → `handlePanelVerify` (l. 317) |

**Le create ne déclenche PAS de vérification réseau** — les messages « Hôte introuvable » / « Coolify API : Connexion refusée » proviennent nécessairement du **bouton « Vérifier la connexion »** (`coolifyVerify`), c'est-à-dire d'un appel HTTP réel du backend vers le Coolify.

## 2. Format URL attendu

| Question | Réponse |
|---|---|
| Format du champ URL | **`http://server-fr-n1.example.invalid:8000/api/v1`** — le transport concatène `/version` directement sur la valeur saisie (l. 316-317) |
| `/api/v1` inclus ou auto-ajouté ? | **DOIT être inclus par l'utilisateur** — aucun auto-ajout ni normalisation dans le code |
| Port 8000 | **Doit être présent dans l'URL** — le port n'est pas repris du champ `port` pour l'appel API ; un oubli → connexion sur 80 → rien n'écoute |
| HTTP / HTTPS | **Les deux supportés** (`strictTls` ne contrôle que la vérification du certificat en HTTPS) |
| URL déjà terminée par `/api/v1` | **Correct** — pas de duplication ; en revanche une URL **sans** `/api/v1` produirait un appel `/version` hors API → « Coolify API : HTTP 404 » (pas une erreur réseau) |

## 3. Tests réseau RÉELS depuis l'environnement du backend

Exécutés **dans le conteneur API CODE DIALI en production-like** (`docker exec … node -e fetch…` — zéro modification) :

| Test | Résultat |
|---|---|
| DNS `server-fr-n1.example.invalid` (public, 1.1.1.1) | **A → 203.0.113.25** ✔ |

## 4. Authentification (vérifiée dans le code)
- En-tête : `Authorization: Bearer <token>` (l. 318) — format Coolify standard.
- Token chiffré au repos (`apiTokenEnc`, déchiffré par `CryptoService` avant appel — jamais loggé).
- 401/403 → message explicite « Jeton API rejeté » (≠ erreurs réseau observées) → **le problème rapporté n'est PAS un problème de token**.
- Secrets : aucun token/secret affiché dans ce rapport ou les journaux.

## 5. Cause exacte — démontrable ?
**Non reproductible aujourd'hui** : l'appel que le connecteur effectue (`{base}/version`) atteint un serveur joignable, et le chemin réseau complet est sain depuis le conteneur API. Les erreurs observées étaient **réelles au moment de l'essai mais disparues depuis**. Causes probables (par vraisemblance) :

1. **URL saisie sans le port 8000** (ex. `http://server-fr-n1.example.invalid/api/v1`) → connexion au port 80 → rien n'écoute → **ECONNREFUSED = « Connexion refusée »**. (Cause la plus probable.)
2. **Essai avant propagation DNS** ou nom mal orthographié → **ENOTFOUND = « Hôte introuvable »** (les deux messages ayant pu apparaître à des moments différents, le DNS venant d'être créé).
3. **Pare-feu/fournisseur momentané** (Coolify fraîchement installé, règles non encore finalisées).
4. Saisie en `https://` alors que Coolify écoute en HTTP → donnerait « Erreur TLS » (écarté : message rapporté différent).

Écartés par les tests : blocage réseau actuel, résolution DNS actuelle, panne du serveur Coolify, incompatibilité d'endpoint (l'endpoint `/version` répond 401 = existe et exige un token, conformément au code).

## 6. Plan de correction priorisé (à soumettre à GO — rien appliqué)
1. **P0 — Re-essai immédiat (zéro code)** : dans `/manager/serveurs`, saisir exactement `http://server-fr-n1.example.invalid:8000/api/v1` (+ token API Coolify valide, type **root/write**) puis « Vérifier la connexion ». Attendu : « Coolify API : joignable + authentifié (version …) ».
2. **P1 — Aide à la saisie (Web, 1 champ)** : placeholder/assistant du champ `apiBaseUrl` explicitant le format complet avec port (`http://host:8000/api/v1`) + rappel que `/api/v1` est obligatoire.
3. **P2 — Diagnostic enrichi (API, ~10 lignes)** : dans `networkDetail`/`coolifyVerify`, distinguer l'absence de port (erreur 80/443) et suggérer le port Coolify (8000) ; optionnel : auto-ajout de `/api/v1` si absent (changement de comportement → arbitrage).
4. **P3 — Tests de non-régression** : unit `panel-transport.factory.spec` — URL sans port → message guidant ; URL sans `/api/v1` → 404 explicite ; e2e `server-panel` (zéro réseau réel en test) à étendre d'un cas « port manquant ».

## 7. Tests de validation après correction (proposition)
1. Vérification du panneau avec token réel → `panelOk=true`, version Coolify affichée, audit `server.panel.verify` créé.
2. Saisie volontairement erronée (sans port) → message guidant (après P2).
3. Re-vérification après redémarrage du conteneur API (persistance de la config chiffrée).
4. Suite `server-panel.e2e` + unit serveurs vertes.

## 8. BILAN

| Élément | Bilan |
|---|---|
| Inventaire connecteur (code, routes, Web, tests) | **PASS** |
| Réseau réel depuis le backend (DNS + IP + health) | **PASS** (200/200 depuis le conteneur API) |
| Compatibilité endpoint (`{base}/version` + Bearer) | **PASS** (endpoint existe, protégé 401 — version exacte à confirmer avec token) |
| Reproduction des erreurs rapportées | **NON REPRODUCTIBLE** aujourd'hui — cause historique (prob. n°1 : URL sans port ; n°2 : DNS fraîchement créé) |
| Corrections | **NON APPLIQUÉES** (lecture seule — P0 exécutable immédiatement sans code, P1-P3 sous GO) |

| **Conteneur API** → `http://server-fr-n1.example.invalid:8000/api/v1/health` | **HTTP 200 « OK »** ✔ |
| **Conteneur API** → `http://203.0.113.25:8000/api/v1/health` | **HTTP 200 « OK »** ✔ (IP = DNS, aucune différence) |
| PC → health par DNS / par IP | **200 / 200** ✔ |
| PC → `GET {base}/version` **sans token** | **401 Non autorisé** — endpoint protégé **existant**, conforme à l'attente du connecteur |
