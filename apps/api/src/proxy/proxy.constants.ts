/**
 * GO D5 — contrat du mode AUTONOME (HTTPS public :443 + port d'écoute INTERNE
 * configurable par l'admin).
 *
 * Ce module est PUR (aucun import Nest) : il porte la DÉTECTION de mode, les
 * BORNES de port et les NOMS de fichiers du protocole de transport. Il est
 * donc testable sans Nest ni base de données.
 *
 * DÉTECTION — marqueur POSITIF explicite (jamais d'inférence) :
 *   - `INSTALL_MODE=standalone` doit être présent dans l'environnement ;
 *   - le fichier marqueur d'installation doit contenir exactement `standalone`.
 *   Les DEUX conditions sont exigées. Toute autre situation (variable absente,
 *   valeur inconnue, marqueur absent, marqueur différent, désaccord entre les
 *   deux) ⇒ mode `managed` (défaut SÛR) : aucun proxy autonome n'est démarré
 *   et le port interne n'est pas modifiable. Le mode n'est JAMAIS déduit de
 *   l'absence d'une variable ou d'un port.
 *
 * TRANSPORT — 4 fichiers `key=value` sur un volume dédié (écriture atomique
 * par l'API, lecture/écriture par les conteneurs edge/internal) :
 *   - `internal-port.request` : demande de l'API (port, requestId, horodatage) ;
 *   - `internal-port.active`  : port réellement en écoute (container internal) ;
 *   - `internal-port.applied` : port routé par l'edge public (container edge) ;
 *   - `internal-port.error`   : dernier échec (port occupé, bind impossible).
 */

export type InstallMode = 'standalone' | 'managed';

export const INSTALL_MODE_STANDALONE = 'standalone';
export const INSTALL_MODE_MANAGED = 'managed';

/** Noms des variables d'environnement (lues via ConfigService, pas process.env). */
export const PROXY_ENV_KEYS = {
  /** `standalone` | `managed` — POSITIF, jamais inféré. */
  installMode: 'INSTALL_MODE',
  /** Répertoire du protocole de fichiers (volume dédié du mode autonome). */
  stateDir: 'PROXY_STATE_DIR',
  /** Fichier marqueur d'installation (contenu attendu : `standalone`). */
  modeMarker: 'PROXY_MODE_MARKER',
  /** Port d'écoute interne par défaut (avant toute demande admin). */
  internalPort: 'PROXY_INTERNAL_PORT',
  /** Port public de l'edge (443 en mode autonome). */
  publicPort: 'PROXY_PUBLIC_PORT',
  /** Nom d'hôte réseau du listener interne (service docker `cdiali-internal`). */
  internalHost: 'PROXY_INTERNAL_HOST',
  /** Nom d'hôte réseau de l'edge public (service docker `cdiali-edge`). */
  edgeHost: 'PROXY_EDGE_HOST',
} as const;

/** Fichiers du protocole de basculement (sur le volume de transport dédié). */
export const PROXY_STATE_FILES = {
  request: 'internal-port.request',
  active: 'internal-port.active',
  applied: 'internal-port.applied',
  error: 'internal-port.error',
} as const;

/** Port d'écoute interne par défaut (3443 — reprise de l'existant préprod). */
export const DEFAULT_INTERNAL_PORT = 3443;
/** Port public de l'edge autonome. */
export const DEFAULT_PUBLIC_PORT = 443;
/** Répertoire de transport par défaut (volume `cdiali-proxy` dans le conteneur). */
export const DEFAULT_STATE_DIR = '/var/lib/code-diali/proxy';
/** Fichier marqueur par défaut (monté en lecture seule depuis l'hôte). */
export const DEFAULT_MODE_MARKER = '/etc/code-diali/state/install-mode';
/** Hôte réseau du listener interne (service compose du mode autonome). */
export const DEFAULT_INTERNAL_HOST = 'cdiali-internal';
/** Hôte réseau de l'edge public (service compose du mode autonome). */
export const DEFAULT_EDGE_HOST = 'cdiali-edge';

/** Bornes du port d'écoute interne (hors ports privilégiés, hors 0/65535). */
export const INTERNAL_PORT_BOUNDS = { min: 1024, max: 65535 } as const;

/**
 * Ports RÉSERVÉS par la stack autonome : jamais un port d'écoute interne
 * (80/443 = edge public, 3000 = web, 3001 = api, 5432 = postgres,
 * 2019 = admin API Caddy interne au conteneur).
 */
export const RESERVED_INTERNAL_PORTS: readonly number[] = [80, 443, 3000, 3001, 5432, 2019];

export interface InstallModeResolution {
  mode: InstallMode;
  /** Identifiant stable de la décision (affiché dans l'UI et les logs). */
  reason: string;
  standalone: boolean;
}

/**
 * Résolution DÉTERMINISTE du mode d'installation.
 *
 * `standalone` EXIGE `INSTALL_MODE=standalone` ET un marqueur dont le contenu
 * (trimé, minuscules) vaut exactement `standalone`. Sinon : `managed`.
 * Le motif retourné est stable (tests + UI) :
 *   - `standalone_confirmed` : les deux marqueurs sont positifs et concordants ;
 *   - `install_mode_absent`   : `INSTALL_MODE` absent/vide ;
 *   - `install_mode_unknown`  : `INSTALL_MODE` présent mais non reconnu ;
 *   - `install_mode_managed`  : `INSTALL_MODE=managed|coolify` (explicite) ;
 *   - `marker_absent`         : marqueur illisible/absent ;
 *   - `marker_mismatch`       : marqueur lisible mais contenu ≠ `standalone`.
 */
export function resolveInstallMode(input: {
  envMode?: string | null;
  markerContent?: string | null;
}): InstallModeResolution {
  const env = (input.envMode ?? '').trim().toLowerCase();
  const marker = (input.markerContent ?? '').trim().toLowerCase();

  if (env !== INSTALL_MODE_STANDALONE) {
    if (env === '') {
      return { mode: INSTALL_MODE_MANAGED, reason: 'install_mode_absent', standalone: false };
    }
    if (env === INSTALL_MODE_MANAGED || env === 'coolify') {
      return { mode: INSTALL_MODE_MANAGED, reason: 'install_mode_managed', standalone: false };
    }
    return { mode: INSTALL_MODE_MANAGED, reason: 'install_mode_unknown', standalone: false };
  }

  if (marker === '') {
    return { mode: INSTALL_MODE_MANAGED, reason: 'marker_absent', standalone: false };
  }
  if (marker !== INSTALL_MODE_STANDALONE) {
    return { mode: INSTALL_MODE_MANAGED, reason: 'marker_mismatch', standalone: false };
  }
  return { mode: INSTALL_MODE_STANDALONE, reason: 'standalone_confirmed', standalone: true };
}

/**
 * Validation du port d'écoute interne. Retourne la liste des anomalies
 * (vide = valide). Mêmes bornes que le DTO (double protection).
 */
export function validateInternalPort(port: number): string[] {
  const issues: string[] = [];
  if (!Number.isInteger(port)) {
    issues.push('le port doit être un entier');
    return issues;
  }
  if (port < INTERNAL_PORT_BOUNDS.min || port > INTERNAL_PORT_BOUNDS.max) {
    issues.push(
      `le port doit être compris entre ${INTERNAL_PORT_BOUNDS.min} et ${INTERNAL_PORT_BOUNDS.max}`,
    );
  }
  if (RESERVED_INTERNAL_PORTS.includes(port)) {
    issues.push(`le port ${port} est réservé par la stack (edge/web/api/db/caddy-admin)`);
  }
  return issues;
}

