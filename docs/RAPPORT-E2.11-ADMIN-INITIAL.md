# RAPPORT E2.11 — SÉCURISATION POSTGRESQL + INITIALISATION ADMIN (VPS TEST)

| | |
|---|---|
| **Date** | 2026-11-07 |
| **VPS** | 203.0.113.22 (Ubuntu 24.04.5, Docker 29.9.3) — exclusivement test |
| **Source** | bd9ec0d3… déployé via archive SHA256 vérifiée |
| **État** | Phase A ✔ · Phase B ✔ · Phase C préparée — EN ATTENTE des identifiants admin (canal sécurisé) |

## PHASE A — État initial + sauvegarde ✔
- Mapping PostgreSQL AVANT : 5432/tcp → 0.0.0.0:5433 et [::]:5433 (source : docker-compose.lan.yml, service db) — confirmé par docker port.
- Conteneurs : web/api Up 2 h healthy, db healthy, preflight Exited(0).
- Volumes : cdiali-branding, cdiali-pg, cdiali-storage (aucun supprimé).
- Sauvegarde : /opt/code-diali/backups/pre-e211.sql — 141 755 o, SHA256 e9216973250f2fca4981a1cea12199983e7a59398d83b24fb83b4823751d4ebb, en-tête PostgreSQL database dump.
- Hash du deploy/.env relevé (jamais son contenu).

## PHASE B — Fermeture du port 5433 ✔
- Source identifiée : docker-compose.lan.yml, service db, bloc ports 5433:5432 — retiré uniquement ce bloc (patch Python ciblé, sauvegarde préalable docker-compose.lan.yml.bak-e211).
- Recréation contrôlée : docker compose up -d → conteneur db recréé SANS mapping (jamais down -v).
- Preuves : docker port vide · ss -tlnp : aucun listener 5433 · DEPUIS L EXTÉRIEUR : 203.0.113.22:5433 FERMÉ (connexion impossible).
- Persistance intacte : 59 tables · API health 200 · Web 200 (le WEB 000 transitoire pendant la recréation était provisoire).
- Occurrence 5433 restante dans lan.yml : ligne 7, commentaire (inoffensif).

## PHASE C — Commande de seed déterminée ✔ (exécution en attente)
- Dans l image API de production : ts-node ✔, Prisma CLI ✔, prisma/seed.ts ✔ (Node v22.23.4).
- Commande exacte (identifiants fournis par le propriétaire via variables, jamais affichés) :
  cd /opt/code-diali/deploy
  docker compose --env-file .env -f docker-compose.yml -f docker-compose.lan.yml run --rm --no-deps \
    -e ADMIN_EMAIL=<fourni> -e ADMIN_PASSWORD=<fourni> \
    api npx ts-node prisma/seed.ts
- Le seed (ADR-017) est idempotent : crée l ADMIN (bcrypt 10) ou promeut sans jamais réinitialiser un mot de passe existant.

## PHASE D — EN ATTENTE des identifiants (stop réglementaire)

## PHASE D — RÉSULTATS ✔ (exécutée le 2026-11-07)
- Seed ADR-017 exécuté via l image API de production (npx ts-node prisma/seed.ts) — identifiants transmis via fichier protégé hors dépôt, jamais affichés.
- Résultat seed : Admin ensured (role=ADMIN, isActive=true) — preuve log conteneur.
- Vérifications base : UN SEUL utilisateur · rôle ADMIN · compte actif · AUCUN hash affiché.
- Authentification API : POST /api/auth/login → 201 + accessToken (jamais affiché) ; GET /api/users/me avec token → 200 role=ADMIN ; SANS token → 401 (protection effective).
- Web : /auth 200 · /manager 200 (protection active).
- Schéma préservé : 59 tables · 68 migrations · Port 5433 : FERMÉ · V5 : surveillance active.

## PHASE E — Surveillance V5 ✔ préservée et opérationnelle
- surveillance.sh (flock interne retiré — bug R6 corrigé) + crontab @reboot + relance */5 min avec flock -n.
- Journal /opt/code-diali/surveillance.log alimenté (checks API/Web/conteneurs/RAM/disque toutes les 5 min).
- Bilan 24 h : à produire après 24 h effectives (GO distinct).

## VERDICT E2.11 : VALIDÉE ✔
- PostgreSQL non exposé (5433 fermé) · Admin ADR-017 créé et authentifié (201 + /users/me role=ADMIN) · Stack opérationnelle (api/web/db healthy) · Surveillance active · 59 tables / 68 migrations préservées.