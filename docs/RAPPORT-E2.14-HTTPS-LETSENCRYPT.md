# RAPPORT E2.14 — ACTIVATION HTTPS LET'S ENCRYPT + FIX MIXED-CONTENT + VALIDATION ADMIN

| | |
|---|---|
| **Date** | 2026-11-07 |
| **Périmètre** | VPS de test `203.0.113.22` uniquement — aucune intervention production |
| **Domaine** | `test.example.invalid` (A → 203.0.113.22, AAAA absent publiquement) |
| **Email ACME** | `developer@example.invalid` |
| **Git PC avant/après** | `feat/v1-phase1-paiements` @ `bd9ec0d3ba33d0600ded1a8a0019e6f1b1d2727a` — **identiques** (aucun commit, stash@{0} intact) |

## 1. Actions réellement exécutées

### Étape A — Sauvegarde et précontrôles ✔
- DNS : A correct (résolveur local **et** 1.1.1.1), **AAAA absent publiquement** (le AAAA `64:ff9b::…` observé ponctuellement est un artefact DNS64 du résolveur local du PC — non publié).
- Conteneurs au départ : web/api/db Up (api, db healthy) · ports **80/443 libres** · réseau `code-diali-test-vps_default` identifié · `/opt/code-diali/proxy` inexistant (aucune config écrasée).
- **Sauvegarde PostgreSQL pré-changement** : `/opt/code-diali/backups/pre-e214.sql` (145 676 o, SHA256 `641e091e2bb41e3d13e6bfbf01855dd42279d966bedf90d945141991066f46a8`) — base jamais modifiée.
- Images relevées pour rollback · V5 active (2 entrées cron, log alimenté).

### Étape B — Analyse `NEXT_PUBLIC_API_URL` ✔
- `apps/web/src/lib/api.ts` : authentification **100 % chemins relatifs** (`fetch('/api/…')`) — indépendante de la variable.
- `brand-provider.tsx:54` et `brand-palette.ts:64` : `process.env.NEXT_PUBLIC_API_URL || fallback` — **inliné au build** (ARG `web.Dockerfile:29`) ; le build VPS contenait `http://203.0.113.22:3111` → **mixed content sous HTTPS prouvé** → rebuild requis.
- `API_UPSTREAM=http://api:3001` (inter-conteneurs) : inchangé, image API non reconstruite.

### Étape C — Proxy Caddy dédié ✔ (fichiers créés sur le VPS : `/opt/code-diali/proxy/`)
- **Caddyfile** : site `test.example.invalid`, email ACME, `handle /api/* → reverse_proxy api:3001`, `handle → reverse_proxy web:3000` (redirection HTTP→HTTPS automatique Caddy).
- **docker-compose.yml** : `caddy:2-alpine`, `restart: unless-stopped`, ports **80:80 / 443:443 (+443/udp)**, volumes nommés `caddy_data`/`caddy_config` (persistance certificats), réseau **externe `code-diali-test-vps_default`** — proxy indépendant du cycle de vie applicatif.
- PostgreSQL **jamais ré-exposé** (aucun port publié).

### Étape D — Déploiement ✔
- Caddy démarré seul en premier (`up -d`) — **certificat Let's Encrypt obtenu automatiquement** (preuve : handshakes TLS 1.3 réels avec SNI `test.example.invalid` dans les logs, puis vérification openssl).
- **Rebuild Web** : `NEXT_PUBLIC_API_URL=https://test.example.invalid/api` dans `deploy/.env` (1 ligne, sed) → `docker compose build web` → **recréation du seul conteneur web** (`up -d --no-deps web`) — API/DB non recréés, aucun volume touché. Tag rollback `pre-e214-backup` créé.
- **Vérification bundle** : `http://203.0.113.22:3111` → **0 occurrence** dans `.next` ; `https://test.example.invalid/api` présent (chunks client) → **mixed content éliminé**.


## 2. Certificat
- **Issuer** : `C=US, O=Let's Encrypt, CN=YE2` ✔ — **Expire** : `05/02/2027 09:44:56 GMT` (renouvellement auto Caddy ~30 j avant)
- Chaîne validée par les clients HTTPS du PC (aucune exception certificat nécessaire).

## 3. Tests (Étapes E + F)

| Test | Résultat |
|---|---|
| `http://test.example.invalid/` → redirection | **PASS — 308 vers https://** |
| `https://test.example.invalid/` | **PASS — 200** (20 220 o) |
| `/cgv` | **PASS — 200** |
| `/api/health` | **PASS — 200** `{"status":"ok","database":"ok"}` |
| `/api/brand` | **PASS — 200** |
| Certificat TLS valide, Let's Encrypt | **PASS** |
| Avertissement TLS navigateur | **NON TESTÉ en navigateur réel** (chaîne validée programmatiquement) |
| Login ADMIN (`POST /api/auth/login`) | **PASS — 201** |
| Cookie `ihp_refresh` | **PASS — `HttpOnly; Secure; SameSite=Lax; Max-Age=2592000` émis via HTTPS** (valeur jamais enregistrée) |
| `POST /api/auth/refresh` (cookie jar) | **PASS — 201** |
| Rotation du refresh token | **PASS — nouveau Set-Cookie `ihp_refresh` + nouveau token** |
| `/manager` avec token | **PASS — 200** |
| Mixed content (appels navigateur) | **PASS — éliminé** (bundle vérifié) |
| V5 surveillance | **PASS — active** (cron 2 entrées, `surveillance.log` 49,6 Ko à jour) |
| **Navigateur réel (login + session persistante)** | **NON TESTÉ — simulation cookie-jar HTTP uniquement** (Invoke-WebRequest respecte Secure/HttpOnly). La confirmation visuelle finale revient au propriétaire |

### Étape F — Non-régression ✔
- API **healthy** · DB **healthy** · **1 User (ADMIN actif)** · **59 tables / 68 migrations préservées** · volumes intacts (aucun `down -v`).
- `AuditLog` VPS = **14** (audits des opérations réelles du VPS). **Nuance honnête** : les « 5 audits de référence Phase 1B » n'existent que sur la base PC — la base VPS est née le 06/11 ; rien à altérer ici.
- **Restart Caddy** : 6 s d'interruption, **certificat conservé** (re-vérifié après restart), API/Web/DB non affectés.

## 4. Fichiers créés / modifiés
| Emplacement | Fichier | Nature |
|---|---|---|
| VPS | `/opt/code-diali/proxy/Caddyfile` | créé |
| VPS | `/opt/code-diali/proxy/docker-compose.yml` | créé |
| VPS | `/opt/code-diali/deploy/.env` | 1 ligne modifiée (`NEXT_PUBLIC_API_URL`) — secrets jamais affichés |
| VPS | volumes `code-diali-test-proxy_caddy_data/_config` | créés (certificats) |
| VPS | image `code-diali-test-vps-web:latest` | rebuildée (tag rollback `pre-e214-backup`) |
| PC | `docs/RAPPORT-E2.14-HTTPS-LETSENCRYPT.md` | créé (ce rapport) |
| **PC** | **code source** | **aucune modification** |

## 5. Anomalies et limites
1. **/manager en navigateur réel : à confirmer par le propriétaire** (simulation HTTP équivalente PASS).
2. Warnings Caddy « aborting with incomplete response » = **scanners Internet** sondant le nouveau serveur HTTPS (paths `.svn`, `id_ed25519`, `backup.sql`… servis par le Web, aucune ressource réelle exposée). Bénin ; rate-limit possible plus tard.
3. La redirection 308 couvre tout le trafic 80 → HTTPS ; l'accès direct HTTP `:3112` reste disponible en parallèle (labo ; à fermer avant production si souhaité — décision propriétaire).
4. Certificat limité à `test.example.invalid` (SAN vérifié).

## 6. Rollback (commandes exactes, jamais exécutées)
```bash
docker compose -f /opt/code-diali/proxy/docker-compose.yml down
docker tag code-diali-test-vps-web:pre-e214-backup code-diali-test-vps-web:latest
cd /opt/code-diali/deploy && docker compose --env-file .env -f docker-compose.yml -f docker-compose.lan.yml up -d --no-deps web
rm -rf /opt/code-diali/proxy
# vérifier : http://203.0.113.22:3112 + :3111/api/health + V5
```
Aucun volume de données n'est supprimé par ces commandes.

## 7. Conformité aux interdictions
✔ Production jamais contactée · ✔ DNS Cloudflare jamais modifié (le DNS A était déjà en place) · ✔ aucun CNAME/sous-domaine gratuit touché · ✔ PostgreSQL jamais exposé ni modifié (backup pré-op conservé) · ✔ compte ADMIN jamais réinitialisé (login 201 = intégrité prouvée) · ✔ aucun secret affiché · ✔ aucun `down -v` · ✔ aucun commit/push · ✔ code métier jamais modifié.

## 8. Verdict
**HTTPS LET'S ENCRYPT OPÉRATIONNEL ET VALIDÉ** — `https://test.example.invalid` sert Web + API avec certificat valide (expire 05/02/2027) ; le défaut de session d'E2.12 (cookie `Secure` rejeté en HTTP) est **résolu par architecture** (HTTPS réel, zéro contournement applicatif) ; mixed-content éliminé ; persistance du certificat après restart prouvée.

**Reste au propriétaire** : connexion manuelle en navigateur (`https://test.example.invalid/auth` → `/manager`) pour la confirmation visuelle finale.

*Stack laissée opérationnelle : proxy (80/443) + web + api + db.*
