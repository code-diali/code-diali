# R7 — Consolidation documentaire du durcissement C2.1 (E1 → E6)

> **Nature** : document **purement documentaire**. Sa production ne modifie
> **aucun** code applicatif, **aucune** configuration Docker/Compose et **aucun**
> script ; elle n'exécute **aucun** job, **aucun** test et **aucun** accès réseau.
>
> | | |
> |---|---|
> | Cible | `C:\Users\<user>\Documents\iCode-Host-C2.1-ASSAINI-20261121` |
> | HEAD de référence | `ca5c6e33c327a93aff2780a80ddf0d0869cfb847` (branche `main`) |
> | Remote / tag | aucun / aucun |
> | Date | 2026-11-23 (UTC) |
> | Index des preuves | [`docs/R7-PREUVES-E1-E6-INDEX.md`](R7-PREUVES-E1-E6-INDEX.md) |

## 0. Origine du dossier R7 et périmètre de ce document

**R7 est une réserve nommée du rapport final C2.1** — rapport **immuable**, hors
dépôt : `…-preservation\PRES\RAPPORT-FINAL-C2.1-ASSAINISSEMENT.md` (49 202 o,
sidecar `3c335c97…f0655f7` conforme, §11 « Réserves restantes ») :

> **R7** — Durcissement conteneur insuffisant sur l'instance de validation : API et
> Web s'exécutent en **UID 0**, répertoires `root:root`, **absence** de `cap_drop`,
> `no-new-privileges`, `read_only` et `limits` ; le conteneur Web **n'a pas de
> healthcheck**. → **Ouverte — hors périmètre C2.1** : à traiter avant toute
> réutilisation de ces Dockerfiles en production. Non corrigible ici (instance
> détruite).

Le rapport est **immuable** : il porte donc, à la date de sa rédaction, R7 comme
ouverte. **E3 → E6 constituent le traitement de R7 dans l'arbre C2.1** ; **E7 (le
présent document) en consolide la partie documentaire**. Le rapport n'est pas
réécrit : son énoncé reste la référence d'origine de la réserve.

| Réserve d'origine | Étape | Traitement dans l'arbre C2.1 | Preuve |
|---|---|---|---|
| R7 — UID 0, pas de `cap_drop` / `no-new-privileges` / `limits`, Web sans healthcheck | **E3** | `cap_drop: ALL`, `no-new-privileges:true`, `pids_limit`, `mem_limit`, `cpus`, healthchecks API (`/api/health`) et Web (TCP local) sur `api` / `web` | `sondes-privileges-jobs.txt`, `pile-neuve-up.txt` |
| R7 — exécution root des services applicatifs | **E4** | `user: "1000:1000"` sur `api` et `web` (compte `node` de l'image) | `privileges-rendus-compose.txt`, `http-tests-api-web.txt` |
| R7 — pas de `read_only` | **E5** | `read_only: true` + tmpfs `/tmp` borné (32 Mio API / 64 Mio Web) | `privileges-rendus-compose.txt`, `sondes-C-restore-volumesinit.txt` |
| R7 (suite) — droits d'écriture applicatifs sur les volumes | **E6** | one-shot `volumes-init` **automatique** : volumes `1000:1000`, 755/644 | `pile-neuve-proprietaires-volumes.txt` |
| R7 (suite) — jobs Ops root, sans borne de privilèges | **E6** | 7 jobs : UID et capacités bornés (matrice §4) | `sondes-A-*`, `sondes-B-*`, `sondes-C-*` |

**Ce document ne certifie pas** : aucune validation en environnement Linux natif
(réserve ouverte §8), aucune publication, aucun déploiement en production, aucune
certitude de « prêt pour production ».

## 1. État initial E7 (contrôles en lecture seule, avant toute écriture)

### 1.1 Identité du dépôt (contrôlée)

- Chemin réel : `C:\Users\<user>\Documents\iCode-Host-C2.1-ASSAINI-20261121`
  = cible autorisée ; `git rev-parse --show-toplevel` identique.
- Branche `main` ; **HEAD `ca5c6e33c327a93aff2780a80ddf0d0869cfb847`** (valeur
  attendue du GO) ; dernier commit `test(api): corriger les fixtures IPv4 privees`
  (22/11/2026).
- **Aucun remote configuré**, **aucun tag** → aucune publication possible par le
  dépôt lui-même.
- Statut au début d'E7 : `M deploy/docker-compose.yml`, `M deploy/docker-compose.ops.yml`,
  `M deploy/scripts/restore.sh`, `?? deploy/scripts/volumes-init.sh` — **exactement
  les quatre apports E6**, aucun autre écart.

### 1.2 Inventaire documentaire (55 fichiers)

| Famille | Emplacement | Rôle | Observation E7 |
|---|---|---|---|
| Référentiel opérationnel | `deploy/README.md` (663 l.) | installation, exploitation, migrations, backup, restore, prérequis | **ne décrit ni E3–E5, ni E6, ni la matrice de privilèges** → §5, §6 et renvois ajoutés |
| Index | `README.md`, `docs/README.md` | point d'entrée documentaire | index `docs/` mis à jour |
| Rapports historiques | `docs/RAPPORT-*.md` (17), `docs/GO-*.md` (6) | jalons d'octobre 2026 | **conservés tels quels** (historiques datés) |
| Checklists / plans | `docs/CHECKLIST-PRODUCTION.md`, `docs/PLAN-DEPLOIEMENT-CODE-DIALI.md`, `docs/GO-CLOTURE-CRITERES.md` | validation production, plan, critères | counts de migrations **datés par commit** → non réécrits (§9) |
| Continuité | `HANDOVER.md`, `PROJECT_STATUS.md`, `TASKS.md`, `CHANGELOG.md`, `DECISIONS.md` | état et décisions | s'arrêtent aux phases de septembre 2026 : **aucune trace du dossier C2.1/R7** → entrée de continuité ajoutée |
| Hors dépôt | `…-preservation\PRES\…` (326 f.) | corpus de préservation C2.1 | **immuable** → non modifié, non déplacé |

### 1.3 Inventaire des preuves E1–E6

| Étape | Emplacement des preuves | Nature |
|---|---|---|
| E1–E2 (assainissement C2.1, publication) | `…-preservation\` (326 fichiers) + `…-preservation\PRES\` (rapport final + sidecar + `outillage-publie` 10 fichiers) | corpus **officiel de préservation** |
| E3–E4 | `%TEMP%\c21-e3-logs\` (20 fichiers) | builds, démarrages, migrations, sondes de privilèges |
| E5 | `%TEMP%\c21-e5-logs\` (25 fichiers) | racine en lecture seule, tmpfs, non-régression |
| E6 | `%TEMP%\c21-e6\preuves\` (28) + `%TEMP%\c21-e6\checkpoint-A\` (8) + `%TEMP%\c21-e6-ops\` (21) | jobs Ops, migration, backup, intégrité, restore, pile neuve, isolation |

> **Réserve de conservation (§8)** : les directories `%TEMP%` sont **volatiles** (elles
> sont purgées par le système). Les empreintes de chaque artefact sont figées dans
> [`docs/R7-PREUVES-E1-E6-INDEX.md`](R7-PREUVES-E1-E6-INDEX.md) ; leur **archivage
> durable** dans le corpus de préservation relève d'un GO distinct.

### 1.4 Contrôle des rapports, manifestes, empreintes et sidecars

| Objet | Contrôle | Résultat |
|---|---|---|
| Rapport final C2.1 (immuable) | SHA-256 recalculé vs sidecar | **conforme** : `3C335C97A4237C5CF10A3E2A8D56656692E07B9295F17E147FE27FEE2F0655F7` = sidecar (`3c335c97…f0655f7`, format `SHA256␠␠nom`) |
| Sidecar du rapport final | format + taille | 103 o, deux espaces, vérifiable `sha256sum -c` / `certutil -hashfile` |
| Outillage publié (`PRES/outillage-publie/`) | 10 fichiers + sidecars `.sha256` | présents ; empreintes recalculées et consignées dans l'index (§7) |
| Corpus de préservation | inventaire | 326 fichiers / 8 040 231 o ; `original-state`, `Recovery`, `real-install-data`, `PRES` conservés |
| Fichiers E6 (non commités) | SHA-256 recalculé | `docker-compose.yml` `A9E06DA2…70751` · `docker-compose.ops.yml` `312C0A41…40674A` · `restore.sh` `6666B692…A917975` · `volumes-init.sh` `5988278A…5126D1` |
| Empreintes protégées hors dépôt | relecture seule | DevNext HEAD `bd9ec0d3ba33d0600ded1a8a0019e6f1b1d2727a` (82 entrées de statut) ; Recovery `iCode-Host-DevNext-recovery` 6 170 fichiers / 57 614 808 o — **inchangés** |
| `code-diali-test` | comparaison avant/après | IDs de conteneurs, `CreatedAt` et volumes **strictement identiques** |
| Sidecars/manifestes **dans le dépôt** | convention | **inexistante** : les documents du dépôt n'ont pas de sidecar propre (convention limitée au corpus de préservation) → aucun sidecar n'est inventé ici ; les empreintes sont consignées dans l'index documentaire |

### 1.5 Contradictions, obsolétudes, procédures non reproductibles et réserves non documentées

| # | Constat (état initial) | Traitement E7 |
|---|---|---|
| 1 | Aucun document opérateur ne décrit les protections **E3–E5** (non-root, capacités, `read_only`, tmpfs, plafonds) | §2 du présent document + section §5 de `deploy/README.md` |
| 2 | L'**initialisation automatique des volumes** (E6) n'est décrite nulle part | §3 + `deploy/README.md` §5 |
| 3 | Aucune **matrice de responsabilités des 7 jobs Ops** (UID, capacités, volumes) | §4 + `deploy/README.md` §5 |
| 4 | `deploy/README.md` (chaîne de dépendances) omet `volumes-init` | §5.1 de `deploy/README.md` corrigé |
| 5 | `deploy/README.md` (backup) ne mentionne pas le montage **`:ro`** des volumes applicatifs | §5.2 de `deploy/README.md` corrigé |
| 6 | La **normalisation E6** des fichiers restaurés (`1000:1000`, 755/644) est absente | §5.4 du présent document + `deploy/README.md` §5 |
| 7 | §« Permissions » de `deploy/README.md` ne couvre que l'`umask` | §5 du présent document + §5 de `deploy/README.md` |
| 8 | Le commentaire « **E3 — durcissement R7** » du compose runtime affirme encore « le service tourne en root » — phrase **périmée depuis E4** | **Écart signalé, non corrigé** : `docker-compose.yml` est de la *configuration* (modification interdite en E7). Le présent document fait foi : `api` et `web` s'exécutent en `1000:1000`. |
| 9 | Les réserves **R1-A/E2** et **E6** ne figurent dans aucun document du dépôt | §8 « Réserves ouvertes / validations restantes » (présent document + renvoi dans `deploy/README.md`) |
| 10 | Les comptes « 66 migrations » (checklist, rapport 24/10) sont **datés par commit** (`463f0146`) : le HEAD `ca5c6e33` en compte **68** | **Non réécrit** (preuves historiques datées). Le nombre courant est ajouté en §2.5 avec sa preuve ; les deux valeurs sont distinguées explicitement. |

## 2. Protections API/Web (E3 → E5) — état mesuré

### 2.1 Paramètres effectifs (source : `deploy/docker-compose.yml`, mesures sur la pile `c21-hardening-check`)

| Paramètre | `api` | `web` |
|---|---|---|
| `user` | `1000:1000` | `1000:1000` |
| `cap_drop` | `ALL` | `ALL` |
| `cap_add` | aucun | aucun |
| `security_opt` | `no-new-privileges:true` | `no-new-privileges:true` |
| `read_only` (rootfs) | `true` | `true` |
| `tmpfs` | `/tmp` 32 Mio, `uid=1000,gid=1000,mode=1770`, `noexec,nosuid,nodev` | `/tmp` 64 Mio, mêmes options |
| `pids_limit` | 256 | 256 |
| `mem_limit` | 1 Go | 4 Go |
| `cpus` | `1.0` | `1.5` |
| Healthcheck | HTTP `GET /api/health` | TCP local `127.0.0.1:3000` |
| Volumes montés | `cdiali-storage`, `cdiali-branding` (rw) | aucun |
| `CapEff` mesuré | `0x0` | `0x0` |

### 2.2 Ce qui est prouvé

- API et Web **non-root** (`1000:1000`), sans capability effective, sans
  élévation possible (`no-new-privileges`), **racine en lecture seule**, espace
  scratch `/tmp` en tmpfs borné → mesuré par `docker inspect` sur la pile
  `c21-hardening-check` **et** sur la pile neuve `c21-hardening-e6-init`.
- Les deux services sont `healthy` ; `/api/health` → **200** `{"status":"ok","database":"ok"}`.
- **Aucune** erreur `EROFS` / `EACCES` / `EPERM` dans les journaux API/Web de la
  campagne (0 occurrence relevée).
- Le plafond mémoire du Web (4 Go) reste **supérieur** au `max-old-space-size`
  figé dans `web.Dockerfile` (3 072 Mo) → invariant préservé.
- Le `tmpfs` est un **garde-fou d'espace scratch** (recommandation Docker pour
  `--read-only`), **pas** un support de données : aucune écriture `/tmp` n'a été
  observée au runtime (ni npm/npx, ni extraction du moteur Prisma, ni ISR, ni
  `next/image`).
- **Non-régression** : `StartedAt` des conteneurs API/Web inchangé au cours de la
  campagne (aucune recréation) ; les invariants E3–E5 sont identiques sur la pile
  neuve et sur la pile de travail.

### 2.3 Ce qui n'est pas établi

- Les plafonds (`mem_limit`, `cpus`, `pids_limit`) sont des **plafonds, pas des
  réservations** : ils ne garantissent aucune performance sous charge réelle.
- La tuile `8 Go` de référence est celle du poste de recette (Docker Desktop,
  7,61 Gio / 12 vCPU) : **les valeurs doivent être re-arbitrées** sur la cible
  de déploiement (cf. réserve §8).
- Aucun **test de charge**, aucun **test de pic disque**, aucun **test de
  redémarrage sous charge** n'ont été exécutés.
- Les valeurs ont été validées sur **Docker Desktop / Windows** ; la sémantique
  Linux native n'a pas été rejouée (réserve §8).

### 2.4 Réserve E3–E5 maintenue

Le **preflight runtime** du `docker-compose.yml` reste exécuté **en root** par le
Compose runtime (Coolify ne lit que ce fichier) : le durcissement E3–E5 porte sur
`api`/`web`, **pas** sur ce one-shot. La chaîne **Ops** le surcharge en
`1000:1000` (`docker-compose.ops.yml`), `docker-compose.ops.yml` n'étant **jamais**
lu par Coolify. → réserve §8.

### 2.5 Compte de migrations (deux valeurs, deux périmètres)

| Périmètre | Valeur | Preuve |
|---|---|---|
| Commit `463f0146` (référence historique de la checklist et du rapport du 24/10) | **66** migrations | dossiers `apps/api/prisma/migrations/` au moment de la validation ; **conservé tel quel** |
| HEAD `ca5c6e33` (arbre C2.1 courant) | **68** migrations | comptage des dossiers de migration + `prisma migrate deploy` = 68 migrations appliquées, **59 tables** (`job-migrate.txt`, `pile-neuve-migrate.txt`) |

## 3. Initialisation automatique des volumes applicatifs (E6)

### 3.1 Principe

L'API (E4) s'exécute en `1000:1000` et n'écrit que dans les volumes
`cdiali-storage` et `cdiali-branding`. Un volume Docker **neuf** est créé
`root:root` : l'API non-root ne peut alors **ni écrire** (upload de branding,
factures, wallet-proofs) **ni** garantir les modes attendus. Avant E6, cet état
ne pouvait être obtenu que par un conteneur helper lancé **hors bande** (réserve
E4).

Le service one-shot **`volumes-init`** rend l'état **reproductible sur le chemin
normal de démarrage** — local comme Coolify — **sans intervention manuelle**.

### 3.2 Définition du service (`deploy/docker-compose.yml`, runtime lu par Coolify)

| Attribut | Valeur | Justification |
|---|---|---|
| `build` | `deploy/docker/api.Dockerfile` | même chaîne d'images que `preflight` (aucune image supplémentaire) |
| `restart` | `"no"` | one-shot : pas de boucle de redémarrage |
| `user` | `"0:0"` | `CAP_CHOWN` est **absente** sous `cap_drop: ALL` : le `chown` exige root (E3/E4) |
| `cap_drop` / `cap_add` | `ALL` / `CHOWN`, `FOWNER` | capabilities **bornées** : ni `DAC_OVERRIDE`, ni `NET_ADMIN`, ni `SYS_ADMIN` |
| `security_opt` | `no-new-privileges:true` | aucune élévation possible |
| `volumes` | `cdiali-storage`, `cdiali-branding` (**rw**) | les deux seuls volumes normalisés |
| `entrypoint` | `bash /opt/code-diali/scripts/volumes-init.sh` | script versionné, auditable |
| Ports / socket / `${VAR:?}` | **aucun** | compatible Coolify 4.4.6 (même schéma que `preflight`) |

### 3.3 Garde-fous du script (`deploy/scripts/volumes-init.sh`)

1. **Point de montage obligatoire** : les deux cibles doivent figurer dans
   `/proc/self/mountinfo` ; sinon **refus** (exit 1) — la couche image n'est
   jamais normalisée par erreur.
2. **Aucun contenu modifié** : ni création, ni suppression, ni déplacement, ni
   écriture de fichier ; seuls `chown` (ownership) et `chmod` (modes) sont
   appliqués.
3. **Idempotence** : rejoué sur un volume déjà conforme, il ne change rien ;
   `VOLUMES_INIT_OK` est journalisé.
4. **Post-condition vérifiée** : l'ownership final est relu (`stat -c '%u:%g'`) et
   comparé à la cible ; un écart = refus, pas un succès journalisé.
5. **Variables** : `VOLUME_UID` / `VOLUME_GID` (défaut `1000` / `1000`),
   `STORAGE_DIR`, `BRANDING_DIR` (défauts `/repo/apps/api/storage`,
   `/repo/apps/api/public/branding`).
6. **Codes retour** : `0` = conforme ; `1` = refus (volume non monté, `chown` /
   `chmod` impossible, post-condition non satisfaite).

### 3.4 Permissions attendues (contrat)

| Emplacement | Propriétaire attendu | Mode attendu |
|---|---|---|
| `cdiali-storage` (racine et sous-dossiers) | `1000:1000` | dossiers **755**, fichiers **644** |
| `cdiali-branding` (racine et sous-dossiers) | `1000:1000` | dossiers **755**, fichiers **644** |

Ces modes sont **identiques** à ceux produits par l'API elle-même (`umask 022`)
et à ceux réappliqués par `restore.sh` après extraction (§5.4) : un fichier
restauré est donc directement exploitable par l'API sans ajustement manuel.

### 3.5 Chaîne de démarrage (runtime)

```
preflight (one-shot, contrôle config)
   └─> db (healthy)
          └─> volumes-init (one-shot, normalization des volumes)
                 └─> api (healthy)
                        └─> web (healthy)
```

`api` déclare `depends_on: volumes-init: condition: service_completed_successfully` :
si l'init échoue, **l'API ne démarre pas** (refus visible, pas d'API non-root
 incapable d'écrire). `web` ne dépend que de `api`.

### 3.6 Comportement en échec et action opérateur

| Symptôme | Cause probable | Action |
|---|---|---|
| `volumes-init` exit 1, `n'est PAS un point de montage` | montage absent ou chemin mal renseigné | vérifier le montage des deux volumes dans le compose ; **ne pas** relancer en boucle |
| `volumes-init` exit 1, `chown … impossible` | `CAP_CHOWN` absente (service mal surcharge) | vérifier `cap_add: [CHOWN, FOWNER]` et `cap_drop: [ALL]` |
| `volumes-init` exit 1, `ownership final inattendu` | post-condition non satisfaite | inspecter l'ownership réel du volume avant toute reprise |
| API en `Restarting` sur une pile **neuve** | base non migrée (symptôme attendu) | exécuter le job `migrate` (§5.1) — **pas** un défaut de l'init |

### 3.7 Preuve

- Pile neuve `c21-hardening-e6-init` : volumes créés → `volumes-init` exécuté
  **avant** l'API → `VOLUMES_INIT_OK`, 2 répertoires `1000:1000` ; ownership
  **revérifié hors compose** (`pile-neuve-proprietaires-volumes.txt`).
- Pile de travail `c21-hardening-check` : job rejoué **idempotent** (`up -d`
  sans recréation d'API/Web/DB), `VOLUMES_INIT_OK` sans modification de contenu.
- Après migrations, API et Web **healthy** sur la pile neuve, invariants E3–E5
  intacts (`pile-neuve-migrate.txt`, `pile-neuve-up.txt`).

## 4. Responsabilités des sept jobs Ops (E6)

> Les sept jobs sont lancés **exclusivement** par `deploy/scripts/ops.sh`
> (`docker compose run --rm --build --no-deps`), **jamais** par un `up` simple
> (profil `ops`), **jamais** dans les conteneurs applicatifs. Aucun n'est lu par
> Coolify (`docker-compose.ops.yml` n'est jamais chargé par le panel).

### 4.1 Matrice des privilèges (valeurs déclarées et `CapEff` mesuré)

| Job | Rôle | UID / GID | `cap_drop` | `cap_add` | `CapEff` mesuré | Volumes montés | Écritures |
|---|---|---|---|---|---|---|---|
| `preflight` *(surcharge Ops)* | contrôle de configuration de la chaîne Ops, **sans rien lancer** | `1000:1000` | `ALL` | — | `0x0` | aucun | aucune |
| `check-gates` | contrôle des gates (env + lecture DB) | `1000:1000` | `ALL` | — | `0x0` | aucun | base (lecture) |
| `seed-admin` | création / promotion de l'administrateur (ADR-017) | `1000:1000` | `ALL` | — | `0x0` | aucun | base (Admin) |
| `seed-payments` | moyens de paiement **synthétiques** d'une base de test | `1000:1000` | `ALL` | — | `0x0` | aucun | base (`PaymentMethod`, modes absents seuls) |
| `migrate` | identité SQL + sauvegarde préalable + `prisma migrate deploy` | `0:0` | `ALL` | `DAC_OVERRIDE` | `0x2` | `${BACKUP_HOST_DIR}:/backups` (**rw**) | `/backups` (dump pré-migration) |
| `backup` | dump base + archive des fichiers persistants + manifeste | `0:0` | `ALL` | `DAC_OVERRIDE`, `CHOWN`, `FOWNER` | `0xb` | `${BACKUP_HOST_DIR}:/backups` (**rw**) · `cdiali-storage` (**ro**) · `cdiali-branding` (**ro**) | `/backups` |
| `restore` | restauration contrôlée (base neuve + fichiers bornés) | `0:0` | `ALL` | `DAC_OVERRIDE`, `CHOWN`, `FOWNER` | `0xb` | `${RESTORE_HOST_DIR}:/restore` (**ro**) · `${RESTORE_HOST_DIR}:/restore-out` (**rw**) | `/restore-out` + base cible |

`no-new-privileges:true` est posé sur **les sept** jobs ; `HOME=/home/node` est forcé
sur les quatre jobs non-root (chemin inscriptible par `uid 1000`, requis par
`npm`/`npx`).

### 4.2 Pourquoi trois jobs restent root — et avec quelles bornes

| Job | Besoin réel | Capability minimale | Preuve de la nécessité |
|---|---|---|---|
| `migrate` | écrire le dump pré-migration dans `BACKUP_HOST_DIR` (dossier **hôte en mode 700**, propriétaire arbitraire) | `DAC_OVERRIDE` | **mesuré** : root **sans** `DAC_OVERRIDE` → `Permission denied` sur le dossier 700 ; `CAP_CHOWN` inutile (ce job ne change aucun propriétaire) |
| `backup` | (1) écriture dans `BACKUP_HOST_DIR` (700) ; (2) capture fidèle de l'ownership **numérique** des fichiers applicatifs (`1000:1000`) ; (3) lecture de tous les fichiers quel que soit leur mode | `DAC_OVERRIDE`, `CHOWN`, `FOWNER` | idem + archives `tar` capturant l'ownership numérique |
| `restore` | (1) écriture dans `RESTORE_HOST_DIR` (700) ; (2) **normalisation d'ownership** des fichiers restaurés (`chown`) ; (3) `chmod` après `chown` | `DAC_OVERRIDE`, `CHOWN`, `FOWNER` | idem + extraction `--no-same-owner` en root qui produit `root:root` 0600, incompatible API `1000:1000` |

`volumes-init` (service runtime, §3) est le **huitième** job one-shot : root **sans**
`DAC_OVERRIDE` (`CHOWN` + `FOWNER` seulement), `CapEff` mesuré `0x9`.

### 4.3 Ce que chaque job ne fait pas

- `preflight`, `check-gates`, `seed-admin`, `seed-payments` : **aucun** accès au
  socket Docker, **aucun** montage hôte, **aucun** privilège.
- `backup` : **aucun** droit d'écriture sur les volumes applicatifs (montés `:ro`) ;
  il ne **modifie** donc pas les données de l'application.
- `restore` : **ne monte pas** les volumes de l'application courante → il est
  **structurellement incapable** d'écraser l'application live.
- `migrate` : n'écrit que dans `/backups` (dossier de sauvegarde), jamais dans les
  volumes applicatifs.

### 4.4 Préconditions communes (garces `preflight.sh --ops`)

Avant **tout** lancement de job, `ops.sh` exécute `preflight.sh --ops`, qui refuse
(sans conteneur, sans écriture, sans base touchée) :

- variables absentes ou vides : `COMPOSE_PROJECT_NAME`, `OPS_NETWORK`,
  `DATABASE_URL_OPS`, `EXPECTED_DB_HOST`, `EXPECTED_DB_PORT`, `EXPECTED_DB_NAME`,
  `BACKUP_HOST_DIR`, `DATABASE_URL_RESTORE`, `EXPECTED_DB_NAME_RESTORE`,
  `RESTORE_HOST_DIR`, `RESTORE_MANIFEST` ;
- chemins hôte invalides : `BACKUP_HOST_DIR` / `RESTORE_HOST_DIR` absents, non
  répertoire, chemin racine, `/nonexistent` ;
- code retour : `0` conforme, `1` configuration invalide (aucune opération
  exécutée), `2` usage invalide.

## 5. Procédures opératoires (migrate, backup, intégrité, restore)

> Toutes ces procédures sont **manuelles et explicites** : aucun de ces jobs ne
> démarre avec l'application (profil `ops`, `--no-deps`). Elles ne sont **jamais**
> déclenchées par un `docker compose up` ni par un déploiement Coolify.

### 5.1 Migration protégée

**Préconditions** : `DATABASE_URL_OPS`, `EXPECTED_DB_HOST`, `EXPECTED_DB_PORT`,
`EXPECTED_DB_NAME`, `BACKUP_HOST_DIR` valide (700), `OPS_NETWORK` (réseau où vit
`db`), base `db` joignable. Toutes vérifiées **avant** tout conteneur par
`preflight.sh --ops`.

**Commande** :

```bash
./scripts/ops.sh migrate
```

**Déroulé** (`deploy/scripts/migrate-guarded.sh`) :

1. `DATABASE_URL` explicite obligatoire — **aucun repli** sur un `.env` local.
2. **Identité SQL** : `current_database()`, `inet_server_addr()`, port, résolution
   DNS de l'hôte attendu → `IDENTITE_OK` ou refus.
3. Comptage des tables publiques.
4. **Sauvegarde préalable** si tables présentes : `pg_dump -Fc` → contrôle
   `pg_restore --list` → `chmod 600` → nom unique `<ts>-<pid>`.
5. `prisma migrate deploy`.

**Contrôles de succès** : `IDENTITE_OK` ; dump pré-migration non vide, lisible,
mode **0600** (journalisé) ; `MIGRATION_OK (<n> tables avant)` ; code retour **0**.

**Comportements d'échec** : `2` usage / configuration · `3` identité SQL refusée
(**aucune** migration exécutée, **aucun** dump) · `4` sauvegarde préalable
impossible (migration **refusée**) · `5` migration échouée.

**Preuve (campagne)** : `job-migrate.txt` (dump pré-migration 178 731 o en 0600),
`job-migrate-base-test.txt`, `pile-neuve-migrate.txt` (base vierge : 0 table donc
pas de dump préalable, 68 migrations appliquées, `MIGRATION_OK`, 59 tables).

**Limite conservée** : le contrôle d'identité ouvre **sa propre** connexion puis se
déconnecte ; la garantie est la **cohérence de la cible configurée**, pas une
session unique (un bascule DNS entre le contrôle et la migration n'est pas
détectable).

### 5.2 Sauvegarde

**Préconditions** : `DATABASE_URL_OPS`, `BACKUP_HOST_DIR` valide (700),
`OPS_NETWORK`, et **présence** des deux répertoires de fichiers persistants —
`REQUIRE_VOLUME_MOUNTS=1` (défaut) impose en plus qu'ils soient des **points de
montage** : un volume absent = **erreur**, jamais une « sauvegarde complète » ; des
répertoires présents et **vides** = cas normal (aucune archive produite).

**Commande** :

```bash
./scripts/ops.sh backup
```

**Déroulé** (`deploy/scripts/backup.sh`) : conversion Prisma → outils PostgreSQL
explicite (`pg-conn.sh` ; option inconnue = **refus**) → `pg_dump -Fc` →
`pg_restore --list` → `chmod 600` → listing des fichiers → archive `tar -czf` à
**chemins relatifs** (`storage/…`, `public/branding/…`) → `tar -tzf` de contrôle →
`chmod 600` → manifeste **`SHA256SUMS-<ts>.txt`** (basenames) → `chmod 600`.

**Contrôles de succès** : `BACKUP_OK ts=<ts> db=<taille> fichiers=<n>` ; dump
non vide **et** lisible (`pg_restore --list`) ; archive lisible ; manifeste
imprimé ; tous les artefacts en **0600** ; noms uniques `<ts>-<pid>` (aucun
écrasement).

**Comportements d'échec** : échec bruyant, code retour **1**, sur tout problème
(`pg_dump`, archive vide, `tar` illisible, `chmod`, volume absent ou non monté,
fichier hors `/repo/apps/api/*`).

**Évolution E6** : les volumes `cdiali-storage` / `cdiali-branding` sont montés
**en lecture seule (`:ro`)** — le job ne lit que ces volumes et perd tout droit
d'écriture sur les données applicatives. Le contrôle `REQUIRE_VOLUME_MOUNTS`
(mountinfo) reste **satisfait** par un montage `:ro` (mesuré).

**Preuve (campagne)** : `job-backup.txt` (dump 178 814 o en 0600, 11 fichiers),
`backup-contenu-interne.txt` (TOC lisible — 421 entrées, `pg_dump` 16.16,
ownership `node/node` 1000:1000 capturé dans l'archive),
`backup-integrite-contenu-hote.txt` (**empreintes recalculées côté hôte** :
conforme).

### 5.3 Vérification d'intégrité

Le contrôle d'intégrité s'appuie sur **deux** référentiels, tous deux produits par
le job `backup` :

| Référentiel | Contenu | Contrôle |
|---|---|---|
| `SHA256SUMS-<ts>.txt` | empreinte SHA-256 par **basename** | `sha256sum -c SHA256SUMS-<ts>.txt` (depuis le dossier de sauvegarde) ; **recalculé côté hôte** dans la campagne → conforme |
| TOC du dump (`pg_restore --list`) | structure de l'archive base | lisible ; 421 entrées sur le dump de campagne ; base restaurable = structure conforme |
| `tar -tzf` de l'archive fichiers | chemins des fichiers persistants | chemins **relatifs**, préfixes `storage/` et `public/branding/` uniquement |
| `restore.sh` (contrôle interne) | manifeste **strict** | avant toute écriture DB : chaque fichier fourni doit avoir **sa** ligne exacte ; ligne manquante, empreinte incorrecte, manifeste mal formé, doublon ou basename non plat = **refus** (code `8`) |

**Point d'attention conservé** : le manifeste produit par `backup.sh` dans le
conteneur Linux est en **LF** et est accepté tel quel par `restore.sh`
(`RESTORE_OK` obtenu). Le cas « manifeste en CRLF » documenté au §6 du rapport du
24/10 concerne les **anciens** manifestes de VM : ils restent à normaliser avant
usage.

### 5.4 Restauration contrôlée

**Préconditions** : base cible **neuve** créée explicitement (jamais la base
live) ; `RESTORE_HOST_DIR` contenant le dump, l'archive (optionnelle) et le
manifeste ; un sous-dossier `target/` **vide** ; `RESTORE_MANIFEST`,
`DATABASE_URL_RESTORE`, `EXPECTED_DB_NAME_RESTORE`, `EXPECTED_DB_HOST/PORT`.

**Commande canonique** :

```bash
RESTORE_MANIFEST=/restore/SHA256SUMS-XXX.txt \
./scripts/ops.sh restore \
  /restore/db-XXX.dump ENV /restore/files-XXX.tar.gz /restore-out/target
```

> `ENV` (et non `-`) est le placeholder canonique : `docker compose run` interprète
> `-` comme un flag. L'URL cible passe par l'environnement ; **aucun secret dans
> les arguments visibles**.

**Déroulé** (`deploy/scripts/restore.sh`) :

1. **Manifeste strict** : format `<sha256>␠␠<basename>`, hexadécimal 64, basename
   plat, sans doublon, non vide ; puis **empreinte de chaque fichier fourni**
   recalculée — **tous ces contrôles précèdent toute écriture DB**.
2. **Archive bornée** : lisibilité gzip ; types d'entrées limités à **fichiers
   réguliers et répertoires** (liens symboliques, liens physiques, fichiers
   spéciaux = refus) ; chemins **relatifs** préfixés `storage/` ou
   `public/branding/` ; entrée absolue ou `..` = refus.
3. **Destination dédiée** : `/restore-out/target` doit être **vide** ; jamais `/`.
4. **Sauvegarde pré-restauration** : `pg_dump -Fc` de l'état courant → contrôle
   `pg_restore --list` → `chmod 600`.
5. **Restauration DB** : `pg_restore --exit-on-error --no-owner --no-privileges`.
6. **Restauration fichiers** : extraction `tar -xzf --no-same-owner`, puis —
   **depuis E6** — **normalisation explicite** :
   `chown -R 1000:1000` + dossiers **755** / fichiers **644**, avec contrôle de
   présence de `storage/` **et** `public/` ; paramètres `RESTORE_FILE_UID` /
   `RESTORE_FILE_GID` (défaut `1000`).
7. **Contrôle technique final** : compteurs de tables lus sur la base restaurée
   (lecture seule) — **ce n'est pas** un rapprochement financier.

**Pourquoi la normalisation E6 est indispensable** : le job s'exécute en root et
extrait avec `--no-same-owner` → les fichiers seraient `root:root` en **0600**
(`umask 077`), **incompatibles** avec l'API `1000:1000` (elle ne pourrait ni les
relire ni les réécrire après recopie). La normalisation produit exactement les
modes du contrat §3.4.

**Contrôles de succès** : `RESTORE_OK (restauration technique — rapprochement
financier manuel restant)` ; compteurs de tables restitués ; fichiers restaurés
en `1000:1000` / 644 ; dossiers en 755 ; `storage/` et `public/` présents.

**Comportements d'échec** : `2` usage / configuration · `3` base cible **non
vierge** (aucune suppression automatique) · `4` pré-restauration impossible ·
`5` restauration DB échouée (**aucun rollback automatique** : la base peut être
partielle, à inspecter) · `6` archive / fichiers (aucune écriture DB en cas de
refus d'archive) · `7` destination déjà occupée · `8` empreinte ou manifeste
incohérent · `9` cible inattendue · `0` succès.

**Preuve (campagne)** : `job-restore.txt` (`RESTORE_OK`) ;
`etat-pre-restauration.txt` (état destructif préparé : logo supprimé + marqueur
posé) ; `restore-permissions-et-application.txt` (logo restauré, marqueur disparu,
fichiers `1000:1000`/644, dossier `storage` et `public` présents) ;
`donnees-source-vs-restaure.txt` (source `code_diali` vs `code_diali_restore` :
59 tables, **mêmes compteurs**) ; `http-upload-branding.txt` (upload API **201**,
nouveau fichier écrit `1000:1000`/644) ; `http-tests-api-web.txt` (`/api/health`
200, `/api/brand` 200 avec le logo restauré, `/` `/shop` `/cgv` `/auth` 200, **0**
EROFS/EACCES/EPERM).

**Opération manuelle assumée** : la **recopie** des fichiers restaurés du staging
(`/restore-out/target`) vers les volumes applicatifs reste une opération
**manuelle** (le job ne monte pas les volumes de l'application → il ne peut pas
écraser l'app live). C'est une réserve ouverte (§8), pas un défaut du job.

## 6. Opérations automatiques vs opérations manuelles

| Opération | Automatique ? | Déclencheur | Contrôle de succès |
|---|---|---|---|
| Contrôle de configuration runtime (`preflight`) | **automatique** | chaque `docker compose up` / redéploiement | exit `0` ; sinon **aucun** service ne démarre |
| Initialisation des volumes (`volumes-init`) | **automatique** | chaque démarrage, avant l'API | `VOLUMES_INIT_OK` ; sinon l'API ne démarre pas |
| Démarrage API / Web | **automatique** | orchestrateur (Compose / Coolify) | conteneurs `healthy` ; `/api/health` 200 |
| Migration du schéma | **manuelle** | `./scripts/ops.sh migrate` | `MIGRATION_OK` |
| Création / promotion de l'administrateur | **manuelle** | `./scripts/ops.sh seed-admin -e … -e …` | `Admin ensured` |
| Contrôle des gates | **manuelle** | `./scripts/ops.sh check-gates [--first-boot]` | `CONFORME` (exit 0) |
| Moyens de paiement de test | **manuelle** | `./scripts/ops.sh seed-payments -e …` | seed limité à une base de test, opt-in strict |
| Sauvegarde | **manuelle** | `./scripts/ops.sh backup` | `BACKUP_OK` + manifeste recalculé |
| Vérification d'intégrité | **manuelle** | `sha256sum -c` + `pg_restore --list` + `tar -tzf` | empreintes conformes |
| Restauration (base + fichiers) | **manuelle** | `./scripts/ops.sh restore …` | `RESTORE_OK` + compteurs |
| **Recopie** staging → volumes applicatifs | **manuelle** (hors script) | opérateur | fichier `1000:1000`/644 dans les volumes |
| Rapprochement financier avant réouverture | **manuelle obligatoire** | opérateur | rapprochement documenté (hors périmètre du job) |

## 7. Preuves E1 → E6 — références exactes

Le **référentiel machine** des preuves (chemin absolu, taille, SHA-256, objet
prouvé) est [`docs/R7-PREUVES-E1-E6-INDEX.md`](R7-PREUVES-E1-E6-INDEX.md).
Emplacements (hors dépôt, **conservés**) :

| Étape | Emplacement | Volume |
|---|---|---|
| E1–E2 | `C:\Users\<user>\Documents\iCode-Host-C2.1-ASSAINI-20261121-preservation\` | 326 fichiers / 8 040 231 o (dont `PRES/` : rapport final + sidecar + `outillage-publie/` 10 fichiers) |
| E3–E4 | `%TEMP%\c21-e3-logs\` | 20 fichiers |
| E5 | `%TEMP%\c21-e5-logs\` | 25 fichiers |
| E6 | `%TEMP%\c21-e6\preuves\` (28) · `%TEMP%\c21-e6\checkpoint-A\` (8) · `%TEMP%\c21-e6-ops\` (21) | 57 fichiers |

### 7.1 Empreintes des livrables techniques de la campagne (inchangées par E7)

| Fichier | SHA-256 | État |
|---|---|---|
| `deploy/docker-compose.yml` | `A9E06DA26AD7D904727A42AE40A08CD5ED64DA099106C41C601AB95361770751` | E6 — **non commité** |
| `deploy/docker-compose.ops.yml` | `312C0A417020CF1FF344E4531C8EE096C4C3D7BBDA3FC0A692E3638CCB40674A` | E6 — **non commité** |
| `deploy/scripts/restore.sh` | `6666B692133B12958317D7BDC530C690C35BDDD7D2ABEB14AFD06C0B2A917975` | E6 — **non commité** |
| `deploy/scripts/volumes-init.sh` | `5988278A5BDB821B6F56E70AC468CC10BF40BEA18458B3AD031A755E5B5126D1` | E6 — **non commité** (nouveau fichier) |
| `…-preservation\PRES\RAPPORT-FINAL-C2.1-ASSAINISSEMENT.md` | `3C335C97A4237C5CF10A3E2A8D56656692E07B9295F17E147FE27FEE2F0655F7` | **immuable — inchangé** |
| `…-preservation\PRES\RAPPORT-FINAL-C2.1-ASSAINISSEMENT.md.sha256` | sidecar conforme (103 o) | **immuable — inchangé** |

### 7.2 Non-interférence (recontrôlée en E7, lecture seule)

| Cible | Résultat |
|---|---|
| `code-diali-test` | IDs de conteneurs, `CreatedAt` et volumes **strictement identiques** à la référence (checkpoint A) |
| DevNext (`iCode-Host-DevNext`) | HEAD `bd9ec0d3ba33d0600ded1a8a0019e6f1b1d2727a`, 82 entrées de statut — **inchangé** |
| Recovery (`iCode-Host-DevNext-recovery`) | 6 170 fichiers / 57 614 808 o — **inchangé** |
| Pile `c21-hardening-check` | api / web / db `healthy`, `preflight` et `volumes-init` `Exited (0)`, 3 volumes + réseau `_default` **préservés** |
| Pile `c21-hardening-e6-init` | arrêtée ; **3 volumes conservés** comme preuve (rien n'est supprimé) |

## 8. Réserves ouvertes / validations restantes

> Cette section est **volontairement visible et non résolue** : aucune de ces
> réserves n'est déclarée soldée par E7.

### 8.1 R1-A / E2 — autonomie et publication de l'outillage (inchangées)

- L'outillage publié dépend encore de **fichiers companions non publiés** et de
  **`C21_PRES_DIR`**.
- Les scripts ciblent une **instance détruite** : ils ne sont **ni autonomes, ni
  rejouables** en l'état.
- Les **29 fichiers** et **70 occurrences** de chemins personnels identifiés hors
  du dossier PRES **ne sont pas tous traités**.
- Les valeurs par défaut `INSTALL_ADMIN_EMAIL` et `INSTALL_PUBLIC_BASE_URL`
  **nécessitent encore un arbitrage** avant publication globale.
- **La validation E2 ne certifie donc ni l'autonomie ni la publication complète**
  de l'outillage.

### 8.2 R1 — credential de validation synthétique en clair (rapport final C2.1, §11)

Un credential **synthétique** en clair figure dans **4 scripts d'outillage** de la
préservation (`audit_public_runtime.py`, `validate_public_runtime.py`,
`run-real-install-final.sh`, `run-real-install-public-final.sh`). Sans impact sur
l'assainissement (l'instance qu'il authentifiait a été **détruite**), il **doit**
être substitué par une variable d'environnement **avant tout réemploi ou
publication** du dossier. → **Ouverte.**

### 8.3 E6 — validations restant à réaliser

- Le **`preflight` runtime** reste **root** dans le Compose runtime préexistant ;
  la chaîne Ops l'exécute en **UID 1000**. Le durcissement du preflight runtime
  lui-même n'est **pas** fait.
- Les scripts hôte **`ops.sh`**, **`preflight.sh`** et **`ops-live-check.sh`**
  n'ont **pas** été exécutés **intégralement** dans un environnement **Linux
  natif** : la campagne s'est déroulée sous Docker Desktop / Windows (Git Bash
  pour la seule validation syntaxique `bash -n`). La chaîne **conteneur** — objet
  d'E6 — a bien été exercée avec la commande exacte que `ops.sh` termine
  (`run --rm --no-deps`), et les gardes hôte ont été validées syntaxiquement.
- La **restauration des volumes** depuis le staging vers les volumes applicatifs
  reste une **opération manuelle documentée** (le job `restore` ne monte pas les
  volumes de l'application, par conception : il ne peut pas écraser l'app live).

### 8.4 Réserves documentaires propres à E7

- Les directories `%TEMP%\c21-e3-logs`, `%TEMP%\c21-e5-logs`, `%TEMP%\c21-e6`,
  `%TEMP%\c21-e6-ops` sont **volatiles** : leurs empreintes sont figées dans
  l'index, mais leur **archivage durable** dans le corpus de préservation relève
  d'un GO distinct.
- Le commentaire « **E3 — durcissement R7** » du `deploy/docker-compose.yml` affirme
  encore « le service tourne en root » : phrase **périmée depuis E4**. Le fichier
  étant de la configuration, il **n'a pas été modifié** en E7 ; le présent
  document fait foi (§2.1).
- Les plafonds `mem_limit` / `cpus` / `pids_limit` ont été calés sur une tuile
  **8 Go** (poste de recette) : ils doivent être **re-arbitrés** sur la cible de
  déploiement réelle.
- La sémantique Linux native des modes (`700` sur les dossiers hôte, `1000:1000`
  sur les volumes) n'a pas été rejouée sur un hôte Linux : le bind mount Windows
  ne persistant pas l'ownership POSIX, **toutes** les vérifications de propriété
  ont été faites **en conteneur**.
- Les autres réserves du rapport final C2.1 (**R2**, **R3**, **R4**, **R5**,
  **R6**, **R8**) sont **acceptées, bornées et sans impact** sur le résultat
  d'assainissement : voir §11 du rapport immuable. Elles ne sont ni masquées ni
  requalifiées ici.

### 8.5 Ce qui reste à valider avant toute production

1. Exécution **Linux native** de `ops.sh` / `preflight.sh` / `ops-live-check.sh`.
2. Rejeu de la chaîne `volumes-init` → `migrate` → `backup` → `restore` sur un
   hôte Linux avec des dossiers hôte en **700** et des volumes en **`1000:1000`**.
3. Arbitrage des **plafonds de ressources** sur la cible réelle.
4. Décision sur le **durcissement du `preflight` runtime** (actuellement root).
5. Arbitrage `INSTALL_ADMIN_EMAIL` / `INSTALL_PUBLIC_BASE_URL` + traitement des
   29 fichiers / 70 occurrences de chemins personnels (R1-A/E2) et substitution du
   credential synthétique (R1).
6. Copie vers un **stockage externe** des sauvegardes : toujours **non testée**.

## 9. Périmètre d'E7 et contrôle final

### 9.1 Ce qu'E7 ne fait pas (interdictions respectées)

- **Aucune** modification de code applicatif.
- **Aucune** modification de configuration Docker/Compose ni de script : les
  quatre fichiers E6 (`docker-compose.yml`, `docker-compose.ops.yml`,
  `restore.sh`, `volumes-init.sh`) sont **strictement inchangés** par E7, et
  leurs empreintes (§7.1) le prouvent.
- **Aucun** changement d'architecture ; **aucune** décision d'approbation
  ajoutée (`DECISIONS.md` n'est pas modifié : une décision n'est *APPROVED* que
  par le propriétaire).
- **Aucune** modification du rapport final C2.1 ni de son sidecar (hors dépôt,
  recalculés et conformes).
- **Aucun** commit, push, tag, remote ou publication GitHub.
- **Aucune** suppression, **aucun** nettoyage, **aucun** arrêt d'artefact
  préservé ; la pile `c21-hardening-check` et ses volumes sont intacts ; la pile
  `c21-hardening-e6-init` reste arrêtée avec ses volumes.
- **Aucune** intervention sur `code-diali-test`, DevNext, Recovery, VPS, Coolify
  de production ou tout autre environnement hors cible.
- **Aucun** job exécuté, **aucun** test relancé, **aucun** accès réseau.

### 9.2 Documents concernés par E7

| Document | Nature | Contenu |
|---|---|---|
| `docs/R7-CONSOLIDATION-C2.1-ASSAINI-20261123.md` | **créé** | le présent document (état initial, protections E3–E5, init E6, matrice des 7 jobs, procédures, auto/manual, preuves, réserves, contrôle final) |
| `docs/R7-PREUVES-E1-E6-INDEX.md` | **créé** | index centralisé des preuves E1–E6 : chemin absolu, taille, SHA-256, objet prouvé |
| `deploy/README.md` | **modifié** | renvois + §5 « Durcissement runtime et jobs Ops (R7) » + corrections de cohérence (chaîne de dépendances, montage `:ro` du backup, normalisation du restore, permissions des volumes) |
| `docs/README.md` | **modifié** | index documentaire : les deux documents ci-dessus |
| `docs/CHECKLIST-PRODUCTION.md` | **modifié** | section **B9** : contrôles R7 à exécuter sur la cible de production (cases **non cochées**) ; rappel du compte de migrations **courant** (68) sans réécrire les comptes historiques datés (66) |
| `HANDOVER.md` | **modifié** | entrée de continuité : état du dossier C2.1 / R7 et arrêt E7 |
| `PROJECT_STATUS.md` | **modifié** | entrée datée de continuité : état du dossier C2.1 / R7 (E1 → E6 validés, E7 documentaire) |

### 9.3 Contrôle final E7

| Contrôle | Résultat (2026-11-23) |
|---|---|
| HEAD | `ca5c6e33c327a93aff2780a80ddf0d0869cfb847` — **inchangé** |
| Branche | `main` |
| Remote / tag | **aucun** / **aucun** — aucune publication possible par le dépôt |
| Statut Git | 8 fichiers suivis modifiés = 5 **documentaires** (E7) + 3 artefacts E6 déjà présents ; 3 non suivis = `deploy/scripts/volumes-init.sh` (E6) + les 2 documents E7 |
| Diff cumulé (E6 + E7) | 8 fichiers suivis, **+423 / −4** lignes (E7 : `deploy/README.md` +124, checklist +49, HANDOVER +6, `docs/README.md` +2, PROJECT_STATUS +1) |
| **Code applicatif** | **aucune** modification |
| **Configuration / scripts** | **aucune** modification par E7 : les 4 empreintes E6 sont recalculées et **identiques** (`A9E06DA2…`, `312C0A41…`, `6666B692…`, `5988278A…`) |
| Rapport final C2.1 + sidecar | **inchangés** ; sidecar **conforme** (`3c335c97…f0655f7`) |
| Corpus de préservation (326 f.) | **inchangé** |
| `code-diali-test` | **intact** (web/db `Up`, api `healthy`) |
| Pile `c21-hardening-check` | api / web / db `healthy`, `preflight` + `volumes-init` `Exited (0)` — **préservée** |
| Pile `c21-hardening-e6-init` | arrêtée, **3 volumes conservés** — **préservée** |
| Commit / push / tag / nettoyage | **aucun** |

### 9.4 Empreintes des livrables documentaires E7

| Document | Nature | Taille | SHA-256 |
|---|---|---:|---|
| `docs/R7-CONSOLIDATION-C2.1-ASSAINI-20261123.md` | créé | 46 259 o / 707 lignes | *empreinte propre : reportée dans le rapport de clôture E7 (un fichier ne peut contenir son propre SHA-256)* |
| `docs/R7-PREUVES-E1-E6-INDEX.md` | créé | 25 328 o | `FB79CE2CD59BB017B3894C1E77E56ACE9CFD510D836AFD2732F2436705A91A3D` |
| `deploy/README.md` | modifié | 47 691 o | `215D7487F31156A3DE4838CA2D09E1BD7C0F66CBA5499C1C318BC33C1F5E3D95` |
| `docs/README.md` | modifié | 1 641 o | `BA1B1FC68E02DD06DD80F21B2CEA5A09DB01CD4DE3DF817D4D6A716CF0A365D0` |
| `docs/CHECKLIST-PRODUCTION.md` | modifié | 32 763 o | `80760F94EA936CFF6773A06BDBC6F01F68B3DE45F8D203D5FCCD290C01856BF0` |
| `HANDOVER.md` | modifié | 91 156 o | `3429A7B379429AFBFC82E909D7E0B480C44BECCDDDB7C5941DB12C556CCDB08B` |
| `PROJECT_STATUS.md` | modifié | 108 189 o | `34EC9791D850A7DD0702CCE3DE2E722C24C7074D7D9BCD47407422FD858E96AD` |

### 9.5 Arrêt

**E7 est clos.** Aucun commit, push, tag, publication, nettoyage, arrêt d'artefact
ni déploiement n'ont été engagés ; aucune validation Linux native n'a été
lancée. La suite — validation Linux native, archivage durable des preuves
volatiles, arbitrage des réserves §8, commit éventuel — **exige un GO distinct**.










