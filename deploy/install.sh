#!/usr/bin/env bash
# Installationne une instance Code Diali isolée.
# - Aucun secret ni administrateur préconfiguré n'est livré.
# - Les secrets applicatifs sont générés localement.
# - L'administrateur est créé à partir des informations saisies ici.
# - Une installation existante (deploy/.env) n'est jamais écrasée.
set -euo pipefail
umask 077

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$DEPLOY_DIR/.env"
DRY_RUN=0
PROJECT_NAME="${INSTALL_PROJECT_NAME:-}"

usage() {
  cat <<'EOF'
Usage: deploy/install.sh [--dry-run] [--project-name NOM]

Variables optionnelles (mode non interactif) :
  INSTALL_ADMIN_EMAIL, INSTALL_ADMIN_PASSWORD, INSTALL_PUBLIC_BASE_URL,
  INSTALL_DATA_ROOT.

Sans ces variables, l'installation demande l'e-mail, le mot de passe et l'URL
publique. Le mot de passe n'est ni écrit dans deploy/.env ni affiché.
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --project-name) [ "$#" -ge 2 ] || { echo "--project-name exige une valeur" >&2; exit 2; }; PROJECT_NAME="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Option inconnue: $1" >&2; usage >&2; exit 2 ;;
  esac
done

command -v openssl >/dev/null 2>&1 || { echo "openssl est requis" >&2; exit 2; }
if [ "$DRY_RUN" -eq 0 ]; then
  command -v docker >/dev/null 2>&1 || { echo "docker est requis" >&2; exit 2; }
  docker compose version >/dev/null 2>&1 || { echo "docker compose est requis" >&2; exit 2; }
  [ ! -e "$ENV_FILE" ] || { echo "deploy/.env existe déjà : installation refusée (aucun écrasement)" >&2; exit 2; }
fi

if [ -z "$PROJECT_NAME" ]; then
  PROJECT_NAME="code-diali-$(openssl rand -hex 4)"
fi
case "$PROJECT_NAME" in
  [a-z0-9][a-z0-9_-]*) : ;;
  *) echo "Nom de projet invalide (minuscules, chiffres, - et _ uniquement)" >&2; exit 2 ;;
esac
if [ "$DRY_RUN" -eq 0 ]; then
  if docker ps -aq --filter "label=com.docker.compose.project=$PROJECT_NAME" | grep -q .; then
    echo "Des conteneurs existent déjà pour ce projet : installation refusée" >&2
    exit 2
  fi
  if docker volume ls -q | grep -Eq "^${PROJECT_NAME}_"; then
    echo "Des volumes existent déjà pour ce projet : installation refusée" >&2
    exit 2
  fi
  if docker network ls -q | grep -Fxq "${PROJECT_NAME}_default"; then
    echo "Le réseau de ce projet existe déjà : installation refusée" >&2
    exit 2
  fi
fi

ADMIN_EMAIL="${INSTALL_ADMIN_EMAIL:-}"
if [ -z "$ADMIN_EMAIL" ]; then
  printf "E-mail du nouvel administrateur : " >&2
  IFS= read -r ADMIN_EMAIL
fi
if ! [[ "$ADMIN_EMAIL" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
  echo "E-mail administrateur invalide" >&2
  exit 2
fi

ADMIN_PASSWORD="${INSTALL_ADMIN_PASSWORD:-}"
if [ -z "$ADMIN_PASSWORD" ]; then
  printf "Mot de passe du nouvel administrateur (12 caractères minimum) : " >&2
  IFS= read -r -s ADMIN_PASSWORD
  printf '\nConfirmation : ' >&2
  IFS= read -r -s CONFIRM_PASSWORD
  printf '\n' >&2
  [ "$ADMIN_PASSWORD" = "$CONFIRM_PASSWORD" ] || { echo "Les mots de passe ne correspondent pas" >&2; exit 2; }
fi
[ "${#ADMIN_PASSWORD}" -ge 12 ] || { echo "Le mot de passe doit contenir au moins 12 caractères" >&2; exit 2; }

PUBLIC_BASE_URL="${INSTALL_PUBLIC_BASE_URL:-}"
if [ -z "$PUBLIC_BASE_URL" ]; then
  printf "URL publique de l'instance (ex. https://example.org) : " >&2
  IFS= read -r PUBLIC_BASE_URL
fi
PUBLIC_BASE_URL="${PUBLIC_BASE_URL%/}"
case "$PUBLIC_BASE_URL" in
  http://*|https://*) : ;;
  *[[:space:]]*) echo "URL publique invalide" >&2; exit 2 ;;
  *) echo "URL publique invalide" >&2; exit 2 ;;
esac

DB_SUFFIX="$(openssl rand -hex 4)"
DB_NAME="code_diali_${DB_SUFFIX}"
PG_USER="code_diali"
PG_PASSWORD="$(openssl rand -hex 24)"
JWT_SECRET="$(openssl rand -hex 48)"
ENCRYPTION_KEY="$(openssl rand -hex 32)"
OPS_NETWORK="${PROJECT_NAME}_default"
DATA_ROOT="${INSTALL_DATA_ROOT:-$HOME/.local/share/code-diali}"
BACKUP_HOST_DIR="$DATA_ROOT/backups/$PROJECT_NAME"
RESTORE_HOST_DIR="$DATA_ROOT/restores/${PROJECT_NAME}"
DATABASE_URL_OPS="postgresql://${PG_USER}:${PG_PASSWORD}@db:5432/${DB_NAME}?schema=public"
DATABASE_URL_RESTORE="postgresql://${PG_USER}:${PG_PASSWORD}@db:5432/${DB_NAME}_restore?schema=public"

if [ "$DRY_RUN" -eq 1 ]; then
  printf 'DRY_RUN_OK project=%s db=%s admin_configured=yes secrets_generated=yes\n' "$PROJECT_NAME" "$DB_NAME"
  exit 0
fi

mkdir -p "$BACKUP_HOST_DIR" "$RESTORE_HOST_DIR"
chmod 700 "$BACKUP_HOST_DIR" "$RESTORE_HOST_DIR"

TMP_ENV="$(mktemp "$DEPLOY_DIR/.env.tmp.XXXXXX")"
cleanup() { rm -f "$TMP_ENV"; }
trap cleanup EXIT
cat >"$TMP_ENV" <<EOF
COMPOSE_PROJECT_NAME=$PROJECT_NAME
OPS_NETWORK=$OPS_NETWORK
PG_USER=$PG_USER
PG_PASSWORD=$PG_PASSWORD
PG_DB=$DB_NAME
JWT_SECRET=$JWT_SECRET
ENCRYPTION_KEY=$ENCRYPTION_KEY
PUBLIC_BASE_URL=$PUBLIC_BASE_URL
WEB_ORIGIN=$PUBLIC_BASE_URL
NEXT_PUBLIC_API_URL=$PUBLIC_BASE_URL
PUBLIC_API_BASE=$PUBLIC_BASE_URL
DATABASE_URL_OPS=$DATABASE_URL_OPS
EXPECTED_DB_HOST=db
EXPECTED_DB_PORT=5432
EXPECTED_DB_NAME=$DB_NAME
BACKUP_HOST_DIR=$BACKUP_HOST_DIR
DATABASE_URL_RESTORE=$DATABASE_URL_RESTORE
EXPECTED_DB_NAME_RESTORE=${DB_NAME}_restore
RESTORE_HOST_DIR=$RESTORE_HOST_DIR
RESTORE_MANIFEST=/restore/SHA256SUMS-PENDING.txt
TRUST_PROXY=uniquelocal
PAYMENT_SIMULATOR_ENABLED=false
EOF
chmod 600 "$TMP_ENV"
mv "$TMP_ENV" "$ENV_FILE"
trap - EXIT

cd "$DEPLOY_DIR"
export ADMIN_EMAIL ADMIN_PASSWORD ADMIN_CREATE_ONLY=true
export COMPOSE_PROJECT_NAME OPS_NETWORK
COMPOSE=(docker compose --project-name "$PROJECT_NAME")

echo "[install] base neuve isolée : projet=$PROJECT_NAME database=$DB_NAME"
"${COMPOSE[@]}" up -d db
"${COMPOSE[@]}" run --rm --no-deps api npx prisma migrate deploy
"${COMPOSE[@]}" run --rm --no-deps -e ADMIN_EMAIL -e ADMIN_PASSWORD -e ADMIN_CREATE_ONLY=true api npx prisma db seed
unset ADMIN_PASSWORD ADMIN_EMAIL ADMIN_CREATE_ONLY
"${COMPOSE[@]}" up -d --build
for _ in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T api node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then
    echo "[install] INSTANCE_READY"
    exit 0
  fi
  sleep 2
done
echo "L'API n'a pas répondu dans le délai imparti ; inspectez docker compose ps" >&2
exit 1
