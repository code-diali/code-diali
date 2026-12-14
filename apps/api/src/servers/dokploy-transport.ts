// Dokploy Transport ────────────────────────────────────────────────────
// Implémentation du contrat live Dokploy (tRPC + header `x-api-key`).
//
// TRANSPORT : tRPC HTTP — `GET|POST /api/trpc/<proc>?input=<json>`,
//             authentification par l'header `x-api-key`.
// PROCÉDURES : project.all, project.create, environment.byProjectId,
//   application.create, application.saveGitProvider, application.saveBuildType,
//   application.saveEnvironment, application.update, application.deploy,
//   application.one, application.stop, application.start, application.delete,
//   domain.create
// STATUTS : `idle` | `running` | `done` | `error`
//   ⚠️ `running` = BUILD EN COURS — ce n'est PAS « l'application est en ligne ».
//   Le mapping vers DeploymentStatus est fait côté service (provider-aware).
// ENV : `env` = chaîne « KEY=VALUE » (une paire par ligne).
// PORT : porté par le DOMAINE (`domain.create`, relu via `application.one` →
//   `domains[].port`) — PAS par `application.update.ports`.
// LISTE DES SERVEURS : Dokploy n'expose pas d'équivalent de `server.all` →
//   `listServers()` renvoie une liste VIDE (jamais de valeur inventée).
//
// PROTECTION DES SECRETS :
//   • la clé API voyage UNIQUEMENT dans l'header `x-api-key` — jamais dans l'URL,
//     jamais dans un log, jamais dans le dépôt ;
//   • aucune URL, aucun header et aucun corps de REQUÊTE n'est journalisé ;
//   • les messages d'erreur ne citent que le statut HTTP et un extrait borné du
//     corps de RÉPONSE ; le nom du moteur y est neutralisé (« Panneau ») pour
//     ne jamais fuiter vers le client final (le nom du provider est une donnée
//     d'administration, pas une information client).
//
// STRUCTURE : ce module importe SES CONTRATS dans `./panel-transport.types` et
// SES helpers HTTP dans `./panel-http` — JAMAIS depuis `./panel-transport.factory`
// (qui construit ce transport) : ce serait un cycle d'import.

import { Injectable } from '@nestjs/common';
import {
  AppLimits,
  CreateProjectInput,
  DeploymentStatusResult,
  GitAppInput,
  GitAppResult,
  PanelTarget,
  PanelTransport,
  PanelVerifyResult,
  Project,
  ServerInfo,
  PANEL_TIMEOUT_MS,
} from './panel-transport.types';
import { httpRequest, networkDetail } from './panel-http';

/** Types de build Dokploy (contrat live). */
type DokployBuildType =
  | 'dockerfile'
  | 'heroku_buildpacks'
  | 'paketo_buildpacks'
  | 'nixpacks'
  | 'static'
  | 'railpack';

/** Domaine d'une application Dokploy (porte le port routé). */
interface DokployDomain {
  id?: string;
  /** CONTRAT LIVE : le champ est `host` (et non `domain`). */
  host?: string;
  port?: number | string | null;
}

/** URL tRPC d'une procédure. */
function trpcUrl(baseUrl: string, procedure: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return `${base}/api/trpc/${procedure}`;
}

/**
 * Requête tRPC.
 *
 * TRANSPORT RÉEL Dokploy (v0.31.x, `@trpc/server` 11) : l'input voyage dans une
 * ENVELOPPE `{"json": <input>}` — en query string pour les QUERIES (GET), dans
 * le corps JSON pour les MUTATIONS (POST). Envoyer l'input brut est rejeté par
 * le serveur (`expected object, received undefined`) : l'enveloppe est donc
 * obligatoire.
 *
 * ⚠️ SÉPARATION STRICTE : une MUTATION n'envoie son input QUE dans le corps.
 * Le recopier dans la query string exposerait les variables d'environnement
 * (donc des SECRETS) dans l'URL — URL journalisée par le panneau, les proxies
 * et les outils de monitoring. Le corps n'est jamais mis en cache ni journalisé
 * par ce transport (cf. `panel-http.ts` : aucune requête n'est journalisée).
 *
 * La clé API est dans l'header `x-api-key` : elle ne transite JAMAIS par l'URL.
 */
async function doTrpcRequest(
  method: 'GET' | 'POST',
  baseUrl: string,
  token: string,
  strictTls: boolean,
  timeoutMs: number,
  procedure: string,
  input?: Record<string, unknown>,
): Promise<{ status: number; body: string }> {
  const headers: Record<string, string> = {
    'x-api-key': token,
    'Content-Type': 'application/json',
    'User-Agent': 'iCodePanel/1.0',
  };
  if (method === 'GET') {
    // QUERY : l'input est porté par la query string, dans l'enveloppe tRPC.
    const query =
      input !== undefined
        ? `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`
        : '';
    return httpRequest(
      'GET',
      `${trpcUrl(baseUrl, procedure)}${query}`,
      headers,
      strictTls,
      timeoutMs,
    );
  }
  // MUTATION : l'input est porté par le CORPS JSON, dans l'enveloppe tRPC.
  return httpRequest(
    'POST',
    trpcUrl(baseUrl, procedure),
    headers,
    strictTls,
    timeoutMs,
    JSON.stringify({ json: input ?? {} }),
  );
}

/** Extrait le `json` de la réponse tRPC (`result.data.json`), sinon null. */
function trpcJson(body: string): unknown {
  try {
    const parsed = JSON.parse(body) as { result?: { data?: { json?: unknown } } };
    return parsed?.result?.data?.json ?? null;
  } catch {
    return null;
  }
}

/** Un port est valide s'il est un entier strictement positif ≤ 65535. */
function toPort(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isInteger(n) || n <= 0 || n > 65535) return null;
  return n;
}

/** Extrait un extrait borné d'un corps de réponse (jamais de secret). */
function snippet(body: string): string {
  const raw = String(body ?? '').trim();
  if (!raw) return '';
  return raw.length > 200 ? `${raw.slice(0, 200)}…` : raw;
}


@Injectable()
export class DokployTransport extends PanelTransport {
  constructor(private readonly timeoutMs: number = PANEL_TIMEOUT_MS) {
    super();
  }

  /**
   * Vérifie la joignabilité + l'authentification du panneau.
   * `project.all` est la lecture la plus légère qui prouve les deux (le token
   * invalide ⇒ 401/403). Aucune donnée de projet n'est exposée au client.
   */
  async verify(target: PanelTarget): Promise<PanelVerifyResult> {
    const started = Date.now();
    try {
      const { status } = await doTrpcRequest(
        'GET',
        target.baseUrl,
        target.token,
        target.strictTls,
        this.timeoutMs,
        'project.all',
      );
      const ms = Date.now() - started;
      if (status === 200) {
        return {
          ok: true,
          detail: `Panneau API : joignable + authentifié (${ms} ms)`,
          latencyMs: ms,
          // Dokploy n'expose pas de version via l'API publique (les métriques
          // restent saisies manuellement par l'admin, comme pour Coolify).
          metrics: null,
        };
      }
      if (status === 401 || status === 403) {
        return { ok: false, detail: `Jeton API rejeté (${status})` };
      }
      return { ok: false, detail: `Panneau API : HTTP ${status}` };
    } catch (err) {
      return {
        ok: false,
        detail: `Panneau API : ${networkDetail(err as NodeJS.ErrnoException, this.timeoutMs)}`,
      };
    }
  }

  /**
   * Résout l'UUID du projet cible : celui demandé, sinon le PREMIER projet
   * disponible (Dokploy n'expose pas de « projet par défaut » comme Coolify).
   * Aucune valeur inventée : sans projet, l'appel échoue explicitement.
   */
  private async resolveProjectUuid(target: PanelTarget, projectUuid?: string): Promise<string> {
    if (projectUuid) return projectUuid;
    const { status, body } = await doTrpcRequest(
      'GET',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'project.all',
    );
    if (status !== 200) {
      throw new Error(`Panneau API : liste des projets indisponible (HTTP ${status}).`);
    }
    const projects = trpcJson(body);
    if (!Array.isArray(projects) || projects.length === 0) {
      throw new Error('Panneau API : aucun projet disponible.');
    }
    const first = projects[0] as { projectId?: unknown; id?: unknown };
    const id =
      typeof first?.projectId === 'string'
        ? first.projectId
        : typeof first?.id === 'string'
          ? first.id
          : '';
    if (!id) {
      throw new Error('Panneau API : aucun projet disponible.');
    }
    return id;
  }

  /**
   * Résout l'ENVIRONNEMENT cible d'un projet.
   *
   * CONTRAT RÉEL : `application.create` exige `environmentId` (le projet n'est
   * pas accepté seul). On lit `environment.byProjectId` et on retient
   * l'environnement `isDefault`, sinon le premier. Sans environnement, la
   * création échoue explicitement (jamais d'application « orpheline »).
   */
  private async resolveEnvironmentId(
    target: PanelTarget,
    projectUuid: string,
  ): Promise<string> {
    const { status, body } = await doTrpcRequest(
      'GET',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'environment.byProjectId',
      { projectId: projectUuid },
    );
    if (status !== 200) {
      throw new Error(
        `Panneau API : environnements du projet indisponibles (HTTP ${status}).`,
      );
    }
    const envs = trpcJson(body);
    if (!Array.isArray(envs) || envs.length === 0) {
      throw new Error("Panneau API : le projet ne contient aucun environnement.");
    }
    const list = envs as Array<{ environmentId?: unknown; isDefault?: unknown }>;
    const chosen = list.find((e) => e?.isDefault === true) ?? list[0];
    const id = typeof chosen?.environmentId === 'string' ? chosen.environmentId : '';
    if (!id) {
      throw new Error("Panneau API : environnement par défaut introuvable.");
    }
    return id;
  }

  /**
   * Traduit le build pack générique en type de build Dokploy.
   * `dockercompose` n'a pas d'équivalent « application » dans le contrat live :
   * on REFUSE explicitement (jamais un build silencieusement différent).
   */
  private resolveBuildType(input: GitAppInput): DokployBuildType {
    if (input.buildType) return input.buildType;
    const pack = (input.buildPack ?? 'nixpacks').toLowerCase();
    if (pack === 'static') return 'static';
    if (pack === 'dockerfile') return 'dockerfile';
    if (pack === 'nixpacks') return 'nixpacks';
    throw new Error(
      `Type de build non pris en charge par ce moteur d'hébergement : ${pack}.`,
    );
  }


  /**
   * Crée l'application (flux tRPC multi-étapes, contrat RÉEL Dokploy v0.31) :
   *   1. résolution du projet cible (`project.all` → `projectId`) ;
   *   2. résolution de l'ENVIRONNEMENT du projet (`environment.byProjectId`) —
   *      `application.create` l'exige ;
   *   3. `application.create` (renvoie `applicationId`) ;
   *   4. `application.saveGitProvider` (dépôt Git personnalisé : `customGitUrl`,
   *      `customGitBranch`, `customGitBuildPath`) ;
   *   5. `application.saveBuildType` (`buildType`, `publishDirectory`,
   *      `dockerfile`) ;
   *   6. `application.saveEnvironment` (si variables d'environnement).
   *
   * Chaque étape VÉRIFIE son statut HTTP : une étape refusée interrompt la
   * création (jamais d'application « à moitié » que l'on croirait prête).
   *
   * Le PORT n'est PAS posé ici : chez Dokploy, il est porté par le domaine
   * (cf. `setAppDomains`).
   */
  async createGitApp(target: PanelTarget, input: GitAppInput): Promise<GitAppResult> {
    // Le type de build est résolu AVANT toute mutation distante : un pack non
    // pris en charge ne doit laisser AUCUNE application « à moitié » créée.
    const buildType = this.resolveBuildType(input);
    const projectUuid = await this.resolveProjectUuid(target, input.projectUuid);
    const environmentId = await this.resolveEnvironmentId(target, projectUuid);
    const appName = input.appName ?? input.serviceName;

    const createRes = await doTrpcRequest(
      'POST',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'application.create',
      {
        name: appName,
        description: input.serviceName,
        environmentId,
        // Le dépôt est TOUJOURS posé via `saveGitProvider` (Git personnalisé) :
        // c'est la seule voie qui accepte une URL de dépôt sans connexion
        // préalable d'un fournisseur Git (GitHub App, GitLab, …) côté panneau.
        sourceType: 'git',
      },
    );
    if (createRes.status !== 200 && createRes.status !== 201) {
      throw new Error(
        `Panneau API : création de l'application refusée (HTTP ${createRes.status})${
          snippet(createRes.body) ? ` — ${snippet(createRes.body)}` : ''
        }`,
      );
    }
    const created = trpcJson(createRes.body) as {
      applicationId?: unknown;
      id?: unknown;
    } | null;
    const appUuid =
      typeof created?.applicationId === 'string'
        ? created.applicationId
        : typeof created?.id === 'string'
          ? created.id
          : '';
    if (!appUuid) {
      throw new Error("Panneau API : réponse de création sans identifiant d'application.");
    }

    const gitRes = await doTrpcRequest(
      'POST',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'application.saveGitProvider',
      {
        applicationId: appUuid,
        customGitUrl: input.repoUrl,
        // CONTRAT LIVE (`apiSaveGitProvider`) : `customGitBranch` est OBLIGATOIRE
        // (`.extend({ customGitBranch: branchField })` — regex de branche valide).
        customGitBranch: input.branch || 'main',
        // `customGitBuildPath` est un CHEMIN DE BUILD SÛR (refine `isSafeBuildPath`).
        customGitBuildPath: input.baseDirectory
          ? `/${input.baseDirectory.replace(/^\/+|\/+$/g, '')}`
          : '/',
        watchPaths: [],
        // `enableSubmodules` est OPTIONNEL après le `.merge()` final (il redevient
        // `z.boolean().optional()`) : on l'OMET plutôt que d'imposer une valeur.
        // La colonne DB est `notNull().default(false)` ⇒ l'absence de champ
        // laisse la valeur par défaut de la colonne, jamais une valeur inventée.
      },
    );
    if (gitRes.status !== 200 && gitRes.status !== 201) {
      throw new Error(
        `Panneau API : source Git refusée (HTTP ${gitRes.status})${
          snippet(gitRes.body) ? ` — ${snippet(gitRes.body)}` : ''
        }`,
      );
    }

    // CONTRAT LIVE (`apiSaveBuildType`) : les 7 champs listés sont
    // OBLIGATOIRES (Zod) — `publishDirectory` / `isStaticSpa` restent
    // facultatifs (issus d'un `.merge()` sans `.required()`).
    //   • `dockerfile`        : chemin de build sûr (défaut base : « Dockerfile »)
    //   • `dockerContextPath` / `dockerBuildStage` : nullables
    //   • `herokuVersion` (« 24 ») / `railpackVersion` (« 0.15.4 ») : valeurs
    //     par DÉFAUT de la colonne (contrat DB), donc jamais inventées.
    const buildInput: Record<string, unknown> = {
      applicationId: appUuid,
      buildType,
      dockerfile: input.dockerfileLocation ?? 'Dockerfile',
      dockerContextPath: null,
      dockerBuildStage: null,
      herokuVersion: '24',
      railpackVersion: '0.15.4',
    };
    if (buildType === 'static') {
      buildInput.publishDirectory = input.publishDirectory ?? '/';
      if (typeof input.isStatic === 'boolean') {
        buildInput.isStaticSpa = input.isStatic;
      }
    }
    const buildRes = await doTrpcRequest(
      'POST',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'application.saveBuildType',
      buildInput,
    );
    if (buildRes.status !== 200 && buildRes.status !== 201) {
      throw new Error(
        `Panneau API : type de build refusé (HTTP ${buildRes.status})${
          snippet(buildRes.body) ? ` — ${snippet(buildRes.body)}` : ''
        }`,
      );
    }

    if (input.environment && Object.keys(input.environment).length > 0) {
      await this.setAppEnvironment(target, appUuid, input.environment);
    }

    return { uuid: appUuid };
  }


  /** Déclenche le build/déploiement de l'application. */
  async deployApp(target: PanelTarget, uuid: string): Promise<void> {
    const { status, body } = await doTrpcRequest(
      'POST',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'application.deploy',
      { applicationId: uuid },
    );
    if (status !== 200 && status !== 201 && status !== 204) {
      throw new Error(
        `Panneau API : déploiement refusé (HTTP ${status})${
          snippet(body) ? ` — ${snippet(body)}` : ''
        }`,
      );
    }
  }

  /** Applique les limites ressources (CPU/RAM) de l'application. */
  async applyAppLimits(target: PanelTarget, uuid: string, limits: AppLimits): Promise<void> {
    const body: Record<string, unknown> = { applicationId: uuid };
    if (limits.cpus !== undefined) body.cpuLimit = String(limits.cpus);
    if (limits.memory !== undefined) body.memoryLimit = String(limits.memory);
    if (Object.keys(body).length === 1) return;
    const { status, body: resp } = await doTrpcRequest(
      'POST',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'application.update',
      body,
    );
    if (status !== 200 && status !== 204) {
      throw new Error(
        `Panneau API : application des limites refusée (HTTP ${status})${
          snippet(resp) ? ` — ${snippet(resp)}` : ''
        }`,
      );
    }
  }

  /**
   * Pose les variables d'environnement de l'application.
   * Contrat live : `env` est une CHAÎNE « KEY=VALUE » (une paire par ligne).
   */
  async setAppEnvironment(
    target: PanelTarget,
    uuid: string,
    env: Record<string, string>,
  ): Promise<void> {
    if (!env || Object.keys(env).length === 0) return;
    const envString = Object.entries(env)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n');
    const { status, body } = await doTrpcRequest(
      'POST',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'application.saveEnvironment',
      { applicationId: uuid, env: envString, buildArgs: '', buildSecrets: '', createEnvFile: true },
    );
    if (status !== 200 && status !== 201 && status !== 204) {
      throw new Error(
        `Panneau API : variables d'environnement refusées (HTTP ${status})${
          snippet(body) ? ` — ${snippet(body)}` : ''
        }`,
      );
    }
  }

  /** Relit les domaines de l'application (le port y est porté). */
  private async readDomains(target: PanelTarget, uuid: string): Promise<DokployDomain[]> {
    const { status, body } = await doTrpcRequest(
      'GET',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'application.one',
      { applicationId: uuid },
    );
    if (status !== 200) return [];
    const app = trpcJson(body) as { domains?: unknown } | null;
    const domains = app?.domains;
    return Array.isArray(domains) ? (domains as DokployDomain[]) : [];
  }

  /**
   * Réconciliation du port runtime.
   *
   * CHEZ DOKPLOY, LE PORT EST PORTÉ PAR LE DOMAINE (pas par l'application) :
   * on pose donc la variable runtime `PORT` (pour que le process écoute au bon
   * endroit) et on VÉRIFIE que le(s) domaine(s) portent bien ce port. Une
   * incohérence est une ERREUR EXPLICITE (fail-closed) : mieux vaut un
   * diagnostic visible qu'un routage silencieux vers un mauvais port.
   */
  async applyNodePort(target: PanelTarget, uuid: string, port: number): Promise<void> {
    await this.setAppEnvironment(target, uuid, { PORT: String(port) });
    const domains = await this.readDomains(target, uuid);
    const ports = [
      ...new Set(
        domains
          .map((d) => toPort(d?.port))
          .filter((p): p is number => p !== null),
      ),
    ];
    if (ports.length > 1) {
      throw new Error(
        `Panneau API : ports de domaine incohérents (${ports.join(', ')}) — port attendu ${port}.`,
      );
    }
    if (ports.length === 1 && ports[0] !== port) {
      throw new Error(
        `Panneau API : le port du domaine (${ports[0]}) ne correspond pas au port résolu (${port}).`,
      );
    }
  }

  /**
   * Port EFFECTIVEMENT routé, lu sur le domaine (source de vérité Dokploy).
   * `null` si le provider ne le révèle pas (jamais de valeur inventée).
   */
  async resolveExposedPort(target: PanelTarget, uuid: string): Promise<number | null> {
    let domains: DokployDomain[];
    try {
      domains = await this.readDomains(target, uuid);
    } catch {
      // Port EXPOSÉ inconnu (panneau injoignable ou saturé) : `null` assumé —
      // jamais de valeur inventée (le contrat l'autorise explicitement).
      return null;
    }
    const ports = [
      ...new Set(
        domains
          .map((d) => toPort(d?.port))
          .filter((p): p is number => p !== null),
      ),
    ];
    return ports.length === 1 ? ports[0] : null;
  }

  /**
   * Statut BRUT de l'application (contrat live : `idle` | `running` | `done` |
   * `error`). RAPPEL CRUCIAL : `running` signifie « BUILD EN COURS », PAS
   * « application en ligne » — le mapping provider-aware est fait côté service.
   */
  async deploymentStatus(target: PanelTarget, uuid: string): Promise<DeploymentStatusResult> {
    let status: number;
    let body: string;
    try {
      ({ status, body } = await doTrpcRequest(
        'GET',
        target.baseUrl,
        target.token,
        target.strictTls,
        this.timeoutMs,
        'application.one',
        { applicationId: uuid },
      ));
    } catch (err) {
      // Panneau saturé (build en cours) ou réseau coupé : l'OBSERVATION du
      // statut est BEST-EFFORT. On ne lève JAMAIS ici — un statut illisible
      // doit laisser l'appelant conserver son état courant, jamais produire un faux
      // « livré » ni faire échouer une boucle de suivi.
      return {
        rawStatus: 'unknown',
        detail: `Panneau API : ${networkDetail(err as NodeJS.ErrnoException, this.timeoutMs)}`,
      };
    }
    if (status !== 200) {
      return { rawStatus: 'unknown', detail: `Panneau API : HTTP ${status}` };
    }
    // CONTRAT RÉEL : le statut brut est porté par `applicationStatus`
    // (`idle` | `running` | `done` | `error`), pas par `status`.
    const app = trpcJson(body) as { applicationStatus?: unknown; status?: unknown } | null;
    const raw = app?.applicationStatus ?? app?.status;
    const rawStatus = typeof raw === 'string' && raw.trim() ? raw.trim() : 'unknown';
    return {
      rawStatus,
      detail: rawStatus === 'unknown' ? 'Statut du panneau illisible.' : undefined,
    };
  }

  /** Supprime l'application. Idempotent : une app déjà absente est un succès. */
  async deleteApplication(target: PanelTarget, uuid: string): Promise<void> {
    const { status, body } = await doTrpcRequest(
      'POST',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'application.delete',
      { applicationId: uuid },
    );
    if (status === 404) return; // déjà absente — idempotence
    if (status !== 200 && status !== 204) {
      throw new Error(
        `Panneau API : suppression refusée (HTTP ${status})${
          snippet(body) ? ` — ${snippet(body)}` : ''
        }`,
      );
    }
  }

  /** Arrête l'application. Idempotent : une app déjà absente est un succès. */
  async stopApplication(target: PanelTarget, uuid: string): Promise<void> {
    const { status, body } = await doTrpcRequest(
      'POST',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'application.stop',
      { applicationId: uuid },
    );
    if (status === 404) return; // déjà absente — idempotence
    if (status !== 200 && status !== 201 && status !== 204) {
      throw new Error(
        `Panneau API : arrêt refusé (HTTP ${status})${
          snippet(body) ? ` — ${snippet(body)}` : ''
        }`,
      );
    }
  }

  /** Relance l'application. Idempotent : une app déjà absente est un succès. */
  async startApplication(target: PanelTarget, uuid: string): Promise<void> {
    const { status, body } = await doTrpcRequest(
      'POST',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'application.start',
      { applicationId: uuid },
    );
    if (status === 404) return; // déjà absente — idempotence
    if (status !== 200 && status !== 201 && status !== 204) {
      throw new Error(
        `Panneau API : relance refusée (HTTP ${status})${
          snippet(body) ? ` — ${snippet(body)}` : ''
        }`,
      );
    }
  }

  /**
   * Dokploy n'expose pas d'équivalent de `server.all` : la liste des serveurs
   * est donc VIDE (jamais de valeur inventée). L'auto-détection du serveur
   * cible reste possible via `serverUuid` explicite côté configuration.
   */
  async listServers(target: PanelTarget): Promise<ServerInfo[]> {
    return [];
  }

  /** Crée un projet dédié côté panneau. */
  async createProject(
    target: PanelTarget,
    input: CreateProjectInput,
  ): Promise<{ uuid: string; name: string }> {
    const cleanDescription = (input.description ?? '')
      .replace(/[^A-Za-z0-9 .,_!?'"()+-/@&]/g, ' ')
      .trim()
      .slice(0, 120);
    const { status, body } = await doTrpcRequest(
      'POST',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'project.create',
      { name: input.name, description: cleanDescription },
    );
    if (status !== 200 && status !== 201) {
      throw new Error(
        `Panneau API : création de projet refusée (HTTP ${status})${
          snippet(body) ? ` — ${snippet(body)}` : ''
        }`,
      );
    }
    // CONTRAT LIVE : `project.create` répond `{ project: { projectId }, environment: … }`.
    const created = trpcJson(body) as {
      project?: { projectId?: unknown; id?: unknown } | null;
      projectId?: unknown;
      id?: unknown;
    } | null;
    const uuid =
      typeof created?.project?.projectId === 'string'
        ? created.project.projectId
        : typeof created?.project?.id === 'string'
          ? created.project.id
          : typeof created?.projectId === 'string'
            ? created.projectId
            : typeof created?.id === 'string'
              ? created.id
              : '';
    if (!uuid) {
      throw new Error("Panneau API : réponse de création sans identifiant de projet.");
    }
    return { uuid, name: input.name };
  }

  /** Pose UN domaine public sur l'application (port porté par le domaine). */
  async setAppDomain(
    target: PanelTarget,
    uuid: string,
    domain: string,
    port?: number,
  ): Promise<void> {
    await this.setAppDomains(target, uuid, [domain], port);
  }

  /**
   * Pose PLUSIEURS domaines publics sur l'application (transition de domaine :
   * l'ancien domaine reste attaché tant que le nouveau n'est pas servi).
   *
   * `port` : port RÉSOLU en amont (source provider puis contrat build-pack).
   * Chez Dokploy, c'est le DOMAINE qui porte le port routé → il est transmis à
   * `domain.create`. Sans port connu, le champ est omis (jamais de valeur
   * inventée).
   */
  async setAppDomains(
    target: PanelTarget,
    uuid: string,
    domains: string[],
    port?: number,
  ): Promise<void> {
    const list = domains
      .map((d) => d.trim().replace(/^https?:\/\//, '').replace(/\/+$/, ''))
      .filter((d) => d.length > 0);
    if (list.length === 0) {
      throw new Error('Panneau API : aucun domaine à affecter.');
    }
    const resolvedPort = toPort(port);
    for (const d of list) {
      // CONTRAT LIVE (`apiCreateDomain`) : le champ est `host` (et non
      // `domain`), et le type de domaine est `domainType` (et non `type`).
      // `https: true` + `certificateType: 'letsencrypt'` : les deux vont de
      // pair (un certificat Let's Encrypt sur un domaine non-TLS n'a pas de
      // sens) et cela aligne Dokploy sur la convention produit du transport
      // Coolify, qui pose les domaines en `https://fqdn`.
      const payload: Record<string, unknown> = {
        applicationId: uuid,
        host: d,
        domainType: 'application',
        certificateType: 'letsencrypt',
        https: true,
      };
      if (resolvedPort !== null) payload.port = resolvedPort;
      const { status, body } = await doTrpcRequest(
        'POST',
        target.baseUrl,
        target.token,
        target.strictTls,
        this.timeoutMs,
        'domain.create',
        payload,
      );
      if (status !== 200 && status !== 201) {
        throw new Error(
          `Panneau API : domaine refusé (HTTP ${status})${
            snippet(body) ? ` — ${snippet(body)}` : ''
          }`,
        );
      }
    }
  }

  /** Liste les projets du panneau. */
  async listProjects(target: PanelTarget): Promise<Project[]> {
    const { status, body } = await doTrpcRequest(
      'GET',
      target.baseUrl,
      target.token,
      target.strictTls,
      this.timeoutMs,
      'project.all',
    );
    if (status !== 200) {
      throw new Error(
        `Panneau API : liste des projets refusée (HTTP ${status})${
          snippet(body) ? ` — ${snippet(body)}` : ''
        }`,
      );
    }
    const projects = trpcJson(body);
    if (!Array.isArray(projects)) {
      throw new Error('Panneau API : réponse sans liste de projets.');
    }
    return projects
      .map((p) => {
        // CONTRAT LIVE : `project.all` expose `projectId` (et non `id`).
        const item = p as {
          projectId?: unknown;
          id?: unknown;
          name?: unknown;
          description?: unknown;
        };
        return {
          uuid:
            typeof item?.projectId === 'string'
              ? item.projectId
              : typeof item?.id === 'string'
                ? item.id
                : '',
          name: typeof item?.name === 'string' ? item.name : '',
          description: typeof item?.description === 'string' ? item.description : null,
        };
      })
      .filter((p) => p.uuid && p.name);
  }
}
