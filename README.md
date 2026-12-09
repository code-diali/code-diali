# Code Diali — Fundamental Project Pack

**iCode Host Pro** = self-hosted hosting control plane (multiple products, servers
and infrastructure providers; orchestrates existing systems rather than recreating them).

**Single source of continuity.** Read `PROJECT_CONTEXT.md`, `DECISIONS.md`,
`PROJECT_STATUS.md`, `TASKS.md`, `HANDOVER.md`, `CHANGELOG.md`, `MASTER_PROMPT.md`
and the `docs/` references before changing the project.

**Critical rule:** a recommendation is NEVER `APPROVED` unless explicitly approved
by the owner. See `DECISIONS.md`.

---

## Installation en une commande (VPS Ubuntu/Debian vierge)

Sur un VPS **Ubuntu 20.04+** ou **Debian 11+** vierge, connecté en **root** :

```bash
curl -fsSL https://raw.githubusercontent.com/code-diali/code-diali/installer-v1.0.0/install.sh | bash
```

Deux tags immuables distincts, à ne pas confondre :

- **`installer-v1.0.0`** — le **point d'entrée de l'installateur** (le fichier
  `install.sh` servi par `raw.githubusercontent.com`). Ce tag est immuable : le
  script exécuté ne change jamais d'une installation à l'autre.
- **`v1.0.0`** — le **tag du code applicatif** installé par défaut. Il est
  résolu en **SHA complet** avant tout téléchargement (jamais depuis une
  branche).

Pour figer explicitement l'installateur, remplacer `installer-v1.0.0` par le SHA
du commit correspondant :

```bash
curl -fsSL https://raw.githubusercontent.com/code-diali/code-diali/<SHA>/install.sh | bash
```

Dans tous les cas, le **code applicatif** installé est téléchargé au SHA complet
résolu depuis le tag `v1.0.0` (ou depuis `CODE_DIALI_COMMIT` si un SHA explicite
est fourni) — **aucun token GitHub** n'est requis (dépôt public) et rien n'est
téléchargé depuis une branche.

L'installateur :

1. détecte le système et contrôle les prérequis (RAM, CPU, disque, réseau) ;
2. installe **Git, Docker Engine et Docker Compose** s'ils manquent ;
3. télécharge le code au commit épinglé et génère **tous les secrets**
   (`PG_PASSWORD`, `JWT_SECRET`, `ENCRYPTION_KEY`) — aucun secret ni compte
   développeur n'est repris ;
4. recueille l'e-mail et le mot de passe du **nouvel administrateur** (saisie
   masquée ; le mot de passe n'est ni affiché ni journalisé) ;
5. crée la base PostgreSQL, applique les migrations, crée l'administrateur ;
6. démarre la pile et le **proxy HTTPS autonome** : port public **443**,
   port d'écoute **interne 3443** (jamais publié sur l'hôte, modifiable par
   l'administrateur depuis `/manager/ports`) ;
7. attend les contrôles de santé (Docker, PostgreSQL, API, Web, HTTPS) et
   affiche le site, l'URL de connexion, l'URL Manager et l'état de chaque
   brique.

- Installation : `/opt/code-diali` — configuration et secrets :
  `/opt/code-diali/deploy/.env` (mode `0600`).
- **Reprise sûre** : relancer la même commande réutilise la base, les volumes
  et les secrets existants ; **aucun volume ni aucune donnée n'est supprimé**.
- Parcours **autonome** : **Coolify n'est jamais modifié**.

> ⚠️ Conserver hors du VPS la clé `ENCRYPTION_KEY` : elle chiffre tous les
> secrets stockés en base (la perdre les rend illisibles).

---

## Monorepo layout (Phase 0 — Architecture & Foundations)

State as of Phase 0 implementation. See `PROJECT_STATUS.md` for live status.

```
package.json          pnpm workspaces root + turbo scripts (ADR-001)
pnpm-workspace.yaml   workspaces: apps/*, packages/*
turbo.json            turbo task graph
docker-compose.yml    dev infra: PostgreSQL only, no Redis (ADR-012)
.nvmrc                Node 22
apps/
  web/  Next.js App Router frontend + diagnostic page (ADR-002)
  api/  NestJS backend, /api/health, Prisma, OpenAPI (ADR-003/004/005)
packages/             reserved for shared code (none created yet — no premature complexity)
docs/                 plan-infrastructure.md, sql-commandes.txt, architecture references
```

Phase 0 creates **no business tables** (ADR-014): Prisma proves connectivity via a
real `SELECT 1`, the only DB artifact is Prisma's `_prisma_migrations` baseline.

### Quick start (development)

```bash
pnpm install            # workspaces
pnpm db:up              # start PostgreSQL container (Docker Desktop)
pnpm --filter @codediali/api generate   # generate Prisma client
pnpm --filter @codediali/api migrate    # apply baseline migration
pnpm dev                # run web + api (turbo)
```

Copy each `apps/*/.env.example` to `apps/*/.env` first (ADR-011 socle).