#!/usr/bin/env bash
# Code Diali — installation de la COUCHE AUTONOME (VPS dédié).
#
# CE SCRIPT EST RÉSERVÉ AU VPS DÉDIÉ. Il ne modifie PAS deploy/docker-compose.yml
# (Coolify continue d'utiliser ce seul fichier, inchangé) et ne agit JAMAIS
# sur un déploiement Coolify.
#
# Il :
#   1. écrit les variables du mode autonome dans deploy/.env (sans jamais
#      écraser les autres secrets, sans jamais doubler une clé) ;
#   2. crée le répertoire d'état de l'hôte + le MARQUEUR POSITIF
#      (`install-mode` = "standalone") ;
#   3. démarre la pile de base + l'overlay autonome (profil `standalone`) ;
#   4. vérifie que l'API répond ET que l'edge public est démarré.
#
# Le marqueur est la condition de démarrage du proxy autonome : sans lui
# (INSTALL_MODE=standalone seul ne suffit pas), l'edge et le listener interne
# restent inertes et aucun port n'est ouvert.
#
# Usage :
#   deploy/scripts/install-standalone.sh [--dry-run] [--internal-port N]
#                                         [--tls-mode internal|acme|custom]
#                                         [--hostname DOMAINE]
#                                         [--state-dir /chemin]
set -euo pipefail
umask 077

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$DEPLOY_DIR/.env"
COMPOSE_BASE="$DEPLOY_DIR/docker-compose.yml"
COMPOSE_OVERLAY="$DEPLOY_DIR/docker-compose.standalone.yml"
DRY_RUN=0
INTERNAL_PORT="${PROXY_INTERNAL_PORT:-3443}"
TLS_MODE="${EDGE_TLS_MODE:-internal}"
HOSTNAME_ARG="${EDGE_HOSTNAME:-}"
EDGE_HOST_ARG="${EDGE_HOST:-}"
STATE_DIR_ARG="${STANDALONE_STATE_DIR:-}"

log() { echo "[install-standalone] $*"; }
die() { echo "[install-standalone][ERREUR] $*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage: deploy/scripts/install-standalone.sh [options]

  --dry-run              affiche les actions sans rien modifier
  --internal-port N      port d'écoute interne (1024..65535, défaut 3443)
  --tls-mode MODE        internal (auto-signé) | acme (domaine) | custom
  --hostname DOMAINE     domaine utilisé par le mode ACME
  --edge-host HOTE       hôte public (nom de domaine ou IP) du certificat
  --state-dir CHEMIN     répertoire hôte du marqueur (défaut auto)
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --internal-port) [ "$#" -ge 2 ] || die "--internal-port exige une valeur"; INTERNAL_PORT="$2"; shift 2 ;;
    --tls-mode) [ "$#" -ge 2 ] || die "--tls-mode exige une valeur"; TLS_MODE="$2"; shift 2 ;;
    --hostname) [ "$#" -ge 2 ] || die "--hostname exige une valeur"; HOSTNAME_ARG="$2"; shift 2 ;;
    --edge-host) [ "$#" -ge 2 ] || die "--edge-host exige une valeur"; EDGE_HOST_ARG="$2"; shift 2 ;;
    --state-dir) [ "$#" -ge 2 ] || die "--state-dir exige une valeur"; STATE_DIR_ARG="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Option inconnue : $1" >&2; usage >&2; exit 2 ;;
  esac
done

case "$INTERNAL_PORT" in
  ''|*[!0-9]*) die "port interne invalide : $INTERNAL_PORT" ;;
esac
if [ "$INTERNAL_PORT" -lt 1024 ] || [ "$INTERNAL_PORT" -gt 65535 ]; then
  die "port interne hors bornes (1024..65535) : $INTERNAL_PORT"
fi
case "$TLS_MODE" in
  internal|acme|custom) : ;;
  *) die "mode TLS invalide : $TLS_MODE (internal|acme|custom)" ;;
esac
if [ "$TLS_MODE" = "acme" ] && [ -z "$HOSTNAME_ARG" ]; then
  die "le mode TLS « acme » exige --hostname (une IP nue ne peut pas obtenir de certificat public)"
fi
# L'hôte public sert au CERTIFICAT : Caddy doit savoir quel nom (ou IP) couvrir.
# En mode ACME, l'hôte public est le domaine du certificat.
if [ "$TLS_MODE" = "acme" ] && [ -z "$EDGE_HOST_ARG" ]; then
  EDGE_HOST_ARG="$HOSTNAME_ARG"
fi
if [ -n "$EDGE_HOST_ARG" ]; then
  case "$EDGE_HOST_ARG" in
    *://*|*/*|*:*|'') die "hôte public invalide : $EDGE_HOST_ARG (nom de domaine ou IP, sans schéma ni port)" ;;
  esac
fi

command -v docker >/dev/null 2>&1 || die "docker est requis"
docker compose version >/dev/null 2>&1 || die "docker compose est requis"
[ -f "$COMPOSE_BASE" ] || die "fichier absent : $COMPOSE_BASE"
[ -f "$COMPOSE_OVERLAY" ] || die "fichier absent : $COMPOSE_OVERLAY"
[ -f "$ENV_FILE" ] || die "deploy/.env absent — exécutez d'abord deploy/install.sh (base d'installation)"

if [ -z "$STATE_DIR_ARG" ]; then
  STATE_DIR_ARG="${HOME:-/root}/.local/share/code-diali/state"
fi
MARKER_FILE="$STATE_DIR_ARG/install-mode"

# --- Écriture idempotente d'une clé dans deploy/.env ------------------------
# (la dernière valeur lue par compose gagne ; on remplace la ligne existante
#  ou on l'ajoute en fin de fichier, sans jamais toucher aux autres clés).
set_env_key() {
  key="$1"; value="$2"
  if grep -q "^${key}=" "$ENV_FILE"; then
    tmp="$(mktemp "${ENV_FILE}.tmp.XXXXXX")"
    awk -v k="$key" -v v="$value" '
      index($0, k "=") == 1 { if (!done) { print k "=" v; done = 1 } ; next }
      { print }
    ' "$ENV_FILE" > "$tmp"
    chmod 600 "$tmp"
    mv "$tmp" "$ENV_FILE"
  else
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  fi
}

if [ "$DRY_RUN" -eq 1 ]; then
  log "DRY-RUN — actions prévues :"
  log "  deploy/.env : INSTALL_MODE=standalone PROXY_INTERNAL_PORT=$INTERNAL_PORT EDGE_TLS_MODE=$TLS_MODE"
  if [ -n "$HOSTNAME_ARG" ]; then log "  deploy/.env : EDGE_HOSTNAME=$HOSTNAME_ARG"; fi
  log "  deploy/.env : EDGE_HOST=${EDGE_HOST_ARG:-localhost}"
  log "  deploy/.env : STANDALONE_STATE_DIR=$STATE_DIR_ARG"
  log "  marqueur : $MARKER_FILE (contenu 'standalone')"
  log "  pile : docker compose -f docker-compose.yml -f docker-compose.standalone.yml --profile standalone up -d --build"
  log "DRY_RUN_OK"
  exit 0
fi

# --- 1) variables du mode autonome -----------------------------------------
set_env_key "INSTALL_MODE" "standalone"
set_env_key "PROXY_INTERNAL_PORT" "$INTERNAL_PORT"
set_env_key "EDGE_TLS_MODE" "$TLS_MODE"
if [ -n "$HOSTNAME_ARG" ]; then
  set_env_key "EDGE_HOSTNAME" "$HOSTNAME_ARG"
elif grep -q "^EDGE_HOSTNAME=" "$ENV_FILE"; then
  log "EDGE_HOSTNAME déjà présent dans deploy/.env (conservé)."
else
  set_env_key "EDGE_HOSTNAME" ""
fi
if [ -n "$EDGE_HOST_ARG" ]; then
  set_env_key "EDGE_HOST" "$EDGE_HOST_ARG"
else
  set_env_key "EDGE_HOST" "localhost"
  log "⚠ EDGE_HOST non renseigné : le certificat interne couvrira « localhost »."
  log "  Renseignez EDGE_HOST=<IP ou domaine> dans deploy/.env puis redémarrez cdiali-edge"
  log "  pour que le certificat corresponde à l'hôte public réel."
fi
set_env_key "STANDALONE_STATE_DIR" "$STATE_DIR_ARG"
log "variables du mode autonome écrites dans deploy/.env"

# --- 2) marqueur POSITIF ----------------------------------------------------
mkdir -p "$STATE_DIR_ARG"
chmod 755 "$STATE_DIR_ARG"
printf 'standalone\n' > "$MARKER_FILE.tmp.$$"
mv "$MARKER_FILE.tmp.$$" "$MARKER_FILE"
chmod 644 "$MARKER_FILE"
log "marqueur écrit : $MARKER_FILE (contenu : standalone)"

# --- 3) démarrage de la pile autonome ---------------------------------------
cd "$DEPLOY_DIR"
COMPOSE=(docker compose -f "$COMPOSE_BASE" -f "$COMPOSE_OVERLAY" --profile standalone)
log "démarrage de la pile autonome (profil standalone)…"
"${COMPOSE[@]}" up -d --build

# --- 4) vérifications --------------------------------------------------------
ready=0
for _ in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T api node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then
    ready=1
    break
  fi
  sleep 2
done
[ "$ready" -eq 1 ] || die "l'API n'a pas répondu dans le délai imparti ; inspectez docker compose ps"
log "API joignable."

edge_running="$("${COMPOSE[@]}" ps --status running --services 2>/dev/null | grep -Fx 'cdiali-edge' || true)"
[ -n "$edge_running" ] || die "le service cdiali-edge n'est pas démarré (marqueur / profil ?) ; voir docker compose logs cdiali-edge"
log "edge public démarré (HTTPS sur 443)."

if command -v curl >/dev/null 2>&1; then
  # Sonde obligatoire avec le nom public + SNI. En ACME, -k est interdit :
  # le certificat doit être valide pour test.codediali.com, pas seulement
  # joignable. Une réponse 000/5xx arrête donc l'installation.
  probe_host="${EDGE_HOST_ARG:-127.0.0.1}"
  if [ "$probe_host" = "127.0.0.1" ]; then
    probe_url="https://127.0.0.1/"
  else
    probe_url="https://${probe_host}/"
  fi
  curl_args=(-s -o /dev/null -w '%{http_code}' --max-time 15)
  case "$TLS_MODE" in
    acme) : ;;
    *) curl_args+=(-k) ;;
  esac
  if [ "$probe_host" != "127.0.0.1" ]; then
    curl_args+=(--resolve "${probe_host}:443:127.0.0.1")
  fi
  code="000"
  attempt=0
  while [ "$attempt" -lt 24 ]; do
    code="$(curl "${curl_args[@]}" "$probe_url" || true)"
    [ -n "$code" ] || code="000"
    case "$code" in
      2??|3??) break ;;
    esac
    attempt=$((attempt + 1))
    sleep 5
  done
  case "$code" in
    2??|3??) log "probe HTTPS local sur 443 : HTTP $code" ;;
    *) die "probe HTTPS local sur 443 : HTTP $code — le proxy public n'est pas opérationnel" ;;
  esac
fi

cat <<EOF

[install-standalone] COUCHE AUTONOME INSTALLÉE
  - port PUBLIC          : 443 (HTTPS) — inchangé, non configurable
  - port d'écoute interne: $INTERNAL_PORT (modifiable par l'admin : /manager/ports)
  - TLS                  : $TLS_MODE (hôte public : ${EDGE_HOST_ARG:-localhost})
  - marqueur             : $MARKER_FILE
  - état du basculement  : docker compose exec api cat /var/lib/code-diali/proxy/internal-port.active

  Procédure de changement de port interne (admin) :
    1. se connecter en administrateur ;
    2. ouvrir « Ports & proxy public » (/manager/ports) ;
    3. saisir le nouveau port interne et valider ;
    4. attendre le statut APPLIED (l'API n'est jamais redémarrée : les sessions
       et les redirections d'authentification restent valides).
EOF
exit 0

