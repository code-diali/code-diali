// Phase 9 (ADR-010) — couture de test pour les adaptateurs de panneau serveur
// (Hestia / Coolify / Dokploy via panelProvider + credentials + vérification d'API).
//
// Le transport réel touche le réseau (HTTP/HTTPS vers l'API du panneau). Pour
// isoler les tests, ServersService dépend de PanelTransportFactory (injectable,
// overridée en e2e comme ProbeTransportFactory/MailTransportFactory) — aucun
// test ne touche jamais le réseau d'un vrai panneau.
//
// STRUCTURE : les CONTRATS provider-agnostiques vivent dans
// `./panel-transport.types` (module pur) et les helpers HTTP dans
// `./panel-http`. Ils sont RÉ-EXPORTÉS ici pour que tous les imports
// historiques (`from './panel-transport.factory'`) restent valides. Ce découpage
// permet à la factory d'importer `DokployTransport` SANS cycle d'import
// (factory → dokploy-transport → panel-transport.types).
import { Injectable, Logger } from '@nestjs/common';
import { DokployTransport } from './dokploy-transport';
import {
  AppLimits,
  CreateProjectInput,
  DeploymentStatusResult,
  GitAppInput,
  GitAppResult,
  PanelKind,
  PanelMetrics,
  PanelTarget,
  PanelTransport,
  PanelVerifyResult,
  Project,
  ServerInfo,
  PANEL_TIMEOUT_MS,
} from './panel-transport.types';
import { httpGet, httpJson, httpRequest, networkDetail } from './panel-http';

export * from './panel-transport.types';

// ── Phase 10bis (GitHub → Coolify) — opérations de déploiement ───────────────

// NOTE : le contrat de création d'application est désormais provider-agnostique
// (`GitAppInput`, dans `./panel-transport.types`) ; `CoolifyGitAppInput` en est
// l'alias rétro-compatible — la compatibilité Coolify est intacte.
// Les champs Coolify-only restent ceux de l'API Coolify 4.x :
//  • `projectUuid` / `serverUuid` — défaut « 0 » (projet / serveur par défaut) ;
//  • `publishDirectory` + `isStatic` — publication d'un SPA buildé (nixpacks)
//    servie en statique (ex. via nginx) au lieu d'un serveur node ;
//  • `baseDirectory` / `buildCommand` / `installCommand` — build « file-based »,
//    best-effort (un champ non supporté n'annule pas la création de l'app) ;
//  • `dockerfileLocation` / `dockerComposeLocation` — toujours ABSOLU ;
//  • `exposedPort` → `ports_exposes` (sans port déclaré, Coolify répond
//    « no available server » : l'app est construite mais jamais routée) ;
//  • `environment` → `envs` (variables d'environnement du build/exécution).

/** Build packs acceptés par le connecteur Coolify (source : API Coolify 4.x). */
export const COOLIFY_BUILD_PACKS = ['nixpacks', 'static', 'dockerfile', 'dockercompose'] as const;

/**
 * Normalise un répertoire de publication pour l'API Coolify.
 *
 * CONTRAINTE PROUVÉE (Coolify 4.7.x) : `publish_directory` doit être un chemin
 * ABSOLU — la valeur « . » est rejetée en HTTP 422
 * (« The publish directory field format is invalid »). Un chemin vide, « . »,
 * « ./ », « .. » ou « ../ » désigne la RACINE du dépôt : dans ce cas le champ
 * est OMIS (Coolify sert alors la racine par défaut), jamais envoyé tel quel.
 */
export function normalizePublishDirectory(input: string | null | undefined): string | undefined {
  if (input === null || input === undefined) return undefined;
  const raw = String(input).trim();
  if (!raw) return undefined;
  if (raw === '.' || raw === './' || raw === '..' || raw === '../') return undefined;
  // Chemins absolus POSIX : on normalise les segments « . »/« .. » résiduels.
  const absolute = raw.startsWith('/') ? raw : `/${raw}`;
  const segments: string[] = [];
  for (const segment of absolute.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  if (segments.length === 0) return undefined; // racine → champ omis
  return `/${segments.join('/')}`;
}

/**
 * Construit le bloc « build » du payload de création d'application Coolify
 * à partir de l'intention applicative (source de vérité unique).
 *
 * Règles (validées en réel sur Coolify 4.7.x) :
 *  • `static`  — NE BUILDE PAS : sert la racine du dépôt. Aucun
 *    `publish_directory` (donc jamais « . »), aucun `is_static`.
 *  • `nixpacks` — build standard ; `is_static: true` + `publish_directory`
 *    ABSOLU (« /dist ») pour servir la sortie d'un build SPA.
 *  • `dockerfile` — `dockerfile_location` ABSOLU ; `ports_exposes` obligatoire
 *    pour que Coolify route un port HTTP.
 *  • `dockercompose` — `docker_compose_location` ABSOLU ; `ports_exposes`
 *    obligatoire pour la même raison.
 */
export function buildCoolifyBuildPayload(input: GitAppInput): Record<string, unknown> {
  const pack = (input.buildPack ?? 'nixpacks').toLowerCase();
  const payload: Record<string, unknown> = { build_pack: pack };

  if (pack === 'static') {
    // Racine du dépôt servie telle quelle : on n'envoie AUCUN publish_directory
    // (le champ « . » est refusé par Coolify) ni is_static.
    return payload;
  }

  const publish = normalizePublishDirectory(input.publishDirectory);
  if (publish) payload.publish_directory = publish;
  if (input.isStatic !== undefined) payload.is_static = input.isStatic;

  if (pack === 'dockerfile') {
    const location = normalizePublishDirectory(input.dockerfileLocation) ?? '/Dockerfile';
    payload.dockerfile_location = location;
    const port = normalizeExposedPort(input.exposedPort);
    if (port) payload.ports_exposes = [port];
  }

  if (pack === 'dockercompose') {
    const location =
      normalizePublishDirectory(input.dockerComposeLocation) ?? '/docker-compose.yml';
    payload.docker_compose_location = location;
    const port = normalizeExposedPort(input.exposedPort);
    if (port) payload.ports_exposes = [port];
  }

  return payload;
}

/** Port HTTP exposé : chaîne de chiffres (Coolify attend des chaînes). */
export function normalizeExposedPort(input: string | number | null | undefined): string | undefined {
  if (input === null || input === undefined) return undefined;
  const raw = String(input).trim();
  if (!/^\d{1,5}$/.test(raw)) return undefined;
  const port = Number(raw);
  if (port < 1 || port > 65535) return undefined;
  return String(port);
}

// `CoolifyGitAppResult` est désormais l'alias de `GitAppResult` (types module).

/** Limites Docker d'une application Coolify (Phase 12) — champs opt. :
 *  `cpus` = limits_cpus (ex "0.5", "1"), `memory` = limits_memory (ex "512m",
 *  "1g"). Appliquées en une seule PATCH /applications/:uuid (champs natifs).
 *  NB : le quota disque (Plan.storage_limit) est ENREGISTRÉ sur le pack mais
 *  PAS ENCORE ACTIF — aucun `--storage-opt`/`custom_docker_run_options` n'est
 *  poussé pour l'instant (système de quota prévu après la mise en prod).
 *  Le type `CoolifyAppLimits` est désormais l'alias de `AppLimits` (types module). */

/** Formate les cœurs CPU du pack en string Docker Coolify (décimal simple). */
export function cpusFromCores(cpuCores: number): string {
  const n = Math.round(cpuCores * 100) / 100;
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

/** Formate la RAM (Mo) du pack en string Coolify : "XYm" < 1024, sinon "X.Yg". */
export function memoryFromMb(ramMb: number): string {
  if (ramMb < 1024) return `${Math.round(ramMb)}m`;
  const n = ramMb / 1024;
  return `${Number.isInteger(n) ? n : Math.round(n * 100) / 100}g`;
}

/** Statut brut renvoyé par Coolify (le mapping → DeploymentStatus vit dans
 *  DeploymentsService, testable isolément). `detail` = message d'échec réseau
 *  quand Coolify est injoignable (best-effort, jamais bloquant).
 *  Le type `CoolifyDeploymentStatusResult` est désormais l'alias de
 *  `DeploymentStatusResult` (types module). */

// ── Types neutralisés (provider-agnostiques) ───────────────────────────
// Déplacés dans `./panel-transport.types` (module pur des CONTRATS) : ils sont
// utilisés par les DEUX côtés — la factory (dispatch) et les transports
// (Coolify, Dokploy). Les garder ici créerait un cycle d'import.
// Ré-exportés par `export * from './panel-transport.types'` en tête de fichier :
// `GitAppInput`, `AppLimits`, `GitAppResult`, `DeploymentStatusResult`,
// `Project`, `CreateProjectInput`, `ServerInfo` + les alias rétro-compatibles
// `Coolify*` (toujours exportés, la compatibilité Coolify est intacte).

// Phase 13 (ADR Module A/B) — projets Coolify (module A = projet partagé).
// Les types `CoolifyProject`, `CoolifyCreateProjectInput` et `CoolifyServerInfo`
// sont désormais les alias de `Project`, `CreateProjectInput` et `ServerInfo`
// (voir `./panel-transport.types`) — une seule définition par type commun.
// `CreateProjectInput.serverUuid` = uuid du serveur Coolify (Environment.host),
// requis par la v4.1 — fallback « 0 ».

// La classe abstraite `PanelTransport` (contrat de TOUS les transports) est
// définie dans `./panel-transport.types` : elle est étendue par `NodePanelTransport`
// (Coolify/Hestia) ET par `DokployTransport`. La garder ici créerait un cycle
// d'import (factory → dokploy-transport → factory) : à l'exécution, la classe
// abstraite pourrait être `undefined` au moment du `extends`.

// ── Runtime ───────────────────────────────────────────────────────────
// `PANEL_TIMEOUT_MS` est défini dans `./panel-transport.types` (contrats) et
// les helpers HTTP (`httpRequest`, `httpGet`, `httpJson`, `networkDetail`) dans
// `./panel-http` : une seule implémentation, partagée par TOUS les transports
// (Coolify, Hestia, Dokploy) — plus de duplication ni de cycle d'import.

function coolifyVerify(target: PanelTarget, timeoutMs: number): Promise<PanelVerifyResult> {
  const started = Date.now();
  const base = target.baseUrl.replace(/\/+$/, '');
  const href = `${base}/version`;
  return httpGet(href, { Authorization: `Bearer ${target.token}` }, target.strictTls, timeoutMs).then(
    ({ status, body }) => {
      const ms = Date.now() - started;
      if (status === 200) {
        let version: string | undefined;
        try {
          const parsed = JSON.parse(body) as { version?: unknown };
          if (typeof parsed.version === 'string' && parsed.version) version = parsed.version;
        } catch {
          /* corps non JSON */
        }
        // Coolify renvoie parfois la version en texte brut (ex. "4.1.2").
        if (!version && body.trim()) version = body.trim();
        const ver = version ? ` (version ${version})` : '';
        return {
          ok: true,
          detail: `Coolify API : joignable + authentifié${ver} (${ms} ms)`,
          latencyMs: ms,
          version,
          // Coolify n'expose pas de métriques système via l'API publique => l'admin
          // renseigne RAM/CPU/Disque manuellement sur la carte serveur.
          metrics: null,
        };
      }
      if (status === 401 || status === 403) {
        return { ok: false, detail: `Jeton API rejeté (${status})` };
      }
      return { ok: false, detail: `Coolify API : HTTP ${status}` };
    },
    (err) => ({ ok: false, detail: `Coolify API : ${networkDetail(err as NodeJS.ErrnoException, timeoutMs)}` }),
  );
}

// Parse best-effort des métriques depuis la sortie `sysinfo` d'Hestia (Phase
// 9bis). La sortie n'est pas un format stable documenté : on cherche quelques
// patterns courants (/proc/meminfo, « Memory », « cpu cores », « Disk »…) et on
// renvoie null dès qu'aucun ne matche — l'admin saisira alors manuellement.
function parseHestiaMetrics(output: string): PanelMetrics | null {
  try {
    const m: PanelMetrics = {};
    const round = (n: number): number | undefined =>
      Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;

    // RAM : priorité à /proc/meminfo (kB) ; sinon « Memory: X GB ».
    const memKb = output.match(/MemTotal:\s*(\d+)\s*kB/i);
    if (memKb) {
      const mb = Math.round(Number(memKb[1]) / 1024);
      if (mb > 0) m.ramMb = mb;
    } else {
      const memGb = output.match(/Memory\s*(?:total)?[:\s]+([\d.]+)\s*GB/i);
      if (memGb) m.ramMb = round(Number(memGb[1]) * 1024);
    }

    // CPU : « cpu cores : N » (lscpu) ou « Processors : N ».
    const cores = output.match(/cpu cores\s*:?\s*(\d+)/i) ?? output.match(/Processors\s*:?\s*(\d+)/i);
    if (cores) m.cpuCores = Number(cores[1]);

    // Disque total : « Disk: X GB » (rappel : labels libres possibles).
    const diskGb = output.match(/Disk\s*(?:total)?[:\s]+([\d.]+)\s*GB/i);
    if (diskGb) m.diskGb = round(Number(diskGb[1]));

    return m.ramMb || m.cpuCores || m.diskGb ? m : null;
  } catch {
    return null;
  }
}

function hestiaVerify(target: PanelTarget, timeoutMs: number): Promise<PanelVerifyResult> {
  const started = Date.now();
  const base = target.baseUrl.endsWith('/') ? target.baseUrl : `${target.baseUrl}/`;
  const href = `${base}?cmd=sysinfo&format=json&returncode=yes`;
  const user = target.user || 'api';
  const basic = Buffer.from(`${user}:${target.token}`).toString('base64');
  return httpGet(href, { Authorization: `Basic ${basic}` }, target.strictTls, timeoutMs).then(
    ({ status, body }) => {
      const ms = Date.now() - started;
      // Hestia renvoie `returncode` dans le corps JSON (quand format=json) et en
      // en-tête Hestia-Api-Returncode. 2xx + JSON lisible = API joignable + token valide.
      if (status === 200 && body) {
        let returncode: string | number | null = null;
        try {
          const parsed = JSON.parse(body) as { returncode?: string | number };
          returncode = parsed.returncode ?? null;
        } catch {
          /* non JSON */
        }
        const fails = returncode !== null && returncode !== 0 && returncode !== '0';
        const metrics = parseHestiaMetrics(body);
        return {
          ok: !fails,
          detail: fails
            ? `Hestia API : commande rejetée (returncode ${returncode})`
            : `Hestia API : joignable + authentifié (${ms} ms)`,
          latencyMs: ms,
          metrics,
        };
      }
      if (status === 401 || status === 403) {
        return { ok: false, detail: `Jeton d'accès rejeté (${status})` };
      }
      return { ok: false, detail: `Hestia API : HTTP ${status}` };
    },
    (err) => ({ ok: false, detail: `Hestia API : ${networkDetail(err as NodeJS.ErrnoException, timeoutMs)}` }),
  );
}

class NodePanelTransport extends PanelTransport {
  constructor(private readonly timeoutMs: number) {
    super();
  }

  async verify(target: PanelTarget): Promise<PanelVerifyResult> {
    if (target.provider === 'COOLIFY') {
      return coolifyVerify(target, this.timeoutMs);
    }
    return hestiaVerify(target, this.timeoutMs);
  }

  // ── Phase 10bis — déploiement GitHub → Coolify ───────────────────────────

  /** Les opérations de déploiement n'existent que pour Coolify (ADR-010). */
  private assertCoolify(target: PanelTarget): void {
    if (target.provider !== 'COOLIFY') {
      throw new Error(
        'Opération de déploiement non disponible pour ce fournisseur de panneau (Coolify uniquement).',
      );
    }
  }

  /**
   * Crée l'application Coolify depuis un dépôt Git public. Endpoint CONFIRMÉ
   * contre le serveur réel (vérification live Phase 10bis, Coolify 4.1.2) :
   * `POST /applications/public` — `/applications/git` n'existe pas sur cette
   * version (404). Body : projet/serveur par défaut (« 0 »), environnement
   * production, build pack nixpacks. NB : Coolify exige un jeton API ROOT pour
   * créer une application — un jeton lecture seule répond 403 « not allowed ».
   */
  async createGitApp(
    target: PanelTarget,
    input: GitAppInput,
  ): Promise<GitAppResult> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const { status, body } = await httpJson(
      'POST',
      `${base}/applications/public`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
      JSON.stringify({
        project_uuid: input.projectUuid ?? '0', // projet par défaut Coolify sauf si configuré sur le serveur
        server_uuid: input.serverUuid ?? '0', // serveur géré par défaut (localhost) sauf si configuré
        environment_name: 'production',
        git_repository: input.repoUrl,
        git_branch: input.branch,
        name: input.appName ?? input.serviceName,
        // Bloc build NORMALISÉ (source de vérité unique) : publish_directory
        // ABSOLU ou omis, build pack static sans directory, Dockerfile/Compose
        // avec leur emplacement + le port réellement exposé.
        ...buildCoolifyBuildPayload(input),
        // Phase 16 — build file-based : base directory (monorepo), commandes
        // de build/install (Coolify 4.x les accepte à la création).
        ...(input.baseDirectory ? { base_directory: input.baseDirectory } : {}),
        ...(input.buildCommand ? { build_command: input.buildCommand } : {}),
        ...(input.installCommand ? { install_command: input.installCommand } : {}),
      }),
    );
    if (status !== 200 && status !== 201) {
      throw new Error(
        `Coolify API : création de l'application refusée (HTTP ${status})${body ? ` — ${body.slice(0, 200)}` : ''}`,
      );
    }
    let parsed: { uuid?: unknown } = {};
    try {
      parsed = JSON.parse(body) as { uuid?: unknown };
    } catch {
      /* corps non JSON */
    }
    if (typeof parsed.uuid !== 'string' || !parsed.uuid) {
      throw new Error('Coolify API : réponse sans uuid d’application.');
    }
    return { uuid: parsed.uuid };
  }

  /**
   * Applique les limites Docker (RAM/CPU) à une app Coolify (Phase 12)
   * via `PATCH /applications/:uuid` (verbe update Coolify v4) avec
   * `limits_cpus` / `limits_memory`. Seuls les champs fournis sont envoyés.
   * NB : best-effort côté service — l'échec ne doit pas bloquer le déploiement.
   */
  async applyAppLimits(
    target: PanelTarget,
    uuid: string,
    limits: AppLimits,
  ): Promise<void> {
    this.assertCoolify(target);
    const body: Record<string, string> = {};
    if (limits.cpus !== undefined) body.limits_cpus = limits.cpus;
    if (limits.memory !== undefined) body.limits_memory = limits.memory;
    if (Object.keys(body).length === 0) return;
    const base = target.baseUrl.replace(/\/+$/, '');
    const { status, body: resp } = await httpJson(
      'PATCH',
      `${base}/applications/${encodeURIComponent(uuid)}`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
      JSON.stringify(body),
    );
    if (status !== 200 && status !== 204) {
      throw new Error(
        `Coolify API : application des limites refusée (HTTP ${status})${resp ? ` — ${resp.slice(0, 200)}` : ''}`,
      );
    }
  }

  /**
   * Applique des variables d'environnement de BUILD à une app (Phase 16).
   * Endpoint best-effort (`POST /applications/:uuid/env`) : un échec (endpoint
   * absent sur cette version, 4xx) est remonté mais le service le tape en warn
   * et ne bloque JAMAIS le déploiement — les env non-essentiels ne doivent pas
   * empêcher une app de partir.
   */
  async setAppEnvironment(
    target: PanelTarget,
    uuid: string,
    env: Record<string, string>,
  ): Promise<void> {
    if (!env || Object.keys(env).length === 0) return;
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const entries = Object.entries(env).map(([key, value]) => ({
      key,
      value,
      is_build_time: true,
      is_preview: false,
    }));
    const { status, body } = await httpJson(
      'POST',
      `${base}/applications/${encodeURIComponent(uuid)}/env`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
      JSON.stringify(entries),
    );
    if (status !== 200 && status !== 201 && status !== 204) {
      throw new Error(
        `Coolify API : variables d'environnement refusées (HTTP ${status})${body ? ` — ${body.slice(0, 200)}` : ''}`,
      );
    }
  }

  /**
   * Réconciliation du port runtime (fix GAP PORT, générique — Phase 2026-09-15).
   * Rend un backend servé cohérent sur TOUTE la chaîne en posant la MÊME valeur
   * (le port `port` RÉSOLU — source provider ou contrat build-pack) :
   *   1. le port exposé/routé par le provider (`ports_exposes`, PATCH app) ;
   *   2. la variable RUNTIME `PORT` (convention universelle Node/12-factor).
   * Ainsi le process écoute là où Traefik route — là où Nixpacks pouvait choisir
   * un port « libre » (ex. 5006) divergent de l'exposition réellement servie (8080),
   * causant un 503 « no available server » sur container pourtant running.
   * Endpoints vérifiés contre le serveur réel (Coolify 4.1.2) : PATCH
   * `/applications/:uuid` (ports_exposes) et POST `/applications/:uuid/envs`
   * (is_runtime). IMPORTANT : `port` est TOUJOURS un port résolu en amont — JAMAIS
   * une constante arbitraire (l'Approche A « canonique 3000 » a été rejetée après
   * preuve réelle : ports_exposes=3000 + process 3000 + restart ⇒ 502, car seul le
   * port EXPOSÉ par l'image est routable). Aucun dépôt particulier n'est référencé.
   */
  async applyNodePort(
    target: PanelTarget,
    uuid: string,
    port: number,
  ): Promise<void> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const p = String(port);
    // 1) Port exposé/routé par le provider.
    const patch = await httpJson(
      'PATCH',
      `${base}/applications/${encodeURIComponent(uuid)}`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
      JSON.stringify({ ports_exposes: p }),
    );
    if (patch.status !== 200 && patch.status !== 204) {
      throw new Error(
        `Coolify API : port exposé refusé (HTTP ${patch.status})${patch.body ? ` — ${patch.body.slice(0, 200)}` : ''}`,
      );
    }
    // 1bis) Déduplication (idempotence) : supprimer TOUTE variable PORT existante
    //       avant d'en poser UNE seule — jamais de doublon, résultat déterministe.
    const listRes = await httpJson(
      'GET',
      `${base}/applications/${encodeURIComponent(uuid)}/envs`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
    );
    if (listRes.status === 200) {
      let envs: { key?: unknown; uuid?: unknown }[] = [];
      try {
        envs = JSON.parse(listRes.body) as { key?: unknown; uuid?: unknown }[];
      } catch {
        envs = [];
      }
      for (const e of Array.isArray(envs) ? envs : []) {
        if (e && /^PORT$/i.test(String(e.key ?? '')) && typeof e.uuid === 'string') {
          await httpJson(
            'DELETE',
            `${base}/applications/${encodeURIComponent(uuid)}/envs/${encodeURIComponent(e.uuid)}`,
            { Authorization: `Bearer ${target.token}` },
            target.strictTls,
            this.timeoutMs,
          );
        }
      }
    }
    // 2) Variable d'environnement RUNTIME `PORT` (pas build-time) — c'est celle
    //    que lit réellement `process.env.PORT` dans le container.
    const env = await httpJson(
      'POST',
      `${base}/applications/${encodeURIComponent(uuid)}/envs`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
      JSON.stringify({
        key: 'PORT',
        value: p,
        is_preview: false,
        is_buildtime: false,
        is_runtime: true,
        is_literal: true,
      }),
    );
    if (env.status !== 200 && env.status !== 201 && env.status !== 204) {
      throw new Error(
        `Coolify API : variable runtime PORT refusée (HTTP ${env.status})${env.body ? ` — ${env.body.slice(0, 200)}` : ''}`,
      );
    }
  }

  /**
   * Résolution du port exposé/routé par le provider (Coolify 4.1.2).
   * Lit `GET /applications/:uuid → ports_exposes`. Retourne `null` (jamais une
   * invention) si : non-2xx, champ absent/vide/null, invalide, ou multi-port non
   * identifiable (on ne choisit pas silencieusement le premier sans connaître le
   * port HTTP principal). Sur cette version, `ports_exposes` reste souvent `null`
   * tant que l'image n'a pas été analysée → le moteur retombe alors sur le contrat
   * build-pack. La connaissance du port reste la responsabilité du provider.
   */
  async resolveExposedPort(target: PanelTarget, uuid: string): Promise<number | null> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const { status, body } = await httpJson(
      'GET',
      `${base}/applications/${encodeURIComponent(uuid)}`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
    );
    if (status !== 200) return null;
    let parsed: { ports_exposes?: unknown };
    try {
      parsed = JSON.parse(body) as { ports_exposes?: unknown };
    } catch {
      return null;
    }
    const raw = parsed?.ports_exposes;
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const parts = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    // Multi-port : sans port HTTP principal identifiable, pas de choix muet → null.
    if (parts.length !== 1) return null;
    const n = Number(parts[0]);
    if (!Number.isInteger(n) || n <= 0 || n > 65535) return null;
    return n;
  }

  /** Déclenche un déploiement de l'application Coolify (POST /deploy, vérifié live
   *  4.1.2 — /applications/:uuid/deploy renvoie 404 sur cette version). */
  async deployApp(target: PanelTarget, uuid: string): Promise<void> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const { status, body } = await httpJson(
      'POST',
      `${base}/deploy`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
      JSON.stringify({ uuid, force: true }),
    );
    if (status !== 200 && status !== 201) {
      throw new Error(
        `Coolify API : déclenchement du déploiement refusé (HTTP ${status})${body ? ` — ${body.slice(0, 200)}` : ''}`,
      );
    }
  }

  /**
   * État du déploiement (best-effort) : lit le statut de l'APPLICATION Coolify
   * (GET /applications/:uuid → `status`). Le mapping vers notre DeploymentStatus
   * (PENDING/DEPLOYING/ACTIVE/FAILED) est fait dans DeploymentsService. Une
   * erreur réseau ne REJETTE pas : on renvoie un statut « unknown » + détail, le
   * service garde alors l'état courant.
   */
  async deploymentStatus(
    target: PanelTarget,
    uuid: string,
  ): Promise<DeploymentStatusResult> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const { status, body } = await httpGet(
      `${base}/applications/${encodeURIComponent(uuid)}`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
    );
    if (status !== 200) {
      return { rawStatus: 'unknown', detail: `Coolify API : HTTP ${status}` };
    }
    let parsed: { status?: unknown } = {};
    try {
      parsed = JSON.parse(body) as { status?: unknown };
    } catch {
      /* corps non JSON */
    }
    const raw = typeof parsed.status === 'string' && parsed.status ? parsed.status : 'unknown';
    return {
      rawStatus: raw,
      detail: raw === 'unknown' ? 'Statut du panneau illisible' : undefined,
    };
  }

  /**
   * Supprime une application Coolify (`DELETE /applications/:uuid`, vérifié
   * live 4.1.2 — renvoie 200 + corps `{"status":"success"}`). La suppression
   * d'une app libère le quota d'apps du pack côté plateforme (maxApps).
   */
  async deleteApplication(target: PanelTarget, uuid: string): Promise<void> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const { status, body } = await httpRequest(
      'DELETE',
      `${base}/applications/${encodeURIComponent(uuid)}`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
    );
    if (status !== 200 && status !== 204) {
      throw new Error(
        `Coolify API : suppression de l'application refusée (HTTP ${status})${body ? ` — ${body.slice(0, 200)}` : ''}`,
      );
    }
  }

  /**
   * Q5 (GO item 5) — arrêt RÉVERSIBLE d'une application Coolify
   * (`POST /applications/:uuid/stop`). Aucune suppression : seules les données
   * et la ressource sont conservées, la relance (`startApplication`) est
   * possible. Panneau non Coolify (Hestia…) → erreur EXPLICITE portée par
   * `assertCoolify` (capacité provider manquante = blocage visible).
   */
  async stopApplication(target: PanelTarget, uuid: string): Promise<void> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const { status, body } = await httpJson(
      'POST',
      `${base}/applications/${encodeURIComponent(uuid)}/stop`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
      JSON.stringify({ uuid }),
    );
    if (status !== 200 && status !== 201 && status !== 204) {
      throw new Error(
        `Coolify API : arrêt de l'application refusé (HTTP ${status})${body ? ` — ${body.slice(0, 200)}` : ''}`,
      );
    }
  }

  /**
   * Q5 (GO item 5) — relance d'une application Coolify suspendue
   * (`POST /applications/:uuid/start`). Mêmes contrats que `stopApplication`
   * (réversible, aucun appel réseau de suppression, capacité manquante = erreur
   * explicite).
   */
  async startApplication(target: PanelTarget, uuid: string): Promise<void> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const { status, body } = await httpJson(
      'POST',
      `${base}/applications/${encodeURIComponent(uuid)}/start`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
      JSON.stringify({ uuid }),
    );
    if (status !== 200 && status !== 201 && status !== 204) {
      throw new Error(
        `Coolify API : relance de l'application refusée (HTTP ${status})${body ? ` — ${body.slice(0, 200)}` : ''}`,
      );
    }
  }

  /**
   * Phase 13 (Module A/B) — liste les projets Coolify (`GET /projects`).
   * NB : Coolify v4 renvoie un TABLEAU NU (`[...]`), pas l'enveloppe `success`.
   * On accepte les deux formes (tableau nu, ou `{ data: [...] }` / `{ projects:
   * [...] }`) pour rester robuste. Chaque item expose `uuid`/`name` — c'est
   * depuis cette liste live que l'admin choisit le projet partagé d'un module A
   * sur la page Packs.
   */
  async listProjects(target: PanelTarget): Promise<Project[]> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const { status, body } = await httpGet(
      `${base}/projects`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
    );
    if (status !== 200) {
      throw new Error(
        `Coolify API : liste des projets refusée (HTTP ${status})${body ? ` — ${body.slice(0, 200)}` : ''}`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body) as unknown;
    } catch {
      throw new Error('Coolify API : réponse sans liste de projets.');
    }
    // Un tableau JSON nu (containers v4, même vide) est une réponse valide ; une
    // enveloppe objet SANS tableau `data`/`projects` est malformée → rejeter au
    // lieu de renvoyer une liste vide trompeuse.
    let list: unknown[] | null = null;
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.data)) list = obj.data;
      else if (Array.isArray(obj.projects)) list = obj.projects;
    }
    if (list === null) {
      throw new Error('Coolify API : réponse sans liste de projets.');
    }
    return list
      .map((item) => {
        const p = item as { uuid?: unknown; name?: unknown; description?: unknown };
        return {
          uuid: typeof p.uuid === 'string' ? p.uuid : '',
          name: typeof p.name === 'string' ? p.name : '',
          description: typeof p.description === 'string' ? p.description : undefined,
        };
      })
      .filter((p) => p.uuid && p.name);
  }

  /**
   * Liste les serveurs Coolify (`GET /servers`) pour AUTO-DÉTECTER le serveur
   * cible. Chaque item expose `uuid` (l'id du serveur), `name`, `ip` (hôtes,
   * vite). Une enveloppe objet `{ data: [...] }` est acceptée comme un tableau
   * nu. Difficile en best-effort : l'appelant (provisioning) se replie sur le
   * défaut « 0 » si la détection échoue — jamais bloquant.
   */
  async listServers(target: PanelTarget): Promise<ServerInfo[]> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const { status, body } = await httpGet(
      `${base}/servers`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
    );
    if (status !== 200) {
      throw new Error(
        `Coolify API : liste des serveurs refusée (HTTP ${status})${body ? ` — ${body.slice(0, 200)}` : ''}`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body) as unknown;
    } catch {
      throw new Error('Coolify API : réponse sans liste de serveurs.');
    }
    let raw = parsed;
    if (parsed && !Array.isArray(parsed) && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.data)) raw = obj.data;
      else if (Array.isArray(obj.servers)) raw = obj.servers;
    }
    if (!Array.isArray(raw)) {
      throw new Error('Coolify API : réponse sans liste de serveurs.');
    }
    return (raw as unknown[])
      .map((item) => {
        const s = item as { uuid?: unknown; name?: unknown; ip?: unknown };
        return {
          uuid: typeof s.uuid === 'string' ? s.uuid : '',
          name: typeof s.name === 'string' ? s.name : '',
          ip: typeof s.ip === 'string' ? s.ip : null,
        };
      })
      .filter((s) => s.uuid && s.name);
  }

  /**
   * Phase 13 (Module B) — crée un projet Coolify (`POST /projects`). NB : ce
   * Coolify (v4) n'accepte QUE `name` + `description` — le champ `server_uuid`
   * est REJETÉ (« This field is not allowed. ») et la description tolère peu de
   * ponctuation (pas d'accents), on garde un libellé propre. Un jeton API ROOT
   * est requis ; un jeton lecture seule répond 403.
   */
  async createProject(
    target: PanelTarget,
    input: CreateProjectInput,
  ): Promise<{ uuid: string; name: string }> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    // Ne PAS envoyer server_uuid : Coolify v4 le refuse. Description assainie
    // (lettres/chiffres/espaces/punctuation basique uniquement).
    const cleanDescription = (input.description ?? '')
      .replace(/[^A-Za-z0-9 .,_!?'"()+-/@&]/g, ' ')
      .trim()
      .slice(0, 120);
    const { status, body } = await httpJson(
      'POST',
      `${base}/projects`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
      JSON.stringify({
        name: input.name,
        ...(cleanDescription ? { description: cleanDescription } : {}),
      }),
    );
    if (status !== 200 && status !== 201) {
      throw new Error(
        `Coolify API : création du projet refusée (HTTP ${status})${body ? ` — ${body.slice(0, 200)}` : ''}`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body) as unknown;
    } catch {
      throw new Error('Coolify API : réponse sans uuid de projet.');
    }
    // Accepte `{ data: { uuid } }`, `{ data: "<uuid>" }` ou `{ uuid }` (v4).
    const obj = (parsed ?? {}) as Record<string, unknown>;
    const inner = obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : obj;
    const raw = typeof obj.data === 'string' ? obj.data : inner.uuid;
    const uuid = typeof raw === 'string' ? raw : '';
    if (!uuid) {
      throw new Error('Coolify API : réponse sans uuid de projet.');
    }
    return { uuid, name: input.name };
  }

  /**
   * Store — pose le domaine public de l'app (Bloc D). Coolify v4 :
   * `PATCH /applications/:uuid` body `{ domains: "<fqdn>" }`. Le hostname
   * Coolify (interne) n'est JAMAIS exposé au client — seul le sous-domaine
   * gratuit livré par email est communiqué.
   *
   * NB (vérifié live 4.1.2) : Coolify REJETTE un domaine sans schéma
   * (`422 Invalid URL: <fqdn>`). Il exige `https://<fqdn>` — on normalise ici
   * pour que l'appelant (store) puisse passer le fqdn brut et rester correct.
   *
   * `port` : paramètre NEUTRE du contrat provider-agnostique. Coolify expose
   * le port via `ports_exposes` (cf. `applyNodePort`), PAS via le domaine :
   * le paramètre est donc IGNORÉ ici (comportement Coolify inchangé).
   */
  async setAppDomain(
    target: PanelTarget,
    uuid: string,
    domain: string,
    _port?: number,
  ): Promise<void> {
    await this.setAppDomains(target, uuid, [domain]);
  }

  /**
   * Pose un ou plusieurs domaines publics sur l'application (GO P2-B).
   *
   *  - UN seul domaine ⇒ corps IDENTIQUE à l'historique (`domains:
   *    "https://x"`) : aucune régression possible sur le parcours store ;
   *  - PLUSIEURS domaines ⇒ liste séparée par des virgules (contrat Coolify
   *    v4 : le champ `domains` de l'application est une liste séparée par des
   *    virgules) : sert à la TRANSITION de domaine, où l'ancien domaine doit
   *    rester attaché jusqu'à ce que le nouveau soit provablement servi.
   *
   * Un refus du panneau (HTTP ≠ 200/204) lève une erreur : l'appelant
   * (transition) reste alors « fail-closed » et l'ancien domaine n'est JAMAIS
   * détaché.
   */
  async setAppDomains(
    target: PanelTarget,
    uuid: string,
    domains: string[],
    _port?: number,
  ): Promise<void> {
    this.assertCoolify(target);
    const base = target.baseUrl.replace(/\/+$/, '');
    const list = domains
      .map((d) => d.trim().replace(/^https?:\/\//, '').replace(/\/+$/, ''))
      .filter((d) => d.length > 0);
    if (list.length === 0) {
      throw new Error('Coolify API : aucun domaine à affecter.');
    }
    const value = list.map((d) => `https://${d}`).join(',');
    const { status, body } = await httpJson(
      'PATCH',
      `${base}/applications/${encodeURIComponent(uuid)}`,
      { Authorization: `Bearer ${target.token}` },
      target.strictTls,
      this.timeoutMs,
      JSON.stringify({ domains: value }),
    );
    if (status !== 200 && status !== 204) {
      throw new Error(
        `Coolify API : affectation du domaine refusée (HTTP ${status})${body ? ` — ${body.slice(0, 200)}` : ''}`,
      );
    }
  }
}

@Injectable()
export class PanelTransportFactory {
  // NOTE (Phase 9): même règle que ProbeTransportFactory (Phase 8) — pas de
  // propriété injectée via le constructeur (un primitif Number serait résolu
  // par Nest comme un token DI introuvable). Le timeout par défaut vit ici.
  private readonly log = new Logger(PanelTransportFactory.name);

  /**
   * SEAM DE DISPATCH — le PREMIER argument est le PROVIDER RÉEL
   * (`target.provider` / `server.panelProvider`), JAMAIS un timeout.
   *
   * Chaque provider a son transport : `DOKPLOY` → `DokployTransport` (tRPC +
   * `x-api-key`), `COOLIFY`/`HESTIA` → `NodePanelTransport` (API REST).
   *
   * Un provider inconnu est REJETÉ explicitement (jamais de repli silencieux sur
   * Coolify : un faux provider = un déploiement sur le mauvais moteur). Le nom
   * du provider est journalisé CÔTÉ SERVEUR uniquement ; le message d'erreur
   * reste générique pour ne rien exposer au client.
   */
  create(kind: PanelKind, timeoutMs: number = PANEL_TIMEOUT_MS): PanelTransport {
    switch (kind) {
      case 'DOKPLOY':
        return new DokployTransport(timeoutMs);
      case 'COOLIFY':
      case 'HESTIA':
        return new NodePanelTransport(timeoutMs);
      default: {
        // Exhaustivité vérifiée à la compilation : l'ajout d'un nouveau PanelKind
        // sans transport fait échouer le build (le `never` impose le traitement).
        const unsupported: never = kind;
        this.log.error(
          `Fournisseur de panneau non pris en charge : ${String(unsupported)}`,
        );
        throw new Error('Fournisseur de panneau non pris en charge.');
      }
    }
  }
}
