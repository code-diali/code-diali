# RAPPORT — Test de restauration PostgreSQL du backup CODE DIALI (2026-10-24)

> **Portée du test :** restauration du dump PostgreSQL applicatif contenu dans
> `BACKUP-CODE-DIALI-20261023-004050`, exécutée en **environnement isolé** sur la VM de test
> `ubuntu-22-app` (192.0.2.25), le **24/10/2026**. Ce rapport met à jour le statut porté par
> `RESTAURER.md` §Statut et `RAPPORT-SAUVEGARDE.md` §7 (fichiers du backup, volontairement
> **non modifiés** — le backup reste la preuve figée à date ; la mise à jour de statut vit ici).

## 0. Ce qui est prouvé / non prouvé (distinctions obligatoires)

| Niveau | Statut au 24/10/2026 |
|---|---|
| 1. **Intégrité du fichier de sauvegarde** | **PROUVÉ** (manifeste 1278/1278 OK, hash du dump = manifeste VM, signature `PGDMP`, bundle « complete history » — voir Phase 2 de l'audit 23/10 ; confirmé par `VERIFICATIONS.txt` du backup : **5/5 contrôles croisés OK, total 7/7**, relu directement dans le fichier original le 24/10) |
| 2. **Restauration et validation de la base PostgreSQL** | **PROUVÉ** (ce rapport : `RESTORE_EXIT=0`, validations §3) |
| 3. **Restauration complète de l'application** (stack app/panel/proxy/secrets/volumes) | **NON TESTÉ** — reste à exécuter en environnement isolé dédié |
| 4. **Déchiffrement applicatif** (`ENCRYPTION_KEY` de la même époque) | **NON VÉRIFIÉ** — aucune donnée chiffrée n'a été lue/validée dans la base restaurée |

Réserves conservées : base restaurée quasi vide (préprod sans trafic) → pas de scénario volumétrique ;
volumes fichiers (vides) non exercés ; restauration **jamais** exécutée sur une cible de production.

## 1. Références

- Commit de référence : `064a9a1af1b8f1f838ab5ff30ed04b4ce8191148` (tag `reference-064a9a1-20261023`).
- Dump : `vm/db/db-20261023T011224Z-1.dump` (179 744 o), **SHA-256 `a603a45f08753baf2702f70bbd26bcfba3d872d19be7826fd26c23b5bf654770`**
  vérifié côté PC (23/10) **et** côté VM après transfert `scp` (24/10).
- Source d'origine : conteneur `db-plchapp08…20261022T223500`, volume `plchapp08000000000000000_cdiali-pg`, base `code_diali`, PostgreSQL **16.15** (Debian pgdg12).
- Le rattachement du dump au volume source repose sur les **métadonnées du backup** et les noms de conteneurs observés ; **aucune comparaison donnée-à-donnée** avec la base de préproduction vivante n'a été effectuée (hors périmètre). L'identité du contenu n'est donc pas démontrée par confrontation directe des deux bases.

## 2. Méthode (isolation stricte)

- Conteneur temporaire **`cdiali-restore-check`** : image `postgres:16-alpine`, **volume neuf**
  `cdiali-restore-check-data`, **réseau dédié** `restore-check-net`, publication **`127.0.0.1:5434:5432`** (locale uniquement).
- Mot de passe PG généré à la volée sur la VM (jamais affiché, jamais journalisé, jamais persisté) ;
  `pg_restore`/`psql` opèrent via le socket interne du conteneur.
- Aucune réutilisation des volumes existants ; le stack préprod (`code-diali`, Coolify, proxys)
  n'a été ni arrêtée ni modifiée.
- Restauration : `pg_restore -U restore_check -d code_diali --no-owner --no-privileges --exit-on-error` →
  **`RESTORE_EXIT=0`, zéro erreur** (un premier essai a percuté la fenêtre normale de redémarrage
  d'`initdb` du premier boot ; reprise après double `pg_isready` concordant avec les logs — aucun effet de bord).

## 3. Résultats de validation (comparés au contenu réel du dump)

| Contrôle | Résultat |
|---|---|
| Version cible | **PostgreSQL 16.15** (Alpine) = même version que le serveur source (16.15 Debian) |
| Tables | **59/59** restaurées ; TOC du dump : 118 entrées `TABLE` = 59 définitions + 59 `TABLE DATA` (cohérence exacte) |
| TOC total | **432 lignes** = déclaration exacte du backup (`RAPPORT-SAUVEGARDE.md` §1) |
| Contraintes | 59 PRIMARY KEY, 74 FOREIGN KEY, 412 CHECK restaurées |
| Séquences / extensions | 0 séquences (IDs textuels Prisma — normal) ; 0 extension hors `plpgsql` (conforme : aucune dans les migrations) |
| `_prisma_migrations` | **66** = les 66 migrations du dépôt au commit de référence (cohérence code↔données) |
| Données | `User`=1 (admin seed ADR-017), `AuditLog`=59, `RefreshToken`=4, `PasswordResetToken`=5, singletons `BillingSetting`/`BrandConfig`/`PaymentSettings`=1 ; **toutes les tables métier = 0 ligne** (légitime : dump d'une préprod sans trafic) |

## 4. Non-régression (preuves avant/après sur la VM)

| Élément | Avant | Après |
|---|---|---|
| Conteneurs | 9 | 10 (+ `cdiali-restore-check`) — aucun autre changement |
| Volumes | 9 | 10 (+ `cdiali-restore-check-data`) — volumes préprod intacts |
| Réseaux | 7 | 8 (+ `restore-check-net`) |
| Ports hôtes | 80, 443, 8080, 8000, 6001-6002, 3212, 3443 | identiques + `127.0.0.1:5434` (local seul) |
| Préprod | API et DB : healthy ; Web : Up, sans healthcheck configuré | **HTTP 3212 = 200, HTTPS 3443 = 200** après le test |

## 5. Artefacts et ressources conservées (NON démontées — en attente de décision)

- Conteneur `cdiali-restore-check`, volume `cdiali-restore-check-data`, réseau `restore-check-net` (VM 192.0.2.25).
- `/tmp/db-20261023T011224Z-1.dump` (hash vérifié) et `/tmp/validate-restore.sh` sur la VM.
- Toute suppression nécessite une autorisation distincte.

## 6. Limites et suites

1. **Déchiffrement applicatif non vérifié** : tester la lisibilité des champs chiffrés de la base
   restaurée avec la `ENCRYPTION_KEY` de la même époque (dans l'archive SECRETS du backup) — étape distincte.
2. **Restauration applicative complète non testée** : stack app (`deploy/docker-compose.yml`),
   panel Coolify (dump `coolify-db`), proxy/Caddy (certs), secrets (`deploy/.env`) — plan dans `RESTAURER.md` §3.
3. **Manifeste du backup en CRLF** : `sha256sum -c` tel que documenté (`RESTAURER.md` §3 étape 1) échoue
   en Git-bash/Linux (fins de ligne Windows) ; les empreintes sont néanmoins toutes validées par comparaison
   PowerShell. La procédure de vérification doit être ajustée lors de la prochaine mise à jour du backup.
4. Scénarios volumétriques et de trafic non couverts (base quasi vide).

## 7. Reprise technique (coordonnées)

- VM : `ubuntu-22-app` (192.0.2.25) — conteneur `cdiali-restore-check`, base `code_diali`,
  utilisateur `restore_check`, accès local `127.0.0.1:5434` (publication du conteneur).
- Démontage (sur autorisation) : `docker rm -f cdiali-restore-check && docker volume rm cdiali-restore-check-data && docker network rm restore-check-net` + purge `/tmp/`.
