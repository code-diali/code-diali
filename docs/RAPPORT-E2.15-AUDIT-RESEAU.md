# RAPPORT E2.15 — AUDIT RÉSEAU VPS DE TEST (PHASE A — LECTURE SEULE)

| | |
|---|---|
| **Date** | 2026-11-07 |
| **Périmètre** | VPS de test `203.0.113.22` uniquement — lecture seule, aucune modification |
| **Git PC avant/après** | `feat/v1-phase1-paiements` @ `bd9ec0d3…` — identiques · stash@{0} intact |

## 1. État des ports avant correction (preuves `ss -tlnp` + `docker port`)

| Port | Écoute réelle | Propriétaire | Publication Docker | Internet | Risque |
|---|---|---|---|---|---|
| **80** | 0.0.0.0 + [::] | `code-diali-test-proxy` (Caddy) | `80:80` (proxy compose) | **OUVERT** (308 → HTTPS) | FAIBLE — nécessaire (ACME + redirection) |
| **443** | 0.0.0.0 + [::] (TCP+UDP) | `code-diali-test-proxy` (Caddy) | `443:443` + `443/udp` | **OUVERT** (HTTPS) | AUCUN — entrée officielle |
| **3111** | 0.0.0.0 + [::] | `code-diali-test-vps-api-1` | `3001→3111` (lan.yml) | **OUVERT** (404 sur /, API brute HTTP) | **MOYEN** — contourne Caddy/TLS, surface inutile |
| **3112** | 0.0.0.0 + [::] | `code-diali-test-vps-web-1` | `3000→3112` (lan.yml) | **OUVERT** (200) | **MOYEN** — contourne Caddy/TLS ; session impossible ici (cookie Secure rejeté, cf. E2.12) |
| **5433** | **aucun listener** | `code-diali-test-vps-db-1` | **AUCUNE** (bloc retiré en E2.11 — vérifié dans `lan.yml` VPS : seuls api/web ont des `ports`) | **FERMÉ** (connexion depuis PC impossible) | ✔ résolu |

UFW : `Status: inactive` — l'exposition vient **exclusivement** des publications Docker Compose → la correction par suppression des `ports` est la bonne approche (pas de firewall improvisé).

## 2. Dépendances identifiées

| Composant | Dépend des ports 3111/3112 ? | Preuve |
|---|---|---|
| **Caddy** | **NON** — noms Docker exclusifs `api:3001` / `web:3000` (réseau interne) | `proxy/Caddyfile` (l. 7, 10) |
| **V5 surveillance** | **OUI — CRITIQUE** : `surveillance.sh` curl `http://localhost:3111/api/health`, `:3111/api/brand`, `:3112/`, `:3112/cgv` | `surveillance.sh` l. 10-13 + crontab (`@reboot` + `*/5 min`) |
| **Healthchecks Docker** | **NON** — API : `fetch('http://127.0.0.1:3001/api/health')` interne (compose l. 128) ; DB : `pg_isready` interne ; Web : pas de healthcheck | `docker-compose.yml` |
| **Communications inter-conteneurs** | **NON** — Web→API via `API_UPSTREAM=http://api:3001` (compose l. 142/154) ; Caddy→Web/API idem | configs |
| **Navigateur propriétaire** | **NON** — utilise `https://test.example.invalid` (E2.14) ; `NEXT_PUBLIC_API_URL=https://test.example.invalid/api` ✔ cohérent avec `API_UPSTREAM` | E2.14 |
| **`deploy/.env`** | 11 clés relevées (noms sans valeurs, secrets jamais affichés) — aucune dépendance de port directe | grep `^[A-Z_]+=` |
| **Coolify** | **N'intervient pas** (stack compose directe, projet `code-diali-test-vps`) | — |

**Conclusion** : fermer 3111/3112 n'affecte **que V5** (à migrer vers l'URL HTTPS publique) — Caddy, healthchecks, communications applicatives et navigateur sont indépendants.

## 3. Tests de connectivité réalisés (preuves)

| # | Test | Résultat |
|---|---|---|
| 1 | `https://test.example.invalid/` | **200** ✔ |
| 2 | `https://test.example.invalid/auth` | **200** ✔ |
| 3 | `https://test.example.invalid/api/health` | **200** ✔ |
| 4 | `https://test.example.invalid/api/brand` | **200** ✔ |
| 5 | Caddy → Web | ✔ (`/`, `/auth`, `/cgv` rendus via proxy) |
| 6 | Caddy → API | ✔ (`/api/health`, `/api/brand` via proxy) |
| 7 | Web → API | ✔ (home rendue avec marque ; `API_UPSTREAM` interne) |
| 8 | PostgreSQL | ✔ **healthy** · 0 publication (`docker port` db vide) · 5433 fermé depuis Internet |

## 5. Proposition de correction (Phase B — soumise à GO)

**Principe** : suppression des publications de ports dans Docker Compose (pas de firewall improvisé), en 3 actions :

1. **`/opt/code-diali/deploy/docker-compose.lan.yml`** — retirer les 2 blocs `ports` restants (`"3111:3001"` sous `api:` et `"3112:3000"` sous `web:`), après sauvegarde `docker-compose.lan.yml.bak-e215` (le bloc `db` a déjà été retiré en E2.11).
2. **Recréation contrôlée** : `docker compose --env-file .env -f docker-compose.yml -f docker-compose.lan.yml up -d` — recrée uniquement `api` et `web` (jamais `down -v`, volumes intacts).
3. **Migrer V5** (`/opt/code-diali/surveillance.sh`, backup `.bak-e215`) : remplacer les 4 cURL `http://localhost:3111/…` et `http://localhost:3112/…` par `https://test.example.invalid/…` (boucle **externe** via Caddy — teste le chemin complet utilisateur, plus représentatif).

### Vérifications après Phase B
- `ss -tlnp` : seuls 80 et 443 écoutent · `docker port` api/web/db : vides.
- Depuis le PC : `203.0.113.22:3111` et `:3112` **fermés** (connexion refusée).
- HTTPS 4×200 inchangé · api/db healthy · login/refresh inchangés (chemins internes).
- V5 : prochaines lignes de log avec les nouvelles URL = 200/200/200/200.

### Commandes exactes (à exécuter sous GO)
```bash
cd /opt/code-diali/deploy
cp docker-compose.lan.yml docker-compose.lan.yml.bak-e215
sed -i '/"3111:3001"/d; /"3112:3000"/d' docker-compose.lan.yml
sed -i '/^    ports:$/,/^$/{/^    ports:$/d}' docker-compose.lan.yml   # si clés ports vides à nettoyer
docker compose --env-file .env -f docker-compose.yml -f docker-compose.lan.yml up -d
cp /opt/code-diali/surveillance.sh /opt/code-diali/surveillance.sh.bak-e215
sed -i 's|http://localhost:3111|https://test.example.invalid|g; s|http://localhost:3112|https://test.example.invalid|g' /opt/code-diali/surveillance.sh
```

## 6. Rollback (jamais exécuté)
```bash
cd /opt/code-diali/deploy
cp docker-compose.lan.yml.bak-e215 docker-compose.lan.yml
docker compose --env-file .env -f docker-compose.yml -f docker-compose.lan.yml up -d
cp /opt/code-diali/surveillance.sh.bak-e215 /opt/code-diali/surveillance.sh
# Vérifier retour : 3111/3112 ouverts + HTTPS inchangé + V5 logs
```

## 7. Confirmation de conformité Phase A
✔ Aucune modification (fichiers, conteneurs, ports, firewall, DB, secrets) · ✔ aucune ressource de production ni DNS Cloudflare touchés · ✔ aucune donnée PostgreSQL modifiée · ✔ aucun commit/push · ✔ aucun service interrompu (audit 100 % passif).

---

**E2.15 Phase A — AUDIT TERMINÉ**

En attente du GO explicite pour la **Phase B** (fermeture des ports 3111/3112 + migration V5 vers HTTPS, selon le plan §5).

| 9 | Healthchecks | ✔ api/db healthy (checks **internes** au conteneur) — indépendants des ports publiés |
| 10 | V5 | ✔ active (log 49,6 Ko à jour) — mais **dépendante de 3111/3112** (§2) |

*(Aucune connexion ADMIN, aucun cookie/token affiché ou enregistré — conformément aux consignes.)*

## 4. Risques (état actuel)
- **R1 (MOYEN)** : API brute exposée en HTTP (`:3111`) — contourne Caddy (pas de TLS ni redirection) ; surface inutile.
- **R2 (MOYEN)** : Web exposé en HTTP (`:3112`) — piège utilisateur (session impossible, cf. E2.12) ; contourne le certificat.
- **R3 (FAIBLE)** : scanners Internet actifs sur tout port ouvert (constatés dans les logs Caddy, E2.14).
- PostgreSQL : **aucun risque résiduel** (déjà fermé).
