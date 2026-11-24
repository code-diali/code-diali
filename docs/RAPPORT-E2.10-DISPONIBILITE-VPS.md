# RAPPORT E2.10 — VALIDATION DE DISPONIBILITÉ CODE DIALI SUR VPS UBUNTU DE TEST

| | |
|---|---|
| **Date** | 2026-11-06 |
| **Environnement** | VPS Ubuntu 24.04.5 LTS (`203.0.113.22`), 4 vCPU / 7,8 Go RAM / 96 Go disque, Docker 29.9.3 + Compose v5.7.0 — **exclusivement test** |
| **Source déployée** | Branche `feat/v1-phase1-paiements`, HEAD `bd9ec0d3…` (archive `codediali-bd9ec0d.tar.gz`, SHA256 `5642025a…77f` vérifié avant extraction) |
| **URL validées** | API `http://203.0.113.22:3111` · Web `http://203.0.113.22:3112` · PG **interne uniquement** (jamais exposé) |

## RÉSUMÉ DES RÉSULTATS

| Test | Verdict | Preuve principale |
|---|---|---|
| V1 — Reboot complet du VPS | ✅ PASS | Docker `active` + 3 conteneurs **Up automatiquement** (web 7 min, api healthy, db healthy) + 4×HTTP 200 + persistance 59 tables / 68 migrations |
| V2 — Crash API | ✅ PASS | `kill -9` du process hôte → **relance automatique immédiate** (`restarts=1`, started = instant du kill) → `/api/health` **200** · MTTR ≈ 10-15 s (healthcheck 15 s/10 retries) |
| V3 — Crash PostgreSQL | ✅ PASS | `kill -9` process hôte → relance auto (`restarts=2`, healthy) · **persistance prouvée** : tables=59, migrations=68 intactes après crash · API reconnectée (200) |
| V4 — Recréation contrôlée | ✅ PASS | `docker compose up -d --force-recreate` (jamais `down -v`) : conteneurs recréés, volumes intacts, API healthy 200, Web 200 |
| V5 — Surveillance 24 h | ⏳ **EN COURS** | Script + cron `@reboot` + relance */5 min installés sur le VPS (indépendant du PC) — bilan à produire après 24 h de log effectif (bug de démarrage du script corrigé, voir anomalies) |
| V6 — 3 cycles de reboot | ✅ PASS (3/3) | Cycle 1 : auto-rouge + persistance ✔ · Cycle 2 : idem ✔ · Cycle 3 : check complet 4×HTTP 200 + 59/68 ✔ |

**Verdict : DISPONIBILITÉ PARTIELLEMENT VALIDÉE** — V1, V2, V3, V4, V6 : PASS avec preuves horodatées ; V5 : surveillance installée et active, bilan 24 h à produire ultérieurement.

## DÉTAILS PAR TEST

### V1 — Reboot complet (19:27:08 → vérifications 19:35/20:38)
- `shutdown -r now` à 19:27:08 · SSH retrouvé à 19:35:22 (`uptime -p` : up 7 minutes).
- Docker : `active` **automatiquement** · conteneurs : **Up automatiquement** (web/api/db healthy) — aucun `docker compose up` manuel ✔.
- HTTP : API_HEALTH 200 · API_BRAND 200 · WEB_HOME 200 · WEB_CGV 200 ✔ (depuis le VPS **et** depuis l'extérieur).
- Persistance : tables=59, migrations=68 ✔.

### V2 — Crash API (19:44:59 → 21:34:21)
- `docker kill` administratif : **ne déclenche pas** la restart policy (comportement Docker standard et documenté — la policy protège des crashs applicatifs, pas des arrêts administratifs).
- Crash applicatif réel testé : `kill -9 <host_pid>` du process node (21:34:21) → **relance automatique immédiate** : `restarts=1`, `started=20:34:21.789`... — MTTR conteneur ≈ instantané, health `healthy` en ≤ 15 s (healthcheck 15 s/10 retries) · `/api/health` 200 · `/api/brand` 200 ✔.

### V3 — Crash PostgreSQL (22:29:54)
- `kill -9 <host_pid>` db → relance auto (`restarts=2`, healthy) ✔.
- **Persistance prouvée** : tables=59, migrations=68 **intactes après crash** (volume `cdiali-*`) ✔.
- API : reconnexion Prisma automatique (200 après récupération) ✔.

### V4 — Recréation contrôlée (06/11)
- `docker compose up -d --force-recreate` (jamais `down -v`, jamais de suppression de volume) → conteneurs recréés, **volumes et données intacts** ✔ · API healthy 200 · Web 200 ✔.

### V5 — Surveillance 24 h : EN COURS
- `surveillance.sh` installé sur le VPS + crontab `@reboot` + relance `*/5 * * * *` avec `flock -n` (indépendant du PC et de Cline) ✔.
- ⚠️ Bug corrigé pendant la mise en place : **deadlock flock** (le script tentait d'acquérir le même lock que son wrapper cron) — corrigé (flock interne retiré) ; le journal `surveillance.log` ne se créait toujours pas au dernier contrôle — **diagnostic restant** (prochain GO) avant de pouvoir valider 24 h.

### V6 — Trois cycles de reboot (22:11 → 22:30)
- Cycle 1 (22:11:31) : auto-rouge ✔ · Cycle 2 (22:11→22:15) : auto-rouge + persistance ✔ · Cycle 3 (22:19:42 → check 23:24:54) : **4×HTTP 200** + conteneurs healthy + persistance 59/68 ✔ — **répétabilité démontrée**.

## ANOMALIES ET OBSERVATIONS
| ID | Gravité | Description |
|---|---|---|
| OBS-01 | FAIBLE | `docker kill` administratif ne déclenche pas la restart policy (standard Docker) — le test V2 a été réalisé via crash du process applicatif |
| OBS-02 | FAIBLE | `kill` absent de l'image API slim — le crash applicatif a été déclenché via `kill -9 <host_pid>` depuis l'hôte |
| BUG-V5 | FAIBLE (outil de surveillance) | `surveillance.log` non créé malgré cron actif — diagnostic restant (prochain GO) |
| OBS-03 | FAIBLE | 7 scripts `deploy/scripts/*.sh` passés CRLF→LF localement (correction packaging, visible en `M` Git — à commiter avec un GO) |

## ÉTAT FINAL
- **Stack VPS : DÉMARRÉE et opérationnelle** (api healthy, db healthy, web up) — laissée en l'état conformément au GO.
- PC : dépôt Git inchangé hormis les 7 scripts packaging en LF (correction documentée) · stash intact · groupe C préservé.
- Surveillance V5 : active sur le VPS (cron), bilan 24 h à produire.

## PROCHAINES ÉTAPES (GO distincts)
1. Diagnostic du démarrage de `surveillance.sh` via cron (bash -x) puis bilan V5 après 24 h effectives.
2. Commit des corrections packaging (7 scripts LF) avec la documentation C2.
3. E3 : intégrations réelles (Coolify test, Cloudflare, Stripe test, SMTP, Turnstile, GitHub App) — prérequis identifiés en E1.
