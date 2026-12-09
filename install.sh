#!/usr/bin/env bash
# =============================================================================
# CODE DIALI — INSTALLATEUR UNE COMMANDE (Ubuntu / Debian, VPS vierge)
# =============================================================================
#   curl -fsSL https://raw.githubusercontent.com/code-diali/code-diali/installer-v1.0.0/install.sh | bash
#
# Ce script est l'INSTALLATEUR (point d'entrée) : il est servi par le tag
# immuable `installer-v1.0.0` afin que le script exécuté ne change jamais
# d'une installation à l'autre (rien n'est téléchargé depuis une branche).
#
# Le CODE applicatif est TOUJOURS téléchargé depuis une référence Git immuable
# (tag `v1.0.0` par défaut), résolue en SHA complet avant le téléchargement —
# jamais depuis une branche : l'installation est reproductible. Aucun token
# GitHub n'est requis (dépôt public).
#
# Engagement de ce script :
#   - aucun secret n'est écrit dans les journaux (mot de passe jamais affiché) ;
#   - aucun volume, aucune image et aucune donnée ne sont jamais supprimés ;
#   - Coolify n'est jamais modifié (parcours autonome, VPS dédié) ;
#   - une reprise est possible : volumes, base et secrets sont conservés.
# =============================================================================
set -Eeuo pipefail
umask 077

# Référence Git du CODE applicatif installé par défaut : le tag de release
# `v1.0.0` (immuable, jamais déplacé). Un SHA complet peut être fourni pour
# figer explicitement la version du code applicatif.
CODE_DIALI_COMMIT="${CODE_DIALI_COMMIT:-v1.0.0}"
CODE_DIALI_REPO="${CODE_DIALI_REPO:-code-diali/code-diali}"
CODE_DIALI_DIR="${CODE_DIALI_DIR:-/opt/code-diali}"
CODE_DIALI_DATA_ROOT="${CODE_DIALI_DATA_ROOT:-/var/lib/code-diali}"
CODE_DIALI_STATE_DIR="${CODE_DIALI_STATE_DIR:-/etc/code-diali}"
CODE_DIALI_PROJECT="${CODE_DIALI_PROJECT:-code-diali}"
CODE_DIALI_INTERNAL_PORT="${CODE_DIALI_INTERNAL_PORT:-3443}"
CODE_DIALI_TLS_MODE="${CODE_DIALI_TLS_MODE:-}"
# Source ALTERNATIVE du code applicatif (miroir, hors-ligne, copie de travail
# locale). Vide = comportement par défaut : archive officielle du commit
# épinglé, avec vérification du SHA. Renseignée = archive fournie par
# l'opérateur : le commit épinglé n'est alors PLUS vérifié (avertissement
# explicite dans le journal) — usage prévu : air-gap, miroir interne, recette.
CODE_DIALI_TARBALL_URL="${CODE_DIALI_TARBALL_URL:-}"

if [ -t 1 ]; then
  C_RESET=$'\033[0m'; C_INFO=$'\033[36m'; C_OK=$'\033[32m'
  C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_STEP=$'\033[1;36m'
else
  C_RESET=''; C_INFO=''; C_OK=''; C_WARN=''; C_ERR=''; C_STEP=''
fi

log()  { printf '%s[cdiali-install]%s %s\n' "$C_INFO" "$C_RESET" "$*"; }
step() { printf '\n%s=== %s ===%s\n' "$C_STEP" "$*" "$C_RESET"; }
ok()   { printf '  %sOK%s   %s\n' "$C_OK" "$C_RESET" "$*"; }
warn() { printf '  %sAVERT%s %s\n' "$C_WARN" "$C_RESET" "$*" >&2; }
die()  { printf '\n%s[cdiali-install][ERREUR]%s %s\n' "$C_ERR" "$C_RESET" "$*" >&2; exit 1; }

# --- Saisie : TOUJOURS via /dev/tty -------------------------------------------
# Sous « curl ... | bash », stdin contient le SCRIPT : lire stdin consommerait
# le script lui-même. Toute saisie passe donc par le terminal.
have_tty() { [ -r /dev/tty ] && [ -w /dev/tty ]; }

ask() { # ask VARIABLE "QUESTION" [defaut]
  local __var="$1" __q="$2" __def="${3-}" __reply=""
  if [ -n "${!__var:-}" ]; then return 0; fi
  have_tty || die "Aucun terminal disponible. Renseignez ${__var} dans l'environnement puis relancez."
  if [ -n "$__def" ]; then
    printf '%s [%s] : ' "$__q" "$__def" >/dev/tty
  else
    printf '%s : ' "$__q" >/dev/tty
  fi
  IFS= read -r __reply </dev/tty || __reply=""
  [ -n "$__reply" ] || __reply="$__def"
  printf -v "$__var" '%s' "$__reply"
}

ask_secret() { # ask_secret VARIABLE "QUESTION"
  local __var="$1" __q="$2" __a="" __b=""
  if [ -n "${!__var:-}" ]; then return 0; fi
  have_tty || die "Aucun terminal disponible. Renseignez ${__var} dans l'environnement puis relancez."
  printf '%s : ' "$__q" >/dev/tty
  IFS= read -r -s __a </dev/tty || __a=""
  printf '\n%s (confirmation) : ' "$__q" >/dev/tty
  IFS= read -r -s __b </dev/tty || __b=""
  printf '\n' >/dev/tty
  [ -n "$__a" ] || die "Mot de passe vide."
  [ "$__a" = "$__b" ] || die "Les deux mots de passe ne correspondent pas."
  printf -v "$__var" '%s' "$__a"
}

is_ipv4() { printf '%s' "$1" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$'; }
is_hostname() {
  printf '%s' "$1" | grep -Eq '^([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$'
}
# Échappement JSON minimal (guillemets + antislash) pour le contrôle de connexion.
# Implémentation en builtins Bash uniquement : aucun processus externe ne reçoit
# le mot de passe dans ses arguments (donc rien d'exposé via `ps`).
json_escape() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  printf '%s' "$value"
}

# --- Erreur : rapport lisible, JAMAIS de suppression --------------------------
on_error() {
  local code=$? line="${1:-?}" cmd="${2:-?}"
  printf '\n%s[cdiali-install][ERREUR]%s échec ligne %s (code %s)\n' \
    "$C_ERR" "$C_RESET" "$line" "$code" >&2
  printf '  commande : %s\n' "$cmd" >&2
  cat >&2 <<'EOF'

  Aucune donnée n'a été supprimée : volumes Docker, base et secrets sont conservés.
  Reprise : relancez EXACTEMENT la même commande — l'installation reprend là où
  elle s'est arrêtée (les étapes déjà faites sont détectées et réutilisées).
  Diagnostic :
    docker compose -f /opt/code-diali/deploy/docker-compose.yml ps
    docker compose -f /opt/code-diali/deploy/docker-compose.yml logs --tail=50
EOF
  exit "$code"
}
trap 'on_error "$LINENO" "$BASH_COMMAND"' ERR

# =============================================================================
# 1. SYSTÈME, PRÉREQUIS MATÉRIELS ET RÉSEAU
# =============================================================================
check_system() {
  step "Détection du système"
  [ "$(id -u)" -eq 0 ] || die "Exécution en root requise (sudo bash)."
  [ -r /etc/os-release ] || die "Impossible de lire /etc/os-release."
  # shellcheck disable=SC1091
  . /etc/os-release
  OS_FAMILY="${ID:-}"; OS_CODENAME="${VERSION_CODENAME:-}"; OS_PRETTY="${PRETTY_NAME:-${ID:-inconnu}}"
  case "$OS_FAMILY" in
    ubuntu) OS_MIN_MAJOR=20 ;;
    debian) OS_MIN_MAJOR=11 ;;
    *) die "Système non pris en charge : ${OS_PRETTY}. Seuls Ubuntu (>= 20.04) et Debian (>= 11) le sont." ;;
  esac
  OS_MAJOR="${VERSION_ID%%.*}"
  [ -n "$OS_MAJOR" ] && [ "$OS_MAJOR" -ge "$OS_MIN_MAJOR" ] 2>/dev/null \
    || die "Version ${OS_PRETTY} non prise en charge (minimum : $([ "$OS_FAMILY" = ubuntu ] && echo 'Ubuntu 20.04' || echo 'Debian 11'))."
  ok "Système : ${OS_PRETTY} (${OS_FAMILY}/${OS_CODENAME})"

  ARCH="$(dpkg --print-architecture 2>/dev/null || echo amd64)"
  case "$ARCH" in amd64|arm64) : ;; *) die "Architecture non prise en charge : ${ARCH} (amd64 ou arm64 requis)." ;; esac
  ok "Architecture : ${ARCH}"

  MEM_KB="$(awk '/^MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"
  MEM_GIB=$((MEM_KB / 1024 / 1024))
  CPU_N="$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 1)"
  if [ "$MEM_GIB" -lt 2 ]; then
    die "Mémoire insuffisante : ${MEM_GIB} Gio détectés (2 Gio minimum, 8 Gio recommandés)."
  elif [ "$MEM_GIB" -lt 6 ]; then
    warn "Mémoire : ${MEM_GIB} Gio — le build Next.js (3 Gio de heap) peut échouer. 8 Gio recommandés."
  else
    ok "Mémoire : ${MEM_GIB} Gio"
  fi
  [ "$CPU_N" -ge 2 ] || warn "CPU : ${CPU_N} cœur(s) — 2 minimum recommandés."
  DISK_FREE_KB="$(df -Pk "$(dirname "$CODE_DIALI_DIR")" 2>/dev/null | awk 'NR==2 {print $4}')"
  DISK_FREE_GIB=$((DISK_FREE_KB / 1024 / 1024))
  if [ "$DISK_FREE_GIB" -lt 5 ]; then
    die "Espace disque insuffisant : ${DISK_FREE_GIB} Gio libre (20 Gio recommandés)."
  elif [ "$DISK_FREE_GIB" -lt 20 ]; then
    warn "Espace disque : ${DISK_FREE_GIB} Gio libre (20 Gio recommandés pour les images Docker)."
  else
    ok "Espace disque : ${DISK_FREE_GIB} Gio libre"
  fi
}

install_base_packages() {
  step "Installation des dépendances système"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y >/dev/null 2>&1 \
    || die "Mise à jour des dépôts impossible (réseau ? miroir apt joignable ?)."
  apt-get install -y --no-install-recommends \
    ca-certificates curl gnupg openssl tar git iproute2 coreutils >/dev/null 2>&1 \
    || die "Installation des dépendances de base impossible."
  ok "Dépendances installées : curl, git, openssl, tar, ca-certificates, iproute2"
}

check_network() {
  step "Vérification de l'accès réseau"
  local url
  for url in "https://codeload.github.com/" "https://download.docker.com/" ; do
    curl -fsSI --max-time 20 -o /dev/null "$url" >/dev/null 2>&1 \
      || die "Accès réseau impossible vers ${url} (proxy / DNS / pare-feu à vérifier)."
    ok " joignable : ${url}"
  done
}

install_docker() {
  step "Docker Engine + Docker Compose"
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    ok "Docker déjà installé ($(docker --version))"
  else
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL --retry 3 "https://download.docker.com/linux/${OS_FAMILY}/gpg" -o /etc/apt/keyrings/docker.asc \
      || die "Téléchargement de la clé Docker impossible."
    chmod a+r /etc/apt/keyrings/docker.asc
    printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' \
      "$ARCH" "$OS_FAMILY" "$OS_CODENAME" >/etc/apt/sources.list.d/docker.list
    apt-get update -y >/dev/null 2>&1 || die "Mise à jour des dépôts Docker impossible."
    apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin \
      >/dev/null 2>&1 || die "Installation de Docker Engine impossible."
    ok "Docker Engine installé"
  fi
  if command -v systemctl >/dev/null 2>&1; then
    if systemctl enable docker >/dev/null 2>&1; then
      ok "Docker activé au démarrage du serveur"
    else
      warn "systemctl enable docker a échoué — vérifiez le redémarrage automatique du démon."
    fi
    systemctl start docker >/dev/null 2>&1 \
      || warn "systemctl start docker a échoué (démon déjà lancé, ou systemd indisponible)."
  fi
  docker info >/dev/null 2>&1 \
    || die "Le démon Docker ne répond pas. Avec systemd : systemctl start docker. Sinon, démarrez dockerd puis relancez la commande."
  docker compose version >/dev/null 2>&1 || die "Le plugin Docker Compose v2 est requis."
  ok "Docker actif — $(docker --version) / $(docker compose version --short)"
}

# =============================================================================
# 2. CODE APPLICATIF (référence Git résolue en SHA, sans token GitHub)
# =============================================================================
resolve_code_commit() {
  local requested="$CODE_DIALI_COMMIT" remote="https://github.com/${CODE_DIALI_REPO}.git"
  local refs sha ref direct="" peeled=""

  # Un SHA complet est déjà immuable : aucune résolution distante n'est requise.
  if [[ "$requested" =~ ^[0-9a-fA-F]{40}$ ]]; then
    CODE_DIALI_COMMIT="${requested,,}"
    ok "Code applicatif épinglé sur le commit ${CODE_DIALI_COMMIT}"
    return 0
  fi

  # Résolution d'un tag vers le commit qu'il désigne. Pour un tag annoté, la
  # référence « refs/tags/<tag>^{} » est le commit peelé ; pour un tag léger,
  # « refs/tags/<tag> » désigne déjà le commit.
  refs="$(git ls-remote --tags "$remote" \
    "refs/tags/${requested}" "refs/tags/${requested}^{}" 2>/dev/null || true)"
  while IFS=$'\t' read -r sha ref; do
    case "$ref" in
      "refs/tags/${requested}") direct="$sha" ;;
      "refs/tags/${requested}^{}") peeled="$sha" ;;
    esac
  done <<<"$refs"

  CODE_DIALI_COMMIT="${peeled:-$direct}"
  [[ "$CODE_DIALI_COMMIT" =~ ^[0-9a-f]{40}$ ]] \
    || die "Référence Git introuvable ou invalide : « ${requested} » — attendu : un tag publié du dépôt (défaut : v1.0.0) ou un SHA complet de 40 caractères. Dépôt public, aucun token GitHub requis ; vérifiez le nom exact de la référence."
  ok "Référence ${requested} résolue vers le commit ${CODE_DIALI_COMMIT}"
}

fetch_code() {
  local tmp archive src url
  if [ -n "$CODE_DIALI_TARBALL_URL" ]; then
    step "Téléchargement du code — source externe (référence : ${CODE_DIALI_COMMIT})"
    url="$CODE_DIALI_TARBALL_URL"
  else
    resolve_code_commit
    step "Téléchargement du code — commit épinglé ${CODE_DIALI_COMMIT}"
    url="https://codeload.github.com/${CODE_DIALI_REPO}/tar.gz/${CODE_DIALI_COMMIT}"
  fi
  tmp="$(mktemp -d)"
  archive="$tmp/code.tar.gz"
  curl -fsSL --retry 3 --retry-delay 3 --connect-timeout 20 \
    "$url" -o "$archive" \
    || { rm -rf "$tmp"; die "Téléchargement du code impossible (réseau ? dépôt public ?)."; }
  tar -xzf "$archive" -C "$tmp" || { rm -rf "$tmp"; die "Archive illisible."; }
  src="$(find "$tmp" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  [ -n "$src" ] || { rm -rf "$tmp"; die "Archive inattendue (racine absente)."; }
  if [ -n "$CODE_DIALI_TARBALL_URL" ]; then
    warn "Source de code externe (CODE_DIALI_TARBALL_URL) : le commit épinglé n'est PAS vérifié."
  else
    case "$(basename "$src")" in
      *"${CODE_DIALI_COMMIT}"*) : ;;
      *) rm -rf "$tmp"; die "L'archive téléchargée ne correspond pas au commit épinglé." ;;
    esac
  fi

  if [ -f "$CODE_DIALI_DIR/deploy/.env" ]; then
    local prev=""; prev="$(cat "$CODE_DIALI_DIR/.code-diali-commit" 2>/dev/null || echo '')"
    if [ "$prev" = "$CODE_DIALI_COMMIT" ]; then
      ok "Code déjà présent (commit identique) — installation conservée."
    else
      warn "Code déjà installé (commit ${prev:-inconnu}) — conservé tel quel (reprise sûre)."
    fi
    rm -rf "$tmp"; return 0
  fi
  if [ -d "$CODE_DIALI_DIR" ] && [ -n "$(ls -A "$CODE_DIALI_DIR" 2>/dev/null)" ]; then
    local stash
    stash="${CODE_DIALI_DIR}.avant-installation.$(date +%Y%m%d-%H%M%S)"
    mv "$CODE_DIALI_DIR" "$stash" || { rm -rf "$tmp"; die "Impossible de mettre de côté $CODE_DIALI_DIR."; }
    warn "Dossier $CODE_DIALI_DIR non vide et sans installation : mis de côté dans $stash (rien n'est supprimé)."
  fi
  mkdir -p "$CODE_DIALI_DIR"
  ( cd "$src" && tar -cf - . ) | ( cd "$CODE_DIALI_DIR" && tar -xf - ) \
    || { rm -rf "$tmp"; die "Extraction du code impossible."; }
  printf '%s\n' "$CODE_DIALI_COMMIT" >"$CODE_DIALI_DIR/.code-diali-commit"
  printf '%s\n' "$url" >"$CODE_DIALI_DIR/.code-diali-source"
  sha256sum "$archive" | awk '{print $1}' >"$CODE_DIALI_DIR/.code-diali-archive.sha256"
  rm -rf "$tmp"
  ok "Code installé dans ${CODE_DIALI_DIR} (commit ${CODE_DIALI_COMMIT})"
}

# =============================================================================
# 3. INFORMATIONS DU NOUVEL ADMINISTRATEUR (saisie masquée)
# =============================================================================
collect_inputs() {
  step "Informations du nouvel administrateur"
  # Mode non interactif : les variables d'environnement pré-remplissent la saisie.
  ADMIN_EMAIL="${INSTALL_ADMIN_EMAIL:-}"
  ADMIN_PASSWORD="${INSTALL_ADMIN_PASSWORD:-}"
  ask ADMIN_EMAIL "E-mail du nouvel administrateur"
  printf '%s' "$ADMIN_EMAIL" | grep -Eq '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' \
    || die "E-mail administrateur invalide."
  ok "Administrateur : ${ADMIN_EMAIL}"

  ask_secret ADMIN_PASSWORD "Mot de passe du nouvel administrateur (12 caractères minimum)"
  [ "${#ADMIN_PASSWORD}" -ge 12 ] || die "Le mot de passe doit contenir au moins 12 caractères."
  ok "Mot de passe défini (jamais affiché, jamais journalisé)"

  if [ -n "${INSTALL_PUBLIC_BASE_URL:-}" ]; then
    PUBLIC_BASE_URL="${INSTALL_PUBLIC_BASE_URL%/}"
    PUBLIC_HOST="${PUBLIC_BASE_URL#*://}"; PUBLIC_HOST="${PUBLIC_HOST%%/*}"
  else
    ask PUBLIC_HOST "Domaine ou IP public de l'instance (ex. app.exemple.com ou 203.0.113.10)"
    PUBLIC_BASE_URL="https://${PUBLIC_HOST}"
  fi
  is_ipv4 "$PUBLIC_HOST" || is_hostname "$PUBLIC_HOST" \
    || die "Hôte public invalide : « ${PUBLIC_HOST} » (nom de domaine ou IPv4 attendu)."
  PUBLIC_BASE_URL="https://${PUBLIC_HOST}"
  ok "URL publique : ${PUBLIC_BASE_URL}"
}

# =============================================================================
# 4. HTTPS : mode de certificat, pare-feu, ports
# =============================================================================
choose_tls_mode() {
  step "Choix du mode HTTPS"
  EDGE_HOSTNAME=""
  if [ -z "$CODE_DIALI_TLS_MODE" ]; then
    if is_ipv4 "$PUBLIC_HOST"; then
      CODE_DIALI_TLS_MODE="internal"
      warn "Adresse IP : pas de certificat public possible (règle des autorités) — certificat interne auto-signé."
    elif acme_precheck; then
      CODE_DIALI_TLS_MODE="acme"
      ok "Le domaine ${PUBLIC_HOST} pointe vers ce VPS : certificat PUBLIC (ACME/Let's Encrypt) demandé."
    else
      CODE_DIALI_TLS_MODE="internal"
      warn "Le domaine ${PUBLIC_HOST} ne pointe pas (encore) vers ce VPS — certificat interne auto-signé."
      warn "  Une fois le DNS pointant ici, relancez avec CODE_DIALI_TLS_MODE=acme pour un certificat public."
    fi
  fi
  case "$CODE_DIALI_TLS_MODE" in
    internal) EDGE_HOSTNAME="" ;;
    acme|custom) EDGE_HOSTNAME="$PUBLIC_HOST" ;;
    *) die "Mode TLS invalide : ${CODE_DIALI_TLS_MODE} (internal|acme|custom)." ;;
  esac
  case "$CODE_DIALI_TLS_MODE" in
    acme) ok "Mode TLS : acme (certificat public sur ${EDGE_HOSTNAME})" ;;
    custom) ok "Mode TLS : custom (certificats déposés dans deploy/standalone/certs)" ;;
    *) ok "Mode TLS : internal (auto-signé, autorité interne Caddy)" ;;
  esac
}

acme_precheck() {
  local host_ips ip src_ip
  host_ips="$(getent ahostsv4 "$PUBLIC_HOST" 2>/dev/null | awk '{print $1}' | sort -u)"
  [ -n "$host_ips" ] || return 1
  src_ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if ($i=="src") {print $(i+1); exit}}')"
  [ -n "$src_ip" ] || src_ip="$(curl -fsS --max-time 8 https://api.ipify.org 2>/dev/null || true)"
  [ -n "$src_ip" ] || return 1
  for ip in $host_ips; do [ "$ip" = "$src_ip" ] && return 0; done
  return 1
}

port_busy() { # port_busy PORT
  if command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "[:.]${1}$" && return 0
  elif command -v netstat >/dev/null 2>&1; then
    netstat -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "[:.]${1}$" && return 0
  fi
  return 1
}

setup_firewall() {
  step "Pare-feu et ports publics"
  if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q 'Status: active'; then
    local p
    for p in 22 80 443; do
      ufw allow "${p}/tcp" >/dev/null 2>&1 || warn "Impossible d'ouvrir ${p}/tcp dans ufw."
    done
    ok "ufw actif : 22, 80 et 443 ouverts (pare-feu conservé, jamais désactivé)"
  else
    ok "Aucun pare-feu local actif — 80/443 joignables."
  fi
  if edge_running; then
    ok "Proxy autonome déjà en écoute (stack existante) — ports 80/443 lui appartiennent."
    return 0
  fi
  local p
  for p in 80 443; do
    if port_busy "$p"; then
      # Un port occupé par une pile CODE DIALI existante n'est pas une erreur
      # (reprise) ; un port occupé par un AUTRE service est un refus net.
      if docker ps --filter "publish=$p" --format '{{.Names}}' 2>/dev/null | grep -q 'cdiali'; then
        warn "Port ${p} occupé par une pile CODE DIALI existante (reprise) — conservé."
        continue
      fi
      die "Le port ${p} est déjà occupé sur cette machine : le proxy HTTPS public ne pourra pas démarrer. Libérez-le puis relancez."
    fi
  done
  ok "Ports 80 et 443 libres"
}

# =============================================================================
# 5. INSTALLATION : base applicative puis couche autonome
# =============================================================================
# NOTE D'ARCHITECTURE : l'installateur enchaîne LUI-MÊME les étapes de la base
# (mêmes clés, mêmes commandes compose que deploy/install.sh, mais avec `-T`
# et sans jamais régénérer un secret en reprise). Le code applicatif installé
# par défaut est le tag de release `v1.0.0` (résolu en SHA complet) ; le
# parcours « une commande » reste autonome et reproductible.
PROJECT_NAME="$CODE_DIALI_PROJECT"
ENV_FILE="$CODE_DIALI_DIR/deploy/.env"

compose() { ( cd "$CODE_DIALI_DIR/deploy" && docker compose --project-name "$PROJECT_NAME" "$@" ); }
edge_running() { compose ps --status running --services 2>/dev/null | grep -Fx 'cdiali-edge' >/dev/null 2>&1; }
env_get() { sed -n "s/^$1=//p" "$ENV_FILE" 2>/dev/null | tail -n 1; }

set_env_key() { # set_env_key CLE VALEUR (remplace la ligne, sinon l'ajoute)
  local key="$1" value="$2" tmp
  [ -f "$ENV_FILE" ] || return 0
  tmp="$(mktemp "$CODE_DIALI_DIR/deploy/.env.tmp.XXXXXX")"
  awk -v k="$key" -v v="$value" \
    'index($0,k "=")==1 { if (!done) { print k "=" v; done=1 } ; next } { print }' \
    "$ENV_FILE" >"$tmp"
  grep -q "^${key}=" "$tmp" || printf '%s=%s\n' "$key" "$value" >>"$tmp"
  chmod 600 "$tmp"; mv "$tmp" "$ENV_FILE"
}

write_base_env() {
  local db_suffix db_name pg_user pg_password jwt_secret encryption_key
  local ops_network backup_dir restore_dir db_url_ops db_url_restore tmp
  db_suffix="$(openssl rand -hex 4)"
  db_name="code_diali_${db_suffix}"
  pg_user="code_diali"
  pg_password="$(openssl rand -hex 24)"
  jwt_secret="$(openssl rand -hex 48)"
  encryption_key="$(openssl rand -hex 32)"
  ops_network="${PROJECT_NAME}_default"
  backup_dir="$CODE_DIALI_DATA_ROOT/backups/$PROJECT_NAME"
  restore_dir="$CODE_DIALI_DATA_ROOT/restores/$PROJECT_NAME"
  db_url_ops="postgresql://${pg_user}:${pg_password}@db:5432/${db_name}?schema=public"
  db_url_restore="postgresql://${pg_user}:${pg_password}@db:5432/${db_name}_restore?schema=public"
  mkdir -p "$backup_dir" "$restore_dir"
  chmod 700 "$backup_dir" "$restore_dir"
  tmp="$(mktemp "$CODE_DIALI_DIR/deploy/.env.tmp.XXXXXX")"
  cat >"$tmp" <<EOF
COMPOSE_PROJECT_NAME=$PROJECT_NAME
OPS_NETWORK=$ops_network
PG_USER=$pg_user
PG_PASSWORD=$pg_password
PG_DB=$db_name
JWT_SECRET=$jwt_secret
ENCRYPTION_KEY=$encryption_key
PUBLIC_BASE_URL=$PUBLIC_BASE_URL
WEB_ORIGIN=$PUBLIC_BASE_URL
NEXT_PUBLIC_API_URL=$PUBLIC_BASE_URL
PUBLIC_API_BASE=$PUBLIC_BASE_URL
DATABASE_URL_OPS=$db_url_ops
EXPECTED_DB_HOST=db
EXPECTED_DB_PORT=5432
EXPECTED_DB_NAME=$db_name
BACKUP_HOST_DIR=$backup_dir
DATABASE_URL_RESTORE=$db_url_restore
EXPECTED_DB_NAME_RESTORE=${db_name}_restore
RESTORE_HOST_DIR=$restore_dir
RESTORE_MANIFEST=/restore/SHA256SUMS-PENDING.txt
TRUST_PROXY=uniquelocal
PAYMENT_SIMULATOR_ENABLED=false
EOF
  chmod 600 "$tmp"; mv "$tmp" "$ENV_FILE"; chmod 600 "$ENV_FILE"
  ok "Configuration générée (secrets produits localement) — ${ENV_FILE}"
}

run_base_install() {
  step "Installation de la base (PostgreSQL, migrations, API, Web)"
  local resume=0 existing
  if [ -f "$ENV_FILE" ]; then
    resume=1
    existing="$(env_get COMPOSE_PROJECT_NAME)"
    [ -n "$existing" ] && PROJECT_NAME="$existing"
    warn "Base déjà installée : reprise (secrets, base et volumes conservés)."
    if [ "$(env_get PUBLIC_BASE_URL)" != "$PUBLIC_BASE_URL" ]; then
      set_env_key PUBLIC_BASE_URL "$PUBLIC_BASE_URL"
      set_env_key WEB_ORIGIN "$PUBLIC_BASE_URL"
      set_env_key NEXT_PUBLIC_API_URL "$PUBLIC_BASE_URL"
      set_env_key PUBLIC_API_BASE "$PUBLIC_BASE_URL"
      warn "URL publique mise à jour — le service Web sera reconstruit."
    fi
  else
    # Refus si une stack du même nom existe déjà : on ne touche à rien.
    if docker ps -aq --filter "label=com.docker.compose.project=$PROJECT_NAME" | grep -q .; then
      die "Des conteneurs existent déjà pour le projet « ${PROJECT_NAME} » : installation refusée (aucune donnée touchée)."
    fi
    if docker volume ls -q | grep -Eq "^${PROJECT_NAME}_"; then
      die "Des volumes existent déjà pour le projet « ${PROJECT_NAME} » : installation refusée (aucune donnée touchée)."
    fi
    write_base_env
  fi

  export ADMIN_EMAIL ADMIN_PASSWORD
  # `--wait` bloque jusqu'à ce que PostgreSQL soit réellement healthy.
  # `up -d` seul retourne avant la fin d'initdb et la migration échoue
  # aléatoirement avec P1001 sur une base neuve.
  compose up -d --wait db
  compose run --rm --no-deps -T api npx prisma migrate deploy
  if [ "$resume" -eq 1 ]; then
    # Reprise : le seed « create only » refuse une base non vide. On utilise le
    # mode idempotent (upsert) : l'administrateur est créé s'il manque, et le
    # mot de passe d'un compte EXISTANT n'est jamais réécrit.
    compose run --rm --no-deps -T -e ADMIN_EMAIL -e ADMIN_PASSWORD api npx prisma db seed
  else
    compose run --rm --no-deps -T -e ADMIN_EMAIL -e ADMIN_PASSWORD -e ADMIN_CREATE_ONLY=true api npx prisma db seed
  fi
  export -n ADMIN_PASSWORD
  compose up -d --build
  for _ in $(seq 1 90); do
    if compose exec -T api node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
      ok "API démarrée et joignable"
      return 0
    fi
    sleep 2
  done
  die "L'API n'a pas répondu dans le délai imparti (3 minutes)."
}


run_standalone() {
  step "Couche autonome — HTTPS public :443, port interne ${CODE_DIALI_INTERNAL_PORT}"
  local args=(--internal-port "$CODE_DIALI_INTERNAL_PORT"
              --tls-mode "$CODE_DIALI_TLS_MODE"
              --edge-host "$PUBLIC_HOST"
              --state-dir "$CODE_DIALI_STATE_DIR")
  [ -n "$EDGE_HOSTNAME" ] && args+=(--hostname "$EDGE_HOSTNAME")
  bash "$CODE_DIALI_DIR/deploy/scripts/install-standalone.sh" "${args[@]}"
  ok "Couche autonome démarrée"
}

# =============================================================================
# 6. CONTRÔLES DE SANTÉ ET RAPPORT FINAL
# =============================================================================
STATE_DB="inconnu"; STATE_API="inconnu"; STATE_WEB="inconnu"
STATE_HTTPS="inconnu"; STATE_DOCKER="inconnu"; STATE_LOGIN="non testé"
CHECK_FAILURES=0

# Les fichiers de ce contrôle peuvent contenir un access token, un cookie de
# session ou des données de profil. Ils sont donc privés et toujours supprimés,
# y compris en cas d'erreur du script.
CLEANUP_PATHS=()
cleanup_paths() {
  local cleanup_path
  for cleanup_path in "${CLEANUP_PATHS[@]}"; do
    [ -n "$cleanup_path" ] && rm -rf -- "$cleanup_path" || true
  done
}
trap cleanup_paths EXIT

# Options TLS communes aux contrôles HTTP. En ACME, -k est interdit : la
# validation du nom public et de la chaîne de confiance fait partie du contrôle.
TLS_CURL_ARGS=()
init_tls_curl_args() {
  TLS_CURL_ARGS=()
  if [ "${CODE_DIALI_TLS_MODE:-}" != "acme" ]; then
    TLS_CURL_ARGS=(-k)
  fi
}

check_admin_login() {
  local payload code access_token cookie_name cookie_pattern headers_lower profile_code
  local login_tmp headers_file body_file profile_file auth_file

  login_tmp="$(mktemp -d)"
  CLEANUP_PATHS+=("$login_tmp")
  headers_file="$login_tmp/headers"
  body_file="$login_tmp/body"
  profile_file="$login_tmp/profile"
  auth_file="$login_tmp/authorization"
  init_tls_curl_args

  payload="$(printf '{"email":"%s","password":"%s"}' "$(json_escape "$ADMIN_EMAIL")" "$(json_escape "$ADMIN_PASSWORD")")"
  code="$(printf '%s' "$payload" | curl "${TLS_CURL_ARGS[@]}" -sS -D "$headers_file" -o "$body_file" \
    -w '%{http_code}' --max-time 25 --noproxy '*' \
    --resolve "${PUBLIC_HOST}:443:127.0.0.1" -H 'Content-Type: application/json' \
    --data-binary @- "https://${PUBLIC_HOST}/api/auth/login" 2>/dev/null || true)"
  unset payload

  # Le contrat réel du login est : JSON { accessToken } + cookie httpOnly de
  # refresh dans Set-Cookie. Le token d'accès est ensuite porté par Bearer.
  access_token="$(sed -n 's/.*"accessToken"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$body_file" 2>/dev/null | head -n 1 || true)"
  # Nom de cookie appliqué RÉELLEMENT par l'API : variable du conteneur d'abord
  # (source de vérité), puis deploy/.env, puis le défaut applicatif.
  cookie_name="$(compose exec -T api printenv COOKIE_NAME 2>/dev/null | tr -d '\r\n' || true)"
  [ -n "$cookie_name" ] || cookie_name="$(env_get COOKIE_NAME)"
  [ -n "$cookie_name" ] || cookie_name="ihp_refresh"
  headers_lower="$(tr '[:upper:]' '[:lower:]' < "$headers_file" 2>/dev/null || true)"
  if [[ "$cookie_name" =~ ^[A-Za-z0-9_-]+$ ]]; then
    cookie_pattern="set-cookie:[[:space:]]*${cookie_name,,}=[^;[:space:]]+"
  else
    cookie_pattern="set-cookie:[[:space:]]*ihp_refresh=[^;[:space:]]+"
  fi

  case "$code" in
    200|201)
      if [ -z "$access_token" ]; then
        STATE_LOGIN="ÉCHEC (HTTP ${code}, jeton d'accès absent)"
        CHECK_FAILURES=$((CHECK_FAILURES + 1))
      elif ! [[ "$headers_lower" =~ $cookie_pattern ]]; then
        STATE_LOGIN="ÉCHEC (HTTP ${code}, cookie refresh absent)"
        CHECK_FAILURES=$((CHECK_FAILURES + 1))
      else
        # Le Bearer est placé dans un fichier 0600 : sa valeur ne figure ni dans
        # les arguments de curl ni dans le trap ERR, qui peut journaliser une
        # commande. Le fichier est supprimé à la fin de ce contrôle.
        if ! printf 'Authorization: Bearer %s\n' "$access_token" >"$auth_file"; then
          STATE_LOGIN="ÉCHEC (HTTP ${code}, préparation de l'authentification impossible)"
          CHECK_FAILURES=$((CHECK_FAILURES + 1))
        else
          profile_code="$(curl "${TLS_CURL_ARGS[@]}" -sS -o "$profile_file" -w '%{http_code}' \
            --max-time 25 --noproxy '*' --resolve "${PUBLIC_HOST}:443:127.0.0.1" \
            -H "@$auth_file" "https://${PUBLIC_HOST}/api/users/me" 2>/dev/null || true)"
          if [ "$profile_code" = "200" ] \
             && grep -Eq '"role"[[:space:]]*:[[:space:]]*"ADMIN"' "$profile_file"; then
            STATE_LOGIN="OK (HTTP ${code}, accessToken + cookie refresh, profil ADMIN HTTP 200)"
          else
            STATE_LOGIN="ÉCHEC (HTTP ${code}, profil ADMIN invalide — HTTP ${profile_code:-000})"
            CHECK_FAILURES=$((CHECK_FAILURES + 1))
          fi
        fi
      fi
      unset access_token
      ;;
    *)
      STATE_LOGIN="ÉCHEC (HTTP ${code:-000})"
      CHECK_FAILURES=$((CHECK_FAILURES + 1))
      ;;
  esac

  rm -f -- "$headers_file" "$body_file" "$profile_file" "$auth_file"
  rmdir -- "$login_tmp" 2>/dev/null || true
  ok "Connexion administrateur : ${STATE_LOGIN}"
}

run_checks() {
  step "Contrôles de santé"
  PG_USER="$(env_get PG_USER)"; PG_DB="$(env_get PG_DB)"

  if compose exec -T db pg_isready -U "$PG_USER" -d "$PG_DB" -q >/dev/null 2>&1; then
    STATE_DB="OK (PostgreSQL prêt)"; ok "Base de données : ${STATE_DB}"
  else
    STATE_DB="ÉCHEC"; CHECK_FAILURES=$((CHECK_FAILURES + 1)); warn "Base de données : ${STATE_DB}"
  fi

  local api_out
  api_out="$(compose exec -T api node -e "fetch('http://127.0.0.1:3001/api/health').then(async r=>{const j=await r.json().catch(()=>({}));console.log(r.status+' '+JSON.stringify(j));process.exit(r.ok?0:1)}).catch(e=>{console.log('ERR '+e.message);process.exit(1)})" 2>/dev/null || true)"
  if printf '%s' "$api_out" | grep -q '^200' \
     && printf '%s' "$api_out" | grep -q '"status":"ok"' \
     && printf '%s' "$api_out" | grep -q '"database":"ok"'; then
    STATE_API="OK (HTTP 200 — base joignable)"; ok "API : ${STATE_API}"
  else
    STATE_API="ÉCHEC (${api_out:-sans réponse})"; CHECK_FAILURES=$((CHECK_FAILURES + 1)); warn "API : ${STATE_API}"
  fi

  local web_out
  web_out="$(compose exec -T web node -e "fetch('http://127.0.0.1:3000/').then(r=>{console.log(r.status);process.exit(r.ok?0:1)}).catch(e=>{console.log('ERR '+e.message);process.exit(1)})" 2>/dev/null || true)"
  if printf '%s' "$web_out" | grep -qE '^[23][0-9][0-9]$'; then
    STATE_WEB="OK (HTTP ${web_out})"; ok "Web : ${STATE_WEB}"
  else
    STATE_WEB="ÉCHEC (${web_out:-sans réponse})"; CHECK_FAILURES=$((CHECK_FAILURES + 1)); warn "Web : ${STATE_WEB}"
  fi

  local https_code api_public
  # En ACME, -k est interdit : la validation du nom public et de la chaîne de
  # confiance fait partie du contrôle. Les autres modes utilisent leur mode de
  # certificat explicitement choisi par l'opérateur.
  init_tls_curl_args
  https_code="$(curl "${TLS_CURL_ARGS[@]}" -s -o /dev/null -w '%{http_code}' --max-time 20 --noproxy '*' \
    --resolve "${PUBLIC_HOST}:443:127.0.0.1" "https://${PUBLIC_HOST}/" 2>/dev/null || true)"
  [ -n "$https_code" ] || https_code="000"
  api_public="$(curl "${TLS_CURL_ARGS[@]}" -s -o /dev/null -w '%{http_code}' --max-time 20 --noproxy '*' \
    --resolve "${PUBLIC_HOST}:443:127.0.0.1" "https://${PUBLIC_HOST}/api/health" 2>/dev/null || true)"
  [ -n "$api_public" ] || api_public="000"
  local tls_line
  tls_line="$(echo | openssl s_client -connect 127.0.0.1:443 -servername "$PUBLIC_HOST" 2>/dev/null \
    | openssl x509 -noout -subject -issuer 2>/dev/null | tr '\n' ' ' || true)"
  case "$https_code" in
    2??|3??) ;;
    *)
      STATE_HTTPS="ÉCHEC (port 443 ou route publique indisponible, HTTP ${https_code})"
      CHECK_FAILURES=$((CHECK_FAILURES + 1))
      warn "HTTPS : ${STATE_HTTPS}"
      ;;
  esac
  if [ "$https_code" != "000" ] && case "$https_code" in 2??|3??) true ;; *) false ;; esac; then
    case "$tls_line" in
      *"Let's Encrypt"*|*"ZeroSSL"*)
        STATE_HTTPS="OK (certificat PUBLIC, HTTP ${https_code} sur /)"
        ;;
      *)
        if [ "$CODE_DIALI_TLS_MODE" = "acme" ]; then
          STATE_HTTPS="ÉCHEC (mode ACME mais certificat public absent)"
          CHECK_FAILURES=$((CHECK_FAILURES + 1))
        else
          STATE_HTTPS="OK (certificat interne auto-signé, HTTP ${https_code} sur / — le navigateur affichera un avertissement)"
        fi
        ;;
    esac
    ok "HTTPS : ${STATE_HTTPS}"
  fi
  if [ "$api_public" = "200" ]; then
    ok "Chaîne publique complète : /api/health → HTTP 200"
  else
    CHECK_FAILURES=$((CHECK_FAILURES + 1))
    warn "Chaîne publique : /api/health → HTTP ${api_public}"
  fi

  if docker info >/dev/null 2>&1; then
    STATE_DOCKER="OK ($(docker --version | cut -d, -f1), service actif, redémarrage automatique activé)"
    ok "Docker : ${STATE_DOCKER}"
  else
    STATE_DOCKER="ÉCHEC"; CHECK_FAILURES=$((CHECK_FAILURES + 1)); warn "Docker : ${STATE_DOCKER}"
  fi

  # Connexion administrateur de bout en bout (le mot de passe ne quitte pas ce shell)
  check_admin_login
}

print_report() {
  printf '\n%s================================================================%s\n' "$C_STEP" "$C_RESET"
  printf '%s  CODE DIALI — INSTALLATION TERMINÉE%s\n' "$C_STEP" "$C_RESET"
  printf '%s================================================================%s\n\n' "$C_STEP" "$C_RESET"
  printf '  Site web ............. %s/\n' "$PUBLIC_BASE_URL"
  printf '  Connexion ............ %s/auth\n' "$PUBLIC_BASE_URL"
  printf '  Manager .............. %s/manager\n' "$PUBLIC_BASE_URL"
  printf '  API (interne) ........ %s/api/health\n' "$PUBLIC_BASE_URL"
  printf '\n'
  printf '  HTTPS ................ %s\n' "$STATE_HTTPS"
  printf '  Docker ............... %s\n' "$STATE_DOCKER"
  printf '  Base de données ...... %s\n' "$STATE_DB"
  printf '  API .................. %s\n' "$STATE_API"
  printf '  Web .................. %s\n' "$STATE_WEB"
  printf '  Connexion admin ...... %s\n' "$STATE_LOGIN"
  printf '\n'
  printf '  Port public HTTPS .... 443\n'
  printf "  Port d'écoute interne  %s (modifiable par l'admin : /manager/ports)\n" "$CODE_DIALI_INTERNAL_PORT"
  printf '  Installation .......... %s\n' "$CODE_DIALI_DIR"
  printf '  Configuration/secrets . %s/deploy/.env (mode 600)\n' "$CODE_DIALI_DIR"
  printf '\n'
  printf '%s  À conserver hors du VPS :%s la clé ENCRYPTION_KEY (elle chiffre tous les\n' "$C_WARN" "$C_RESET"
  printf '  secrets en base : la perdre rend les secrets stockés illisibles.\n'
  printf "\n  Reprise : relancez la même commande — rien n'est jamais supprimé.\n"
  printf "  Coolify n'a pas été modifié (parcours autonome dédié).\n"
}

# =============================================================================
# 7. ENTRÉE
# =============================================================================
usage() {
  cat <<'EOF'
CODE DIALI — installateur une commande (Ubuntu / Debian, root).

  curl -fsSL https://raw.githubusercontent.com/code-diali/code-diali/installer-v1.0.0/install.sh | bash

Variables d'environnement (installation non interactive) :
  INSTALL_ADMIN_EMAIL     e-mail du nouvel administrateur
  INSTALL_ADMIN_PASSWORD  mot de passe (12 caractères minimum)
  INSTALL_PUBLIC_BASE_URL URL publique (https://domaine-ou-ip)
  CODE_DIALI_TLS_MODE     internal | acme | custom
  CODE_DIALI_DIR          répertoire d'installation (défaut /opt/code-diali)
  CODE_DIALI_INTERNAL_PORT port d'écoute interne (défaut 3443)
  CODE_DIALI_COMMIT       tag Git ou SHA complet du code applicatif
                           (défaut : tag v1.0.0, résolu en SHA avant téléchargement)
  CODE_DIALI_TARBALL_URL  source alternative du code applicatif (archive .tar.gz
                           en HTTP(S) : miroir, air-gap ou recette). Par défaut :
                           archive officielle du commit épinglé (SHA vérifié).
EOF
}

main() {
  if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then usage; exit 0; fi
  printf '\n%s  CODE DIALI — installation sur VPS vierge%s\n' "$C_STEP" "$C_RESET"
  printf '  Référence du code applicatif : %s\n' "$CODE_DIALI_COMMIT"
  printf '  Aucun token GitHub requis — aucun secret prérempli.\n\n'

  check_system
  install_base_packages
  check_network
  install_docker
  fetch_code
  collect_inputs
  choose_tls_mode
  setup_firewall
  run_base_install
  run_standalone
  run_checks
  if [ "$CHECK_FAILURES" -ne 0 ]; then
    unset ADMIN_PASSWORD
    die "${CHECK_FAILURES} contrôle(s) fonctionnel(s) ont échoué — installation NON validée."
  fi
  print_report
  unset ADMIN_PASSWORD
}

main "$@"
