#!/bin/sh
# Code Diali — LISTENER INTERNE du mode autonome (Caddy).
#
# Rôle : écouter le port d'écoute INTERNE (configurable par l'admin, défaut
# 3443) et relayer vers l'application (`web:3000`). Ce port n'est JAMAIS
# publié sur l'hôte : il est joignable uniquement dans le réseau Docker.
#
# PROTOCOLE DE BASCULEMENT (volume `cdiali-proxy`, fichiers `key=value`) :
#   - lit `internal-port.request`  (demande de l'API) ;
#   - ouvre le nouveau port EN CONSERVANT l'ancien (switch sans coupure) ;
#   - publie `internal-port.active` (port réellement en écoute) ;
#   - attend `internal-port.applied` (confirmation de l'edge) puis ferme
#     l'ancien port ;
#   - publie `internal-port.error` en cas d'échec (port occupé, etc.).
#
# DÉTECTION : le listener ne démarre QUE si le marqueur POSITIF est confirmé
# (INSTALL_MODE=standalone ET fichier marqueur = "standalone"). En cas
# d'ambiguïté : aucun port n'est ouvert, le service reste inerte (rien n'est
# inféré de l'absence d'une variable ou d'un port).
#
# POSIX sh (busybox/Alpine) — aucune dépendance hors image caddy.
set -eu

STATE_DIR="${PROXY_STATE_DIR:-/var/lib/code-diali/proxy}"
MARKER_FILE="${PROXY_MODE_MARKER:-/etc/code-diali/state/install-mode}"
REQUEST_FILE="$STATE_DIR/internal-port.request"
ACTIVE_FILE="$STATE_DIR/internal-port.active"
APPLIED_FILE="$STATE_DIR/internal-port.applied"
ERROR_FILE="$STATE_DIR/internal-port.error"
DEFAULT_PORT="${PROXY_DEFAULT_INTERNAL_PORT:-3443}"
WEB_UPSTREAM="${WEB_UPSTREAM:-web:3000}"
CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
POLL_SECONDS="${PROXY_POLL_SECONDS:-2}"

log() { printf '[cdiali-internal] %s\n' "$*"; }

# Valeur d'une clé `key=value` (dernière occurrence) ; vide si absent.
read_kv() {
  [ -f "$1" ] || return 0
  sed -n "s/^$2=//p" "$1" | tail -n 1
}

# Marqueur POSITIF : env + fichier. Aucune inférence.
mode_confirmed() {
  [ "${INSTALL_MODE:-}" = "standalone" ] || return 1
  [ -f "$MARKER_FILE" ] || return 1
  marker="$(tr -d ' \t\r\n' < "$MARKER_FILE" | tr 'A-Z' 'a-z')"
  [ "$marker" = "standalone" ] || return 1
  return 0
}

# Écriture atomique d'un fichier `key=value` (temp + rename).
write_kv() {
  file="$1"; shift
  tmp="$file.tmp.$$"
  : > "$tmp"
  while [ "$#" -ge 2 ]; do
    key="$1"; value="$2"; shift 2
    printf '%s=%s\n' "$key" "$value" >> "$tmp"
  done
  mv "$tmp" "$file"
}

now_utc() { date -u +%Y-%m-%dT%H:%M:%SZ; }

publish_active() {
  write_kv "$ACTIVE_FILE" \
    port "$1" previousPort "$2" requestId "$3" state BOUND updatedAt "$(now_utc)"
}

publish_error() {
  write_kv "$ERROR_FILE" \
    scope "$1" requestId "$2" message "$3" at "$(now_utc)"
}

# Caddyfile : port principal + port secondaire (ancien port conservé).
write_caddyfile() {
  tmp="$CADDYFILE.tmp.$$"
  {
    printf '{\n'
    printf '\tadmin localhost:2019\n'
    printf '\tauto_https off\n'
    printf '\tpersist_config off\n'
    printf '}\n\n'
    printf ':%s {\n' "$1"
    printf '\treverse_proxy %s\n' "$WEB_UPSTREAM"
    printf '}\n'
    if [ -n "${2:-}" ] && [ "$2" != "$1" ]; then
      printf '\n:%s {\n' "$2"
      printf '\treverse_proxy %s\n' "$WEB_UPSTREAM"
      printf '}\n'
    fi
  } > "$tmp"
  mv "$tmp" "$CADDYFILE"
}

# Le port est-il réellement en écoute (test TCP local) ?
port_open() {
  if command -v nc >/dev/null 2>&1; then
    nc -w 2 127.0.0.1 "$1" </dev/null >/dev/null 2>&1
    return $?
  fi
  wget -q -T 2 -O /dev/null "http://127.0.0.1:$1/" >/dev/null 2>&1
}

wait_port_open() {
  attempt=0
  while [ "$attempt" -lt "${2:-15}" ]; do
    if port_open "$1"; then return 0; fi
    attempt=$((attempt + 1))
    sleep 1
  done
  return 1
}

if ! mode_confirmed; then
  log "MODE AUTONOME NON CONFIRME — proxy autonome NON démarré (aucun port ouvert)."
  log "  INSTALL_MODE=${INSTALL_MODE:-<absent>} ; marqueur attendu : $MARKER_FILE (contenu 'standalone')"
  while true; do
    sleep 60
    log "en attente d'un marqueur autonome valide — aucun port n'est ouvert."
  done
fi

current_port="$(read_kv "$ACTIVE_FILE" port || true)"
case "$current_port" in '' | *[!0-9]*) current_port="$DEFAULT_PORT" ;; esac
previous_port=""
current_request_id="$(read_kv "$ACTIVE_FILE" requestId || true)"

log "démarrage du listener interne sur le port $current_port (upstream $WEB_UPSTREAM)"
write_caddyfile "$current_port"
caddy run --config "$CADDYFILE" --adapter caddyfile &
caddy_pid=$!

if wait_port_open "$current_port" 30; then
  current_request_id="$(read_kv "$REQUEST_FILE" requestId || true)"
  publish_active "$current_port" "" "$current_request_id"
  log "listener interne prêt sur le port $current_port"
else
  log "ATTENTION : le port $current_port ne répond pas encore"
fi

while true; do
  sleep "$POLL_SECONDS"

  # (A) l'edge a confirmé le nouveau port → on ferme l'ancien.
  applied_port="$(read_kv "$APPLIED_FILE" port || true)"
  if [ -n "$applied_port" ] && [ "$applied_port" = "$current_port" ] \
     && [ -n "$previous_port" ] && [ "$previous_port" != "$current_port" ]; then
    log "edge confirme le port $applied_port — fermeture de l'ancien port $previous_port"
    write_caddyfile "$current_port"
    if caddy reload --config "$CADDYFILE" --adapter caddyfile; then
      publish_active "$current_port" "" "$(read_kv "$ACTIVE_FILE" requestId || true)"
      previous_port=""
      log "ancien port fermé (port actif : $current_port)"
    else
      log "ATTENTION : rechargement de fermeture impossible"
    fi
  fi

  # (B) nouvelle demande de basculement.
  req_port="$(read_kv "$REQUEST_FILE" port || true)"
  [ -n "$req_port" ] || continue
  case "$req_port" in *[!0-9]*) continue ;; esac
  if [ "$req_port" -lt 1024 ] || [ "$req_port" -gt 65535 ]; then
    log "port demandé hors bornes : $req_port"
    publish_error internal "$(read_kv "$REQUEST_FILE" requestId || true)" \
      "port $req_port hors bornes (1024..65535)"
    continue
  fi
  req_id="$(read_kv "$REQUEST_FILE" requestId || true)"
  if [ "$req_port" = "$current_port" ]; then
    # Même port : aucune bascule à faire, on repartage l'identifiant de demande
    # (l'edge doit pouvoir confirmer CETTE demande).
    if [ -n "$req_id" ] && [ "$req_id" != "$current_request_id" ]; then
      current_request_id="$req_id"
      publish_active "$current_port" "$previous_port" "$req_id"
      log "demande $req_id republiée pour le port courant $current_port"
    fi
    continue
  fi

  old_port="$current_port"
  log "basculement demandé : $old_port -> $req_port (requestId=$req_id)"

  # 1) ouvrir le nouveau port EN GARDANT l'ancien.
  write_caddyfile "$req_port" "$old_port"
  if ! caddy reload --config "$CADDYFILE" --adapter caddyfile; then
    log "rechargement refusé (port $req_port probablement occupé) — retour au port $old_port"
    write_caddyfile "$old_port"
    caddy reload --config "$CADDYFILE" --adapter caddyfile \
      || log "ATTENTION : rechargement de repli impossible"
    publish_error internal "$req_id" \
      "impossible d'ouvrir le port $req_port (deja occupe ou indisponible)"
    continue
  fi

  # 2) vérifier que le nouveau port répond bien.
  if ! wait_port_open "$req_port" 15; then
    log "le port $req_port n'a pas ouvert — retour au port $old_port"
    write_caddyfile "$old_port"
    caddy reload --config "$CADDYFILE" --adapter caddyfile \
      || log "ATTENTION : rechargement de repli impossible"
    publish_error internal "$req_id" "le port $req_port n'a pas ouvert (verifiez qu'il est libre)"
    continue
  fi

  current_port="$req_port"
  previous_port="$old_port"
  current_request_id="$req_id"
  publish_active "$current_port" "$previous_port" "$req_id"
  log "nouveau port en écoute : $current_port (ancien conservé : $previous_port)"
done

