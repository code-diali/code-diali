#!/usr/bin/env bash
# Code Diali — initialisation du volume de TRANSPORT du basculement (mode autonome).
#
# CONTEXTE : en mode autonome, l'API (uid/gid 1000:1000) écrit la demande de
# basculement de port dans un volume Docker dédié (`cdiali-proxy`). Un volume
# neuf est créé root:root -> l'API non-root ne peut pas y écrire. Ce job
# one-shot normalise l'ownership du volume, de façon IDEMPOTENTE, sur le
# chemin normal de démarrage (runtime + VPS dédié).
#
# CE JOB N'EST PAS UN PROXY : aucun port n'est ouvert, aucun trafic n'est
# relayé, aucun accès réseau n'est requis. Il ne fait que préparer un
# répertoire (droits d'écriture) sur le chemin de démarrage normal.
#
# GARDE-FOUS :
# - le répertoire doit être un POINT DE MONTAGE (mountinfo) : sans volume
#   monté, le job REFUSE (il ne doit jamais normaliser la couche image) ;
# - aucun contenu n'est créé, supprimé, déplacé ni modifié : uniquement
#   l'ownership (chown) et le mode (chmod) ;
# - idempotent : rejoué sur un volume déjà correct, il ne change rien ;
# - exit 0 = conforme ; exit 1 = refus (mount absent, chown/chmod impossible).
#
# PRIVILÈGES : root (uid 0) + CAP_CHOWN (+ CAP_FOWNER pour le chmod). Les
# capabilities sont posées par le service compose `cdiali-proxy-init`
# (cap_drop: ALL + cap_add: CHOWN,FOWNER) — jamais de privilèges globaux.
set -euo pipefail
umask 022

TARGET_UID="${VOLUME_UID:-1000}"
TARGET_GID="${VOLUME_GID:-1000}"
PROXY_DIR="${PROXY_STATE_DIR:-/var/lib/code-diali/proxy}"
# Certificat AUTO-SIGNÉ du mode TLS « internal » (non reconnu par les
# navigateurs : ce n'est PAS un certificat public). Généré ici car l'image API
# embarque OpenSSL (l'image Caddy n'en a pas).
SELF_CERT_DIR="${EDGE_SELF_CERT_DIR:-/certs/generated}"
SELF_CERT_CRT="$SELF_CERT_DIR/cert.pem"
SELF_CERT_KEY="$SELF_CERT_DIR/key.pem"
EDGE_HOST="${EDGE_HOST:-}"

log() { echo "[proxy-volumes-init] $*"; }
die() { echo "[proxy-volumes-init][ERREUR] $*" >&2; exit 1; }

case "$TARGET_UID:$TARGET_GID" in
  [0-9]*:[0-9]*) : ;;
  *) die "VOLUME_UID/VOLUME_GID invalides (attendu numérique=numérique)." ;;
esac

[ -d "$PROXY_DIR" ] || die "répertoire absent : $PROXY_DIR (volume non monté ?)."
# Point de montage OBLIGATOIRE : /proc/self/mountinfo (5e champ = mountpoint).
awk -v p="$PROXY_DIR" '$5 == p { found = 1 } END { exit found ? 0 : 1 }' /proc/self/mountinfo \
  || die "$PROXY_DIR n'est PAS un point de montage — volume non monté (refus : la couche image ne doit jamais être normalisée)."

chown -R "$TARGET_UID:$TARGET_GID" "$PROXY_DIR" \
  || die "chown -R $TARGET_UID:$TARGET_GID impossible (CAP_CHOWN requise)."
find "$PROXY_DIR" -type d -exec chmod 755 {} + \
  || die "chmod 755 du répertoire impossible."
find "$PROXY_DIR" -type f -exec chmod 644 {} + \
  || die "chmod 644 des fichiers impossible."

own="$(stat -c '%u:%g' "$PROXY_DIR")"
[ "$own" = "$TARGET_UID:$TARGET_GID" ] \
  || die "ownership final inattendu sur $PROXY_DIR : $own (attendu $TARGET_UID:$TARGET_GID)."

log "$PROXY_DIR -> $own (755/644 appliqués)"

# --- Certificat auto-signé (mode TLS « internal ») ---------------------------
# IDEMPOTENT : le certificat n'est régénéré que s'il est absent ou expiré
# (validité 10 ans). Le fichier est ensuite lisible par l'edge (qui tourne
# en root) et chargé EXPLICITEMENT par Caddy : c'est la seule façon de servir
# un certificat aux clients qui n'envoient pas de SNI (connexion par IP).
if [ -n "$EDGE_HOST" ] && command -v openssl >/dev/null 2>&1; then
  mkdir -p "$SELF_CERT_DIR"
  need_cert=1
  if [ -f "$SELF_CERT_CRT" ] && [ -f "$SELF_CERT_KEY" ]; then
    if openssl x509 -in "$SELF_CERT_CRT" -noout -checkend 2592000 >/dev/null 2>&1; then
      need_cert=0
    fi
  fi
  if [ "$need_cert" -eq 1 ]; then
    case "$EDGE_HOST" in
      *[!0-9.]*) san="DNS:$EDGE_HOST" ;;
      *) san="IP:$EDGE_HOST" ;;
    esac
    openssl req -x509 -newkey rsa:2048 -nodes \
      -keyout "$SELF_CERT_KEY.tmp" -out "$SELF_CERT_CRT.tmp" \
      -days 3650 -subj "/CN=$EDGE_HOST" -addext "subjectAltName=$san" >/dev/null 2>&1 \
      || die "génération du certificat auto-signé impossible pour $EDGE_HOST."
    mv "$SELF_CERT_KEY.tmp" "$SELF_CERT_KEY"
    mv "$SELF_CERT_CRT.tmp" "$SELF_CERT_CRT"
    chmod 600 "$SELF_CERT_KEY"
    chmod 644 "$SELF_CERT_CRT"
    log "certificat auto-signé généré pour $EDGE_HOST (SAN $san) — NON reconnu par les navigateurs"
  else
    log "certificat auto-signé déjà présent et valide ($EDGE_HOST) — conservé"
  fi
elif [ -z "$EDGE_HOST" ]; then
  log "EDGE_HOST vide : aucun certificat auto-signé n'est généré."
fi

log "PROXY_VOLUMES_INIT_OK (idempotent, aucun proxy, aucun port ouvert)"
exit 0
