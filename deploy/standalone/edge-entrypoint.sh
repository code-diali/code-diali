#!/bin/sh
# Code Diali — EDGE PUBLIC du mode autonome (Caddy).
#
# Rôle : point d'entrée public. HTTPS sur le port PUBLIC 443 (+ redirection
# HTTP->HTTPS sur 80) et relais vers le port d'écoute INTERNE confirmé par le
# listener `cdiali-internal`. Le port public ne change JAMAIS : seul l'upstream
# interne est réécrit lors d'un basculement (rechargement Caddy à chaud, sans
# redémarrage du conteneur et sans coupure de service).
#
# PROTOCOLE :
#   - lit `internal-port.active` (port réellement en écoute côté internal) ;
#   - vérifie que ce port répond DEPUIS L'EDGE (probe TCP) ;
#   - réécrit l'upstream et recharge Caddy ;
#   - publie `internal-port.applied` (port effectivement routé) ou
#     `internal-port.error` (échec de basculement).
#
# TLS (limites explicites, aucun faux certificat « public ») :
#   - EDGE_TLS_MODE=internal : certificat AUTO-SIGNÉ de l'autorité interne
#     Caddy. Fonctionne avec une IP seule, mais le navigateur affichera un
#     avertissement : ce n'est PAS un certificat public de confiance.
#   - EDGE_TLS_MODE=acme : certificat public Let's Encrypt/ZeroSSL, exige un
#     NOM DE DOMAINE résolvant vers l'IP, les ports 80/443 joignables depuis
#     Internet, et le DNS du domaine correctement configuré.
#   - EDGE_TLS_MODE=custom : certificat fourni par l'opérateur dans
#     deploy/standalone/certs (fullchain.pem + privkey.pem).
#   Une IP nue ne peut PAS obtenir de certificat public : ce n'est pas une
#   limite de l'implémentation mais une règle des autorités de certification.
#
# POSIX sh (busybox/Alpine) — aucune dépendance hors image caddy.
set -eu

STATE_DIR="${PROXY_STATE_DIR:-/var/lib/code-diali/proxy}"
MARKER_FILE="${PROXY_MODE_MARKER:-/etc/code-diali/state/install-mode}"
ACTIVE_FILE="$STATE_DIR/internal-port.active"
APPLIED_FILE="$STATE_DIR/internal-port.applied"
ERROR_FILE="$STATE_DIR/internal-port.error"
DEFAULT_PORT="${PROXY_DEFAULT_INTERNAL_PORT:-3443}"
INTERNAL_HOST="${PROXY_INTERNAL_HOST:-cdiali-internal}"
TLS_MODE="${EDGE_TLS_MODE:-internal}"
HOSTNAME_SITE="${EDGE_HOSTNAME:-}"
# Hôte PUBLIC (nom de domaine ou IP) : indispensable pour que Caddy puisse
# sélectionner/émettre un certificat (une IP nue ne peut pas obtenir de
# certificat PUBLIC, mais l'autorité INTERNE de Caddy en émet un).
PUBLIC_SITE="${EDGE_HOST:-localhost}"
# Certificats : `generated` = auto-signé produit par le job d'initialisation
# (image API + OpenSSL) ; `operator` = fichiers fournis par l'exploitant.
CERT_DIR="${EDGE_CERT_DIR:-/certs/operator}"
SELF_CERT_DIR="${EDGE_SELF_CERT_DIR:-/certs/generated}"
CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
POLL_SECONDS="${PROXY_POLL_SECONDS:-2}"

log() { printf '[cdiali-edge] %s\n' "$*"; }

read_kv() {
  [ -f "$1" ] || return 0
  sed -n "s/^$2=//p" "$1" | tail -n 1
}

mode_confirmed() {
  [ "${INSTALL_MODE:-}" = "standalone" ] || return 1
  [ -f "$MARKER_FILE" ] || return 1
  marker="$(tr -d ' \t\r\n' < "$MARKER_FILE" | tr 'A-Z' 'a-z')"
  [ "$marker" = "standalone" ] || return 1
  return 0
}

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

publish_applied() {
  write_kv "$APPLIED_FILE" \
    port "$1" requestId "$2" state APPLIED publicPort 443 updatedAt "$(now_utc)"
}

publish_error() {
  write_kv "$ERROR_FILE" \
    scope "$1" requestId "$2" message "$3" at "$(now_utc)"
}

# Caddyfile public : le port PUBLIC est 443, seul l'upstream interne change.
#
# ⚠️ `auto_https off` INTERDIT l'automatisation TLS de Caddy : aucun certificat
# n'est alors émis, et le handshake échoue (alerte TLS « internal error »).
# On utilise donc `auto_https disable_redirects` (la redirection HTTP->HTTPS
# est écrite explicitement en dessous) : l'émission de certificat reste active.
write_caddyfile() {
  port="$1"
  mode="$TLS_MODE"
  if [ "$mode" = "acme" ] && [ -z "$HOSTNAME_SITE" ]; then
    log "EDGE_TLS_MODE=acme sans EDGE_HOSTNAME — repli sur 'internal' (auto-signé)."
    mode="internal"
  fi
  tmp="$CADDYFILE.tmp.$$"
  {
    printf '{\n'
    printf '\tadmin localhost:2019\n'
    printf '\tpersist_config off\n'
    if [ "$mode" != "acme" ]; then
      printf '\tauto_https disable_redirects\n'
    fi
    printf '}\n\n'
    case "$mode" in
      acme)
        # Caddy gère seul le certificat PUBLIC, le défi HTTP-01 et la
        # redirection : aucun bloc :80 explicite (il entrerait en conflit).
        printf '%s {\n' "$HOSTNAME_SITE"
        printf '\treverse_proxy %s:%s\n' "$INTERNAL_HOST" "$port"
        printf '}\n'
        ;;
      custom)
        # Certificat de l'exploitant, chargé EXPLICITEMENT sur un site
        # « catch-all » : servi à tous les clients, y compris ceux qui
        # n'envoient pas de SNI (connexion par IP).
        printf 'http://:80 {\n'
        printf '\tredir https://{host}{uri} permanent\n'
        printf '}\n\n'
        printf 'https://:443 {\n'
        printf '\ttls %s/fullchain.pem %s/privkey.pem\n' "$CERT_DIR" "$CERT_DIR"
        printf '\treverse_proxy %s:%s\n' "$INTERNAL_HOST" "$port"
        printf '}\n'
        ;;
      *)
        # Certificat AUTO-SIGNÉ (non reconnu par les navigateurs), chargé
        # explicitement sur un site « catch-all » : c'est la seule façon de
        # le servir aux clients sans SNI (connexion par IP).
        printf 'http://:80 {\n'
        printf '\tredir https://{host}{uri} permanent\n'
        printf '}\n\n'
        printf 'https://:443 {\n'
        printf '\ttls %s/cert.pem %s/key.pem\n' "$SELF_CERT_DIR" "$SELF_CERT_DIR"
        printf '\treverse_proxy %s:%s\n' "$INTERNAL_HOST" "$port"
        printf '}\n'
        ;;
    esac
  } > "$tmp"
  mv "$tmp" "$CADDYFILE"
}

# Le port interne est-il joignable DEPUIS L'EDGE ?
internal_reachable() {
  if command -v nc >/dev/null 2>&1; then
    nc -w 2 "$INTERNAL_HOST" "$1" </dev/null >/dev/null 2>&1
    return $?
  fi
  wget -q -T 2 -O /dev/null "http://$INTERNAL_HOST:$1/" >/dev/null 2>&1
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
current_request_id="$(read_kv "$ACTIVE_FILE" requestId || true)"

log "démarrage de l'edge public (TLS=$TLS_MODE, port public=443, upstream=$INTERNAL_HOST:$current_port)"
write_caddyfile "$current_port"
caddy run --config "$CADDYFILE" --adapter caddyfile &
caddy_pid=$!

# Confirmation INITIALE : le port interne est joignable depuis l'edge ?
attempt=0
while [ "$attempt" -lt 30 ]; do
  if internal_reachable "$current_port"; then
    publish_applied "$current_port" "$current_request_id"
    log "upstream initial confirmé : $INTERNAL_HOST:$current_port"
    break
  fi
  attempt=$((attempt + 1))
  sleep 1
done

while true; do
  sleep "$POLL_SECONDS"

  active_port="$(read_kv "$ACTIVE_FILE" port || true)"
  [ -n "$active_port" ] || continue
  case "$active_port" in *[!0-9]*) continue ;; esac

  request_id="$(read_kv "$ACTIVE_FILE" requestId || true)"

  if [ "$active_port" = "$current_port" ]; then
    # Same port: nothing to switch. A NEW request on this port (edge redeploy)
    # => re-share the confirmation.
    if [ -n "$request_id" ] && [ "$request_id" != "$current_request_id" ]; then
      current_request_id="$request_id"
      publish_applied "$current_port" "$current_request_id"
      log "confirmation repartagee pour la demande $request_id (port $current_port)"
      continue
    fi
    # AUTO-HEAL: `applied` no longer reflects the current upstream (edge
    # restart, missed initial confirmation, lost file...). Republish as soon as
    # the port is reachable, otherwise the API stays PENDING although the
    # routing is already correct.
    applied_now="$(read_kv "$APPLIED_FILE" port || true)"
    if [ "$applied_now" != "$current_port" ]; then
      if internal_reachable "$current_port"; then
        publish_applied "$current_port" "${request_id:-$current_request_id}"
        log "applied republie (auto-heal) : port $current_port"
      fi
    fi
    continue
  fi
  log "nouveau port interne confirmé : $active_port (requestId=$request_id) — bascule de l'upstream"

  # Le port doit être joignable depuis l'edge AVANT de router dessus.
  attempt=0
  reachable=0
  while [ "$attempt" -lt 15 ]; do
    if internal_reachable "$active_port"; then reachable=1; break; fi
    attempt=$((attempt + 1))
    sleep 1
  done
  if [ "$reachable" -ne 1 ]; then
    log "port $active_port injoignable depuis l'edge — l'upstream n'est pas modifié"
    publish_error edge "$request_id" \
      "le port interne $active_port est injoignable depuis l'edge (upstream inchange)"
    continue
  fi

  old_port="$current_port"
  write_caddyfile "$active_port"
  if ! caddy reload --config "$CADDYFILE" --adapter caddyfile; then
    log "rechargement Caddy refuse — retour a l'upstream $old_port"
    write_caddyfile "$old_port"
    caddy reload --config "$CADDYFILE" --adapter caddyfile \
      || log "ATTENTION : rechargement de repli impossible"
    publish_error edge "$request_id" \
      "rechargement Caddy refuse pour l'upstream $INTERNAL_HOST:$active_port"
    continue
  fi

  current_port="$active_port"
  current_request_id="$request_id"
  publish_applied "$current_port" "$request_id"
  log "upstream applique : $INTERNAL_HOST:$current_port (port public inchange : 443)"
done

