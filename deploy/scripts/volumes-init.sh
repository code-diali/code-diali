#!/usr/bin/env bash
# Code Diali — initialisation reproductible des volumes applicatifs (E6).
#
# CONTEXTE : l'API (E4) s'exécute en uid/gid 1000:1000 et n'écrit que dans les
# volumes cdiali-storage et cdiali-branding. Un volume Docker neuf est créé
# root:root -> l'API non-root ne peut plus y écrire (upload branding, factures,
# proofs). Ce job one-shot normalise l'ownership et les permissions de façon
# IDEMPOTENTE, sur le chemin normal de démarrage (runtime + Coolify), sans
# intervention manuelle hors bande.
#
# GARDE-FOUS :
# - les deux répertoires doivent être des POINTS DE MONTAGE (mountinfo) : sans
#   volume monté, le job REFUSE (il ne doit jamais normaliser la couche
#   image) ;
# - aucun contenu n'est créé, supprimé, déplacé ni modifié : uniquement
#   l'ownership (chown) et le mode (chmod) ;
# - idempotent : rejoué sur un volume déjà correct, il ne change rien ;
# - exit 0 = conforme ; exit 1 = refus (mount absent, chown/chmod impossible).
#
# PRIVILÈGES : root (uid 0) + CAP_CHOWN (+ CAP_FOWNER pour le chmod). Les
# capabilities sont posées par le service compose `volumes-init`
# (cap_drop: ALL + cap_add: CHOWN,FOWNER) — jamais de privilèges globaux.
set -euo pipefail
umask 022

TARGET_UID="${VOLUME_UID:-1000}"
TARGET_GID="${VOLUME_GID:-1000}"
DIRS=(
  "${STORAGE_DIR:-/repo/apps/api/storage}"
  "${BRANDING_DIR:-/repo/apps/api/public/branding}"
)

log() { echo "[volumes-init] $*"; }
die() { echo "[volumes-init][ERREUR] $*" >&2; exit 1; }

case "$TARGET_UID:$TARGET_GID" in
  [0-9]*:[0-9]*) : ;;
  *) die "VOLUME_UID/VOLUME_GID invalides (attendu numérique=numérique)." ;;
esac

for d in "${DIRS[@]}"; do
  [ -d "$d" ] || die "répertoire absent : $d (volume non monté ?)."
  # Point de montage OBLIGATOIRE : /proc/self/mountinfo (5e champ = mountpoint).
  awk -v p="$d" '$5 == p { found = 1 } END { exit found ? 0 : 1 }' /proc/self/mountinfo \
    || die "$d n'est PAS un point de montage — volume non monté (refus : la couche image ne doit jamais être normalisée)."
done
log "répertoires validés (points de montage) : ${DIRS[*]}"

chown -R "$TARGET_UID:$TARGET_GID" "${DIRS[@]}" \
  || die "chown -R $TARGET_UID:$TARGET_GID impossible (CAP_CHOWN requise)."
find "${DIRS[@]}" -type d -exec chmod 755 {} + \
  || die "chmod 755 des répertoires impossible."
find "${DIRS[@]}" -type f -exec chmod 644 {} + \
  || die "chmod 644 des fichiers impossible."

# Contrôle final : post-condition VÉRIFIÉE, pas seulement journalisée.
for d in "${DIRS[@]}"; do
  own="$(stat -c '%u:%g' "$d")"
  [ "$own" = "$TARGET_UID:$TARGET_GID" ] \
    || die "ownership final inattendu sur $d : $own (attendu $TARGET_UID:$TARGET_GID)."
  log "$d -> $own (755/644 appliqués)"
done

log "VOLUMES_INIT_OK (idempotent, aucun contenu modifié)"
exit 0
