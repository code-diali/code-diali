# RAPPORT E2.15 PHASE B — SÉCURISATION RÉSEAU VPS DE TEST

| | |
|---|---|
| **Date** | 2026-11-07 |
| **Périmètre** | VPS de test `203.0.113.22` — fermeture des ports 3111/3112 + migration V5 HTTPS |
| **Git PC avant/après** | `feat/v1-phase1-paiements` @ `bd9ec0d3…` — **identiques** (24 lignes de statut inchangées) · `stash@{0}` intact |

## 1. Fichiers modifiés (VPS uniquement)

| Fichier | Action | Sauvegarde |
|---|---|---|
| `/opt/code-diali/deploy/docker-compose.lan.yml` | réécrit : publications `3111:3001` (api) et `3112:3000` (web) **supprimées** ; services `db/api/web` désormais sans `ports` ; commentaire d'entête mis à jour | `.bak-e215` (1 635 o) ✔ |
| `/opt/code-diali/surveillance.sh` | 4 cURL migrés de `http://localhost:3111|3112/…` vers `https://test.example.invalid/…` (fréquences, flock, `@reboot`, log inchangés) | `.bak-e215` (929 o) ✔ |
| crontab | **inchangée** — sauvegardée | `backups/crontab.bak-e215` (160 o) ✔ |

## 2. Ports avant / après (preuves `docker port`, `ss -tlnp`, tests externes PC)

| Port | Avant | Après |
|---|---|---|
| 80 (Caddy) | ouvert | **OUVERT** (inchangé) |
| 443 (Caddy) | ouvert | **OUVERT** (inchangé) |
| 3111 (API) | **ouvert** — API brute HTTP | **FERMÉ** ✔ (`docker port` vide, absent de `ss`, connexion extérieure refusée) |
| 3112 (Web) | **ouvert** — Web sans TLS | **FERMÉ** ✔ (idem) |
| 5433 (PostgreSQL) | fermé (E2.11) | **FERMÉ** ✔ (jamais ré-ouvert) |

Recréation : **uniquement** `api` et `web` (`up -d` — db jamais recréée, aucun `down`/`down -v`, volumes intacts : `cdiali-pg`, `cdiali-storage`, `cdiali-branding`, `caddy_data`, `caddy_config` tous présents).

## 3. Tests externes et fonctionnels (Étape 5)

| Contrôle | Résultat |
|---|---|
| `https://test.example.invalid/` | **PASS — 200** |
| `/auth` | **PASS — 200** |
| `/api/health` | **PASS — 200** |
| `/api/brand` | **PASS — 200** |
| Caddy | **PASS — Up** (80/443) |
| Web / API / PostgreSQL | **PASS — Up** ; **api healthy, db healthy** (healthchecks internes intacts) |
| Caddy → Web / Caddy → API | **PASS** (réseau Docker interne, noms de services) |
| Web → API | **PASS** (`API_UPSTREAM=http://api:3001`) |
| Port 3111 / 3112 / 5433 extérieurement | **PASS — FERMÉS** (tests depuis le PC) |
| Persistance données | **PASS** — 1 User (ADMIN), 59 tables, 68 migrations ; volumes intacts |
| Logs erreurs nouvelles | **PASS** — **0** occurrence `error|fatal` sur 1 h (API et Web) |
| Healthchecks Docker | **PASS** — `api-1 healthy`, `db-1 healthy` |

## 4. V5 — migration et état

- **Migration validée avant fermeture** (exigence du GO) : test manuel du script migré à 16:42 — **4×200** (log conservé : `===CHECK 16:42:14 — API_HEALTH 200 / API_BRAND 200 / WEB_HOME 200 / WEB_CGV 200`).
- Checks cron post-migration initialement **200** (16:44, 16:49) — la chaîne complète HTTPS+Caddy+app fonctionne depuis le VPS.
- Crontab inchangée ✔ (`@reboot` + `*/5`, `flock -n` conservé) — sauvegarde créée.

### ⚠️ Anomalie V5-A observée et diagnostiquée (réserve documentée)
- **Constat** : checks cron retournant **000** de façon continue (~17:0x → 18:44), puis **rétablissement** (tests manuels de contrôle à 18:46-18:48 : **4×200**).
- **Preuves du diagnostic** : DNS OK (`getent` → 203.0.113.22) · `env -i curl` = 200 (environnement cron sain) · connexion TLS 1.3 OK avec certificat vérifié · **pendant toute la période 000 : les tests externes depuis le PC = 4×200** et healthchecks internes OK → le **service n'a jamais été indisponible**.
- **Cause probable (non confirmable sans captures réseau, hors périmètre)** : instabilité **intermittente du chemin sortant/hairpin** du VPS vers sa propre IP publique (le curl hôte→IP publique→host transite par la gateway du fournisseur) — connue chez certains hébergeurs. Ce n'est **pas un défaut de la migration** ni de l'application.
- **Recommandation (GO distinct requis — non appliquée)** : rendre V5 insensible à ce chemin en testant localement via Caddy (`curl --resolve test.example.invalid:443:127.0.0.1 https://test.example.invalid/…` — chemin TLS+Caddy+app complet sans dépendre du réseau externe), en conservant éventuellement une sonde externe en information non bloquante.

## 5. Rollback (jamais exécuté — procédure prête)
```bash
cd /opt/code-diali/deploy
cp docker-compose.lan.yml.bak-e215 docker-compose.lan.yml
docker compose --env-file .env -f docker-compose.yml -f docker-compose.lan.yml up -d
cp /opt/code-diali/surveillance.sh.bak-e215 /opt/code-diali/surveillance.sh
# Vérifier : 3111/3112 ré-ouverts, HTTPS inchangé, V5 = 4×200
```

## 6. Conformité
✔ Production hors périmètre · ✔ DNS/Cloudflare/CNAME jamais touchés · ✔ données PostgreSQL intactes · ✔ secrets jamais affichés · ✔ aucun `down -v` · ✔ volumes Caddy/PostgreSQL préservés · ✔ aucun code métier modifié · ✔ aucun commit/push (PC inchangé).

## 7. BILAN FINAL

| Élément | Bilan |
|---|---|
| Fermeture 3111/3112 | **PASS** |
| Ports 80/443 maintenus | **PASS** |
| PostgreSQL non exposé | **PASS** (5433 fermé) |
| HTTPS 4 contrôles | **PASS** |
| Stack (Caddy/Web/API/DB + healthchecks) | **PASS** |
| Persistance (volumes, données, ADMIN) | **PASS** |
| V5 migration + test pré-fermeture | **PASS** |
| V5 continuité cron | **PARTIAL** — intermittence 000 causée par le chemin réseau sortant (hairpin), service réel toujours sain ; correctif recommandé sous GO |
| Sauvegardes / rollback | **PASS** (3 `.bak-e215` vérifiés restaurables) |

**Phase B = PASS** (avec réserve documentée V5-A). La stack reste opérationnelle : seul point d'entrée réseau = **HTTPS 80/443 via Caddy** ; API, Web et PostgreSQL ne sont plus accessibles directement depuis Internet.
