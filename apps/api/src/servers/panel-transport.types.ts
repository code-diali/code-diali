// Contrats provider-agnostiques des transports de panneau serveur.
// Hestia / Coolify / Dokploy partagent le MÊME contrat : ce module est donc
// isolé du code d'implémentation et du code d'injection.
//
// RÔLE STRUCTUREL : ce module existe pour ROMPRE UN CYCLE D'IMPORT.
// `panel-transport.factory.ts` construit le transport du provider demandé
// (Coolify, Hestia OU Dokploy) ; `dokploy-transport.ts` implémente le contrat.
// Si le transport Dokploy importait ses types depuis la factory, on aurait
// factory → dokploy-transport → factory : à l'exécution, la classe abstraite
// pourrait être `undefined` au moment du `extends` (défaut de hoisting des
// classes). Les types + la classe abstraite vivent donc ICI, module neutre
// importé par les deux côtés, et la factory ré-exporte ce module pour que tous
// les imports existants (`from './panel-transport.factory'`) restent valides.

export type PanelKind = 'HESTIA' | 'COOLIFY' | 'DOKPLOY';

export interface PanelTarget {
  provider: PanelKind;
  baseUrl: string;
  // Jeton/clé d'accès DÉCHIFFRÉ (ServersService décrypte apiTokenEnc au moment
  // de la vérification — jamais transmis, jamais logué).
  token: string;
  // Utilisateur API (Hestia : « api » par défaut ; Coolify : non renseigné).
  user?: string | null;
  strictTls: boolean;
}

export interface PanelVerifyResult {
  ok: boolean;
  // Message clair à afficher dans l'UI (et dans panelDetail côté Server).
  // Exemples : "Coolify API : version 4.0.0-beta (OK, 213 ms)",
  //            "Hestia API : joignable + authentifié (98 ms)",
  //            "Jeton API rejeté (401)", "Connexion refusée", "Délai dépassé (8 000 ms)".
  detail: string;
  latencyMs?: number;
  version?: string;
  // Métriques auto-détectées par le panneau (Phase 9bis), best-effort :
  // Hestia `sysinfo` les expose ; Coolify n'a PAS d'endpoint de métriques fiable
  // => null (l'admin les saisira manuellement sur la carte serveur).
  metrics?: PanelMetrics | null;
}

// Métriques annoncées — toutes optionnelles ; une métrique null/absente n'est
// jamais appliquée par-dessus une valeur saisie manuellement (voir ServersService).
export interface PanelMetrics {
  ramMb?: number; // RAM totale (Mo)
  cpuCores?: number; // nombre de cœurs CPU
  diskGb?: number; // disque total (Go)
}

// ── Types neutralisés (provider-agnostiques) ───────────────────────────
// Remplacent les types préfixés Coolify pour usage partagé entre providers.

/**
 * Options de source/build propres à Dokploy (contrat live tRPC).
 * Ignorées par les autres providers : ce sont des CHAMPS OPTIONNELS, jamais
 * des valeurs obligatoires — un transport Coolify/Hestia les ignore.
 */
export interface DokploySourceOptions {
  /** Type de source chez Dokploy (github|docker|git|gitlab|bitbucket|gitea|drop). */
  sourceType?: 'github' | 'docker' | 'git' | 'gitlab' | 'bitbucket' | 'gitea' | 'drop';
  /** Type de build chez Dokploy (dockerfile|heroku_buildpacks|paketo_buildpacks|nixpacks|static|railpack). */
  buildType?: 'dockerfile' | 'heroku_buildpacks' | 'paketo_buildpacks' | 'nixpacks' | 'static' | 'railpack';
  /** Type de domaine chez Dokploy (compose|application|preview). */
  domainType?: 'compose' | 'application' | 'preview';
}

/** Entrée de création d'une application Git (provider-agnostique). */
export interface GitAppInput extends DokploySourceOptions {
  repoUrl: string;
  branch: string;
  serviceName: string;
  buildPack?: string;
  appName?: string;
  projectUuid?: string;
  serverUuid?: string;
  publishDirectory?: string;
  isStatic?: boolean;
  baseDirectory?: string;
  buildCommand?: string;
  installCommand?: string;
  dockerfileLocation?: string;
  dockerComposeLocation?: string;
  exposedPort?: string | number;
  environment?: Record<string, string>;
}

/** Limites Docker d'une application (provider-agnostique). */
export interface AppLimits {
  cpus?: string;
  memory?: string;
}

/** Résultat de création d'application (provider-agnostique). */
export interface GitAppResult {
  uuid: string;
}

/** Statut de déploiement brut (provider-agnostique). */
export interface DeploymentStatusResult {
  rawStatus: string;
  detail?: string;
}

/** Projet du provider (provider-agnostique). */
export interface Project {
  uuid: string;
  name: string;
  description?: string | null;
}

/** Entrée de création de projet (provider-agnostique). */
export interface CreateProjectInput {
  name: string;
  description?: string | null;
  serverUuid?: string;
}

/** Info minimale d'un serveur du provider (provider-agnostique). */
export interface ServerInfo {
  uuid: string;
  name: string;
  ip?: string | null;
}


// ── Alias rétro-compatibles (Coolify inchangé) ─────────────────────────
// Les anciens noms préfixés « Coolify » restent exportés (alias de type) :
// aucun appelant historique ne change, la compatibilité Coolify est intacte.

/** @deprecated Utiliser `GitAppInput` — alias rétro-compatible pour Coolify. */
export type CoolifyGitAppInput = GitAppInput;
/** @deprecated Utiliser `GitAppResult` — alias rétro-compatible pour Coolify. */
export type CoolifyGitAppResult = GitAppResult;
/** @deprecated Utiliser `AppLimits` — alias rétro-compatible pour Coolify. */
export type CoolifyAppLimits = AppLimits;
/** @deprecated Utiliser `DeploymentStatusResult` — alias rétro-compatible pour Coolify. */
export type CoolifyDeploymentStatusResult = DeploymentStatusResult;
/** @deprecated Utiliser `Project` — alias rétro-compatible pour Coolify. */
export type CoolifyProject = Project;
/** @deprecated Utiliser `CreateProjectInput` — alias rétro-compatible pour Coolify. */
export type CoolifyCreateProjectInput = CreateProjectInput;
/** @deprecated Utiliser `ServerInfo` — alias rétro-compatible pour Coolify. */
export type CoolifyServerInfo = ServerInfo;

/** Timeout par défaut des appels panneau (network + lecture). */
export const PANEL_TIMEOUT_MS = 8_000;

export abstract class PanelTransport {
  abstract verify(target: PanelTarget): Promise<PanelVerifyResult>;

  // Phase 10bis — déploiement (provider-agnostique ; Hestia lève une erreur).
  abstract createGitApp(
    target: PanelTarget,
    input: GitAppInput,
  ): Promise<GitAppResult>;
  abstract deployApp(target: PanelTarget, uuid: string): Promise<void>;
  /** Applique les limites ressources (RAM/CPU) à une application. */
  abstract applyAppLimits(
    target: PanelTarget,
    uuid: string,
    limits: AppLimits,
  ): Promise<void>;
  /** Applique des variables d'environnement de BUILD à l'app (Phase 16,
   *  best-effort — un échec n'annule pas le déploiement). */
  abstract setAppEnvironment(
    target: PanelTarget,
    uuid: string,
    env: Record<string, string>,
  ): Promise<void>;
  /** Réconciliation du port runtime d'un backend servé : pose le port
   *  RÉSOLU exposé/routé par le provider ET la variable runtime
   *  `PORT` à la MÊME valeur, pour que le process écoute exactement là où le proxy
   *  route. Générique — s'applique à tout backend Node, indépendant du dépôt/build
   *  pack. La valeur `port` DOIT être résolue en amont (source de vérité provider
   *  puis contrat build-pack) : cette méthode ne devine jamais un port. */
  abstract applyNodePort(
    target: PanelTarget,
    uuid: string,
    port: number,
  ): Promise<void>;
  /** Résolution du port EFFECTIVEMENT exposé/routé par le provider pour une app.
   *  Retourne un entier positif si le provider peut le déterminer, sinon `null` —
   *  JAMAIS une valeur inventée. La connaissance de sa propre config reste au
   *  provider/transport : les futurs providers implémentent leur mécanisme. */
  abstract resolveExposedPort(target: PanelTarget, uuid: string): Promise<number | null>;
  abstract deploymentStatus(
    target: PanelTarget,
    uuid: string,
  ): Promise<DeploymentStatusResult>;
  /** Supprime une application — libère le quota quand le client supprime son app.
   *  Best-effort côté service : l'échec réseau n'empêche pas la suppression locale. */
  abstract deleteApplication(target: PanelTarget, uuid: string): Promise<void>;

  // Q5 (GO item 5) — suspension/réactivation RÉVERSIBLES d'une application :
  // arrêt/relance du conteneur via le panneau, JAMAIS de suppression de
  // ressources ni de données. Un panneau sans cette capacité lève une erreur
  // EXPLICITE (blocage visible, jamais de faux succès).
  /** Arrêt réversible de l'application (GO : « arrêt réversible des
   *  applications concernées »). Aucune suppression. */
  abstract stopApplication(target: PanelTarget, uuid: string): Promise<void>;
  /** Relance de l'application suspendue (GO : « réactivation contrôlée »). */
  abstract startApplication(target: PanelTarget, uuid: string): Promise<void>;

  // Phase 13 — projets (provider-agnostique).
  abstract listProjects(target: PanelTarget): Promise<Project[]>;
  /** Liste les serveurs du provider (uuid + nom). Utilisée pour AUTO-DÉTECTER le
   *  serveur cible. Best-effort : un panneau sans endpoint fiable ou un échec
   *  ne bloque jamais le déploiement. */
  abstract listServers(target: PanelTarget): Promise<ServerInfo[]>;
  abstract createProject(
    target: PanelTarget,
    input: CreateProjectInput,
  ): Promise<{ uuid: string; name: string }>;

  // Store — provision d'un domaine custom sur une app (Bloc D). Pose
  // le fqdn livré au client comme domaine de l'app ; best-effort côté service.
  //
  // `port` est OPTIONNEL : c'est le port RÉSOLU en amont (source provider puis
  // contrat build-pack). Les providers qui portent le port SUR LE DOMAINE
  // (Dokploy) l'utilisent à la création du domaine ; les autres (Coolify, qui
  // expose le port via `ports_exposes`) l'ignorent. Jamais de valeur inventée.
  abstract setAppDomain(
    target: PanelTarget,
    uuid: string,
    domain: string,
    port?: number,
  ): Promise<void>;

  /**
   * Store — pose PLUSIEURS domaines publics sur la MÊME application (GO P2-B,
   * transition de domaine) : l'ancien domaine est conservé tant que le
   * nouveau n'est pas provablement servi.
   */
  abstract setAppDomains(
    target: PanelTarget,
    uuid: string,
    domains: string[],
    port?: number,
  ): Promise<void>;
}
