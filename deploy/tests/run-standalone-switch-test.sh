#!/usr/bin/env bash
# Code Diali — TEST DU BASCULEMENT RÉEL de port (mode autonome).
#
# Ce test ne démarre QUE le harnais (Caddy + stub web) : ni PostgreSQL, ni API,
# ni Next. Il prouve le MÉCANISME de basculement de bout en bout :
#
#   1. le listener interne ouvre le port initial et publie `active` ;
#   2. une demande `internal-port.request` (même format que celle écrite par
#      l'API) fait ouvrir le nouveau port EN CONSERVANT l'ancien ;
#   3. l'edge bascule son upstream et publie `applied` ;
#   4. le listener ferme alors l'ancien port (le service reste joignable) ;
#   5. un port déjà occupé produit `internal-port.error` ET le routage public
#      reste intact (l'edge ne bouge pas).
#
# Usage : deploy/tests/run-standalone-switch-test.sh
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$DEPLOY_DIR/tests/standalone-switch.compose.yml"
STATE_DIR="${STANDALONE_STATE_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/cdiali-standalone-state.XXXXXX")}"
INITIAL_PORT="${PROXY_INTERNAL_PORT:-3443}"
NEW_PORT="${NEW_INTERNAL_PORT:-4555}"
BUSY_PORT="${BUSY_INTERNAL_PORT:-4666}"
EDGE_PORT="${EDGE_PUBLIC_PORT:-18443}"
export STANDALONE_STATE_DIR="$STATE_DIR"
export PROXY_INTERNAL_PORT="$INITIAL_PORT"
export EDGE_PUBLIC_PORT="$EDGE_PORT"

COMPOSE=(docker compose -f "$COMPOSE_FILE")
CLEANED=0

cleanup() {
  [ "$CLEANED" -eq 1 ] && return 0
  CLEANED=1
  "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() { echo "[TEST][ÉCHEC] $*" >&2; exit 1; }
ok() { echo "[TEST][OK] $*"; }

command -v docker >/dev/null 2>&1 || fail "docker est requis"
docker compose version >/dev/null 2>&1 || fail "docker compose est requis"

# --- marqueur POSITIF --------------------------------------------------------
mkdir -p "$STATE_DIR"
printf 'standalone\n' > "$STATE_DIR/install-mode"
ok "marqueur : $STATE_DIR/install-mode"

# --- démarrage du harnais ----------------------------------------------------
"${COMPOSE[@]}" up -d >/dev/null
ok "harnais démarré"

state_get() { # $1 = fichier, $2 = clé
  "${COMPOSE[@]}" exec -T writer sh -c \
    "sed -n 's/^$2=//p' '/var/lib/code-diali/proxy/$1' | tail -n 1" 2>/dev/null | tr -d '\r'
}

write_request() { # $1 = port, $2 = requestId
  "${COMPOSE[@]}" exec -T writer sh -c \
    "cat > /var/lib/code-diali/proxy/internal-port.request.tmp && mv /var/lib/code-diali/proxy/internal-port.request.tmp /var/lib/code-diali/proxy/internal-port.request" <<EOF
port=$1
requestId=$2
requestedAt=$(date -u +%Y-%m-%dT%H:%M:%SZ)
requestedBy=admin@test.local
EOF
}

wait_key() { # $1 = fichier, $2 = clé, $3 = valeur attendue, $4 = timeout (s)
  deadline=$(( $(date +%s) + "$4" ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    [ "$(state_get "$1" "$2")" = "$3" ] && return 0
    sleep 1
  done
  return 1
}

public_probe() {
  curl -k -s --max-time 5 "https://127.0.0.1:${EDGE_PORT}/" 2>/dev/null | grep -q CODE_DIALI_STUB_OK
}

# Attente active (le certificat interne de Caddy peut prendre quelques
# secondes à être généré au premier démarrage).
public_probe_wait() {
  deadline=$(( $(date +%s) + 90 ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if public_probe; then return 0; fi
    sleep 2
  done
  echo "--- diagnostic curl ---" >&2
  curl -k -s -v --max-time 10 "https://127.0.0.1:${EDGE_PORT}/" 2>&1 | tail -20 >&2 || true
  return 1
}

internal_reachable_from_edge() { # $1 = port
  "${COMPOSE[@]}" exec -T cdiali-edge sh -c \
    "nc -w 2 cdiali-internal $1 </dev/null >/dev/null 2>&1"
}

# --- 1) état initial ---------------------------------------------------------
wait_key internal-port.active port "$INITIAL_PORT" 60 \
  || fail "le listener interne n'a pas publié active.port=$INITIAL_PORT"
wait_key internal-port.applied port "$INITIAL_PORT" 60 \
  || fail "l'edge n'a pas publié applied.port=$INITIAL_PORT"
ok "port initial : active=$INITIAL_PORT applied=$INITIAL_PORT"

public_probe_wait || fail "le HTTPS public (443) ne répond pas avant basculement"
ok "HTTPS public joignable avant basculement"

# --- 2) basculement vers le nouveau port -------------------------------------
write_request "$NEW_PORT" "switch-1"
wait_key internal-port.active port "$NEW_PORT" 60 \
  || fail "le listener interne n'a pas ouvert le port $NEW_PORT"
ok "nouveau port en écoute : $NEW_PORT"

wait_key internal-port.applied port "$NEW_PORT" 60 \
  || fail "l'edge n'a pas appliqué le port $NEW_PORT"
[ "$(state_get internal-port.applied requestId)" = "switch-1" ] \
  || fail "requestId non propagé dans applied"
ok "upstream appliqué : $NEW_PORT (requestId=switch-1)"

public_probe_wait || fail "le HTTPS public ne répond plus après basculement"
ok "HTTPS public joignable après basculement (aucune coupure)"

# --- 3) fermeture de l'ancien port -------------------------------------------
deadline=$(( $(date +%s) + 60 ))
old_closed=0
while [ "$(date +%s)" -lt "$deadline" ]; do
  if ! internal_reachable_from_edge "$INITIAL_PORT"; then old_closed=1; break; fi
  sleep 1
done
[ "$old_closed" -eq 1 ] || fail "l'ancien port $INITIAL_PORT est toujours ouvert"
internal_reachable_from_edge "$NEW_PORT" || fail "le nouveau port $NEW_PORT est injoignable depuis l'edge"
ok "ancien port $INITIAL_PORT fermé, nouveau port $NEW_PORT joignable"

# --- 4) port occupé : erreur SANS casser le routage --------------------------
"${COMPOSE[@]}" exec -d cdiali-internal sh -c "nc -l -p $BUSY_PORT >/dev/null 2>&1" || true
sleep 2
write_request "$BUSY_PORT" "switch-busy"
wait_key internal-port.error requestId "switch-busy" 60 \
  || fail "aucune erreur publiée pour le port occupé $BUSY_PORT"
ok "erreur publiée pour le port occupé : $(state_get internal-port.error message)"

[ "$(state_get internal-port.applied port)" = "$NEW_PORT" ] \
  || fail "l'edge a déplacé son upstream malgré l'échec"
public_probe_wait || fail "le HTTPS public ne répond plus après l'échec"
ok "routage public intact après l'échec (applied=$NEW_PORT)"

# --- 5) persistance après redémarrage -----------------------------------------
"${COMPOSE[@]}" restart cdiali-internal cdiali-edge >/dev/null
ok "redémarrage des conteneurs edge/internal effectué"
wait_key internal-port.active port "$NEW_PORT" 90 \
  || fail "après redémarrage, le listener interne n'a pas rouvert le port $NEW_PORT"
wait_key internal-port.applied port "$NEW_PORT" 90 \
  || fail "après redémarrage, l'edge n'a pas réappliqué le port $NEW_PORT"
public_probe_wait || fail "le HTTPS public ne répond plus après redémarrage"
ok "persistance après redémarrage : active=$NEW_PORT applied=$NEW_PORT, HTTPS joignable"

# --- 6) isolation du mode Coolify ----------------------------------------------
BASE_COMPOSE="$DEPLOY_DIR/docker-compose.yml"
OVERLAY_COMPOSE="$DEPLOY_DIR/docker-compose.standalone.yml"
AUTONOMOUS_SERVICES="cdiali-edge cdiali-internal cdiali-proxy-init"

base_services="$(docker compose -f "$BASE_COMPOSE" config --services)" \
  || fail "docker compose config a échoué sur $BASE_COMPOSE"
for svc in $AUTONOMOUS_SERVICES; do
  case "$base_services" in
    *"$svc"*) fail "la stack Coolify ($BASE_COMPOSE) expose le service autonome $svc" ;;
  esac
done
base_published="$(docker compose -f "$BASE_COMPOSE" config | grep -c 'published:' || true)"
[ "$base_published" -eq 0 ] \
  || fail "la stack Coolify publie un port (published: $base_published)"
ok "isolation Coolify : $BASE_COMPOSE n'expose aucun service autonome et ne publie aucun port"

overlay_without_profile="$(docker compose -f "$BASE_COMPOSE" -f "$OVERLAY_COMPOSE" config --services)" \
  || fail "docker compose config a échoué sur l'overlay autonome"
for svc in $AUTONOMOUS_SERVICES; do
  case "$overlay_without_profile" in
    *"$svc"*) fail "$svc est instancié SANS --profile standalone" ;;
  esac
done
ok "overlay sans --profile standalone : aucun service autonome instancié"

overlay_with_profile="$(docker compose -f "$BASE_COMPOSE" -f "$OVERLAY_COMPOSE" --profile standalone config --services)" \
  || fail "docker compose config (profil standalone) a échoué"
for svc in $AUTONOMOUS_SERVICES; do
  case "$overlay_with_profile" in
    *"$svc"*) : ;;
    *) fail "$svc absent de l'overlay avec --profile standalone" ;;
  esac
done
ok "overlay avec --profile standalone : cdiali-edge, cdiali-internal, cdiali-proxy-init présents"

ok "STANDALONE_SWITCH_TEST_OK"
exit 0
