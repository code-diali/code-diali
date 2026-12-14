// Tests du TRANSPORT DOKPLOY contre un simulateur tRPC loopback.
//
// Aucun réseau externe, aucun VPS, aucun panneau réel : un mini-serveur HTTP
// local répond aux procédures tRPC (`/api/trpc/<proc>`), ce qui permet de
// verrouiller le CONTRAT LIVE Dokploy (enveloppe `{ json }`, header `x-api-key`,
// CLÉS EXACTES des payloads, statuts, erreurs) sans toucher une infrastructure.
//
// Ce que ces tests prouvent :
//  1. la factory dispatche bien `DOKPLOY` vers `DokployTransport` ;
//  2. l'input tRPC voyage dans l'enveloppe `{ json }` — CORPS JSON pour les
//     MUTATIONS, query string pour les QUERIES — et rien d'autre dans l'URL
//     (un secret d'environnement ne doit JAMAIS fuiter dans une URL) ;
//  3. chaque mutation envoie les CLÉS EXACTES attendues par le contrat live
//     (aucun champ surnuméraire, aucun champ manquant) ;
//  4. le flux de création enchaîne les procédures dans l'ordre et n'essaie
//     AUCUNE mutation si le build est refusé ;
//  5. le port est porté par le DOMAINE, avec échec explicite en cas d'écart ;
//  6. les opérations destructives sont idempotentes (404 = succès).
import * as http from 'node:http';
import * as net from 'node:net';
import { DokployTransport } from './dokploy-transport';
import {
  PanelTarget,
  PanelTransportFactory,
  PanelKind,
} from './panel-transport.factory';

/** Réponse simulée d'une procédure tRPC. */
type TrpcReply = { status?: number; json?: unknown; raw?: string };
type TrpcHandler = (input: Record<string, unknown> | null) => TrpcReply;

/** Appel enregistré par le simulateur. */
interface RecordedCall {
  proc: string;
  method: string;
  url: string;
  apiKey: string | undefined;
  /** Input effectif, extrait de l'enveloppe `{ json }`. */
  input: Record<string, unknown> | null;
  /** Clés de premier niveau de l'enveloppe reçue (POST : corps, GET : query). */
  envelopeKeys: string[] | null;
  /** Message d'erreur si l'enveloppe n'a pas pu être lue. */
  envelopeError: string | null;
  /** Corps brut reçu (POST) — sert à prouver l'absence de fuite dans l'URL. */
  rawBody: string;
}

/** Enveloppe tRPC standard : `{ result: { data: { json } } }`. */
function envelope(json: unknown): string {
  return JSON.stringify({ result: { data: { json } } });
}

/** Lit le corps brut de la requête. */
async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Extrait `{ json }` d'un objet parsé : input + clés d'enveloppe + diagnostic. */
function unwrapEnvelope(parsed: unknown): {
  input: Record<string, unknown> | null;
  keys: string[] | null;
  error: string | null;
} {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { input: null, keys: null, error: 'enveloppe absente ou invalide' };
  }
  const obj = parsed as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (!('json' in obj)) {
    return { input: null, keys, error: 'enveloppe « json » absente' };
  }
  const json = obj.json;
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { input: null, keys, error: '« json » n’est pas un objet' };
  }
  return { input: json as Record<string, unknown>, keys, error: null };
}


/**
 * Démarre un simulateur tRPC.
 * Toute procédure absente du dictionnaire répond 404 (comme Dokploy).
 */
async function serveTrpc(routes: Record<string, TrpcHandler>) {
  const calls: RecordedCall[] = [];
  /** Sockets gardés ouverts (keep-alive Node) : détruits à la fermeture. */
  const sockets = new Set<import('node:net').Socket>();
  const server = http.createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const proc = url.pathname.replace(/^\/api\/trpc\//, '');
      const method = (req.method ?? '').toUpperCase();
      const rawBody = method === 'POST' ? await readBody(req) : '';
      let parsed: unknown = null;
      try {
        parsed =
          method === 'POST'
            ? rawBody
              ? JSON.parse(rawBody)
              : null
            : url.searchParams.get('input')
              ? JSON.parse(url.searchParams.get('input') as string)
              : null;
      } catch {
        parsed = null;
      }
      const unwrapped = unwrapEnvelope(parsed);
      calls.push({
        proc,
        method,
        url: req.url ?? '',
        apiKey: (req.headers['x-api-key'] as string | undefined) ?? undefined,
        input: unwrapped.input,
        envelopeKeys: unwrapped.keys,
        envelopeError: unwrapped.error,
        rawBody,
      });
      const handler = routes[proc];
      if (!handler) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: `No procedure ${proc}` } }));
        return;
      }
      const reply = handler(unwrapped.input);
      const status = reply.status ?? 200;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      if (status === 204) {
        res.end();
        return;
      }
      res.end(reply.raw ?? envelope(reply.json ?? null));
    })();
  });
  const url = await new Promise<string>((resolve) => {
    server.on('connection', (socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as net.AddressInfo).port;
      resolve(`http://127.0.0.1:${port}`);
    });
  });
  return {
    url,
    calls,
    close: () =>
      new Promise<void>((done) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => done());
      }),
  };
}

const TOKEN = 'dok-secret-api-key';

function target(baseUrl: string): PanelTarget {
  return { provider: 'DOKPLOY' as PanelKind, baseUrl, token: TOKEN, strictTls: false };
}

/** La clé API ne doit JAMAIS apparaître dans une URL (query string incluse). */
function expectNoTokenInUrl(calls: RecordedCall[]): void {
  for (const c of calls) expect(c.url).not.toContain(TOKEN);
}

/** Une MUTATION porte son input dans le CORPS, enveloppé `{ json }`. */
function expectMutationEnvelope(call: RecordedCall): void {
  expect(call.method).toBe('POST');
  expect(call.envelopeError).toBeNull();
  expect(call.envelopeKeys).toEqual(['json']);
  // AUCUN input dans l'URL : un secret d'environnement fuiterait dans les logs.
  expect(call.url).not.toContain('input=');
}

/** Une QUERY porte son input dans la QUERY STRING, enveloppé `{ json }`. */
function expectQueryEnvelope(call: RecordedCall): void {
  expect(call.method).toBe('GET');
  expect(call.envelopeError).toBeNull();
  expect(call.envelopeKeys).toEqual(['json']);
  expect(call.rawBody).toBe('');
}

/** Clés EXACTES du payload envoyé (l'ordre n'a pas de sens côté contrat). */
function expectExactKeys(call: RecordedCall, keys: string[]): void {
  expect(Object.keys(call.input ?? {}).sort()).toEqual([...keys].sort());
}

describe('DokployTransport (contrat live Dokploy — simulateur tRPC loopback)', () => {
  const transport = new DokployTransport(2_000);

  // Le transport utilise le client HTTP global : depuis Node 19, l'agent global
  // garde les sockets ouvertes (keep-alive) ce qui empêche Jest de sortir
  // immédiatement. On ferme l'agent global en fin de suite.
  afterAll(() => {
    http.globalAgent.destroy();
  });

  describe('dispatch de la factory', () => {
    it('create("DOKPLOY") renvoie le transport Dokploy, pas celui de Coolify', () => {
      const factory = new PanelTransportFactory();
      expect(factory.create('DOKPLOY')).toBeInstanceOf(DokployTransport);
      expect(factory.create('COOLIFY')).not.toBeInstanceOf(DokployTransport);
    });

    it('un provider inconnu est refusé explicitement (jamais un repli silencieux)', () => {
      const factory = new PanelTransportFactory();
      expect(() => factory.create('PAAAS' as PanelKind)).toThrow(/non pris en charge/i);
    });
  });

  describe('enveloppe tRPC et protection des secrets', () => {
    it('une mutation porte son input dans le CORPS JSON enveloppé { json }', async () => {
      const srv = await serveTrpc({ 'application.deploy': () => ({ json: {} }) });
      try {
        await transport.deployApp(target(srv.url), 'app-1');
        const call = srv.calls[0];
        expectMutationEnvelope(call);
        expect(call.proc).toBe('application.deploy');
        expect(call.input).toEqual({ applicationId: 'app-1' });
        expect(JSON.parse(call.rawBody)).toEqual({ json: { applicationId: 'app-1' } });
      } finally {
        await srv.close();
      }
    });

    it('une query porte son input dans la QUERY STRING enveloppé { json }', async () => {
      const srv = await serveTrpc({
        'application.one': () => ({ json: { applicationStatus: 'idle' } }),
      });
      try {
        await transport.deploymentStatus(target(srv.url), 'app-1');
        const call = srv.calls[0];
        expectQueryEnvelope(call);
        expect(call.proc).toBe('application.one');
        expect(call.input).toEqual({ applicationId: 'app-1' });
        expect(call.url).toContain('input=');
      } finally {
        await srv.close();
      }
    });

    it('une query SANS input n’ajoute rien à l’URL', async () => {
      const srv = await serveTrpc({ 'project.all': () => ({ json: [] }) });
      try {
        await transport.verify(target(srv.url));
        expect(srv.calls[0].method).toBe('GET');
        expect(srv.calls[0].url).not.toContain('input=');
        expect(srv.calls[0].rawBody).toBe('');
      } finally {
        await srv.close();
      }
    });

    it('un secret d’environnement ne fuit JAMAIS dans l’URL (corps uniquement)', async () => {
      const srv = await serveTrpc({ 'application.saveEnvironment': () => ({ json: {} }) });
      try {
        await transport.setAppEnvironment(target(srv.url), 'app-1', {
          DATABASE_URL: 'postgres://user:secret@db:5432/app',
        });
        const call = srv.calls[0];
        expectMutationEnvelope(call);
        expect(call.url).not.toContain('secret');
        expect(call.rawBody).toContain('secret');
      } finally {
        await srv.close();
      }
    });

    it('la clé API voyage dans l’header x-api-key, jamais dans l’URL', async () => {
      const srv = await serveTrpc({ 'project.all': () => ({ json: [] }) });
      try {
        await transport.verify(target(srv.url));
        expect(srv.calls[0].apiKey).toBe(TOKEN);
        expectNoTokenInUrl(srv.calls);
      } finally {
        await srv.close();
      }
    });
  });

  describe('verify', () => {
    it('200 sur project.all ⇒ panneau joignable + authentifié (clé en header)', async () => {
      const srv = await serveTrpc({ 'project.all': () => ({ json: [] }) });
      try {
        const out = await transport.verify(target(srv.url));
        expect(out.ok).toBe(true);
        expect(out.detail).toContain('authentifié');
        expect(out.latencyMs).toBeGreaterThanOrEqual(0);
        // Dokploy n'expose pas de métriques système : jamais de valeur inventée.
        expect(out.metrics).toBeNull();
        expect(srv.calls[0].proc).toBe('project.all');
        expect(srv.calls[0].apiKey).toBe(TOKEN);
        expectNoTokenInUrl(srv.calls);
      } finally {
        await srv.close();
      }
    });

    it('401/403 ⇒ jeton rejeté, message générique (aucun nom de moteur)', async () => {
      const srv = await serveTrpc({ 'project.all': () => ({ status: 401, json: {} }) });
      try {
        const out = await transport.verify(target(srv.url));
        expect(out.ok).toBe(false);
        expect(out.detail).toBe('Jeton API rejeté (401)');
        expect(out.detail).not.toMatch(/dokploy/i);
      } finally {
        await srv.close();
      }
    });

    it('panneau injoignable ⇒ ok=false avec un détail réseau (jamais une exception)', async () => {
      const srv = await serveTrpc({});
      const deadUrl = srv.url;
      await srv.close(); // port libéré → ECONNREFUSED
      const out = await transport.verify(target(deadUrl));
      expect(out.ok).toBe(false);
      expect(out.detail).toMatch(/Panneau API/);
    });
  });


  describe('createGitApp (contrat live Dokploy)', () => {
    it('enchaîne project.all → environment.byProjectId → create → saveGitProvider → saveBuildType', async () => {
      const srv = await serveTrpc({
        'project.all': () => ({ json: [{ projectId: 'proj-1', name: 'Projet partagé' }] }),
        'environment.byProjectId': () => ({
          json: [
            { environmentId: 'env-1', isDefault: false },
            { environmentId: 'env-default', isDefault: true },
          ],
        }),
        'application.create': () => ({ json: { applicationId: 'app-1' } }),
        'application.saveGitProvider': () => ({ json: { applicationId: 'app-1' } }),
        'application.saveBuildType': () => ({ json: { applicationId: 'app-1' } }),
      });
      try {
        const out = await transport.createGitApp(target(srv.url), {
          repoUrl: 'https://github.com/owner/repo.git',
          branch: 'main',
          serviceName: 'mon-service',
          buildPack: 'nixpacks',
        });
        expect(out).toEqual({ uuid: 'app-1' });
        expect(srv.calls.map((c) => c.proc)).toEqual([
          'project.all',
          'environment.byProjectId',
          'application.create',
          'application.saveGitProvider',
          'application.saveBuildType',
        ]);
        // Résolution du projet : `project.all` est une lecture SANS input
        // (l'URL ne porte donc aucune query string).
        expect(srv.calls[0].method).toBe('GET');
        expect(srv.calls[0].url).not.toContain('input=');
        // Résolution de l'environnement : clé `projectId`.
        expectQueryEnvelope(srv.calls[1]);
        expectExactKeys(srv.calls[1], ['projectId']);
        expect(srv.calls[1].input).toEqual({ projectId: 'proj-1' });
        // Création : `environmentId` est EXIGÉ par le contrat live.
        expectMutationEnvelope(srv.calls[2]);
        expectExactKeys(srv.calls[2], ['name', 'description', 'environmentId', 'sourceType']);
        expect(srv.calls[2].input).toEqual({
          name: 'mon-service',
          description: 'mon-service',
          environmentId: 'env-default',
          sourceType: 'git',
        });
        // Source Git : `customGitBranch` OBLIGATOIRE, `enableSubmodules` OMIS.
        expectMutationEnvelope(srv.calls[3]);
        expectExactKeys(srv.calls[3], [
          'applicationId',
          'customGitUrl',
          'customGitBranch',
          'customGitBuildPath',
          'watchPaths',
        ]);
        expect(srv.calls[3].input).toEqual({
          applicationId: 'app-1',
          customGitUrl: 'https://github.com/owner/repo.git',
          customGitBranch: 'main',
          customGitBuildPath: '/',
          watchPaths: [],
        });
        expect(srv.calls[3].input).not.toHaveProperty('enableSubmodules');
        // Build : les 7 champs EXIGÉS par `apiSaveBuildType`.
        expectMutationEnvelope(srv.calls[4]);
        expectExactKeys(srv.calls[4], [
          'applicationId',
          'buildType',
          'dockerfile',
          'dockerContextPath',
          'dockerBuildStage',
          'herokuVersion',
          'railpackVersion',
        ]);
        expect(srv.calls[4].input).toEqual({
          applicationId: 'app-1',
          buildType: 'nixpacks',
          dockerfile: 'Dockerfile',
          dockerContextPath: null,
          dockerBuildStage: null,
          herokuVersion: '24',
          railpackVersion: '0.15.4',
        });
        expectNoTokenInUrl(srv.calls);
      } finally {
        await srv.close();
      }
    });

    it('projectUuid explicite ⇒ aucun appel project.all (pas de liste inutile)', async () => {
      const srv = await serveTrpc({
        'environment.byProjectId': () => ({ json: [{ environmentId: 'env-1', isDefault: true }] }),
        'application.create': () => ({ json: { applicationId: 'app-2' } }),
        'application.saveGitProvider': () => ({ json: {} }),
        'application.saveBuildType': () => ({ json: {} }),
      });
      try {
        await transport.createGitApp(target(srv.url), {
          repoUrl: 'https://github.com/o/r.git',
          branch: 'main',
          serviceName: 'svc',
          projectUuid: 'proj-fixe',
        });
        expect(srv.calls.some((c) => c.proc === 'project.all')).toBe(false);
        expect(srv.calls[0].input).toEqual({ projectId: 'proj-fixe' });
      } finally {
        await srv.close();
      }
    });

    it('project.all sans projectId ⇒ repli sur id (jamais de valeur inventée)', async () => {
      const srv = await serveTrpc({
        'project.all': () => ({ json: [{ id: 'proj-legacy', name: 'Ancien' }] }),
        'environment.byProjectId': () => ({ json: [{ environmentId: 'env-1', isDefault: true }] }),
        'application.create': () => ({ json: { applicationId: 'app-3' } }),
        'application.saveGitProvider': () => ({ json: {} }),
        'application.saveBuildType': () => ({ json: {} }),
      });
      try {
        await transport.createGitApp(target(srv.url), {
          repoUrl: 'https://github.com/o/r.git',
          branch: 'main',
          serviceName: 'svc',
        });
        expect(srv.calls[1].input).toEqual({ projectId: 'proj-legacy' });
      } finally {
        await srv.close();
      }
    });


    it('aucun projet disponible ⇒ erreur explicite (jamais un uuid inventé)', async () => {
      const srv = await serveTrpc({ 'project.all': () => ({ json: [] }) });
      try {
        await expect(
          transport.createGitApp(target(srv.url), {
            repoUrl: 'https://github.com/o/r.git',
            branch: 'main',
            serviceName: 'svc',
          }),
        ).rejects.toThrow(/aucun projet disponible/i);
      } finally {
        await srv.close();
      }
    });

    it('aucun environnement dans le projet ⇒ erreur explicite, AUCUNE création', async () => {
      const srv = await serveTrpc({
        'environment.byProjectId': () => ({ json: [] }),
        'application.create': () => ({ json: { applicationId: 'app-x' } }),
      });
      try {
        await expect(
          transport.createGitApp(target(srv.url), {
            repoUrl: 'https://github.com/o/r.git',
            branch: 'main',
            serviceName: 'svc',
            projectUuid: 'proj-1',
          }),
        ).rejects.toThrow(/aucun environnement/i);
        // Jamais d'application « orpheline » : la création n'a pas été tentée.
        expect(srv.calls.some((c) => c.proc === 'application.create')).toBe(false);
      } finally {
        await srv.close();
      }
    });

    it('buildPack dockercompose ⇒ refus explicite AVANT toute mutation (zéro appel)', async () => {
      const srv = await serveTrpc({
        'application.create': () => ({ json: { applicationId: 'app-3' } }),
        'application.saveGitProvider': () => ({ json: {} }),
        'application.saveBuildType': () => ({ json: {} }),
      });
      try {
        await expect(
          transport.createGitApp(target(srv.url), {
            repoUrl: 'https://github.com/o/r.git',
            branch: 'main',
            serviceName: 'svc',
            projectUuid: 'proj-1',
            buildPack: 'dockercompose',
          }),
        ).rejects.toThrow(/non pris en charge/i);
        // Aucun build silencieusement différent : AUCUNE requête n'est partie.
        expect(srv.calls).toHaveLength(0);
      } finally {
        await srv.close();
      }
    });

    it('build static ⇒ publishDirectory et isStaticSpa sont AJOUTÉS', async () => {
      const srv = await serveTrpc({
        'environment.byProjectId': () => ({ json: [{ environmentId: 'env-1', isDefault: true }] }),
        'application.create': () => ({ json: { applicationId: 'app-4' } }),
        'application.saveGitProvider': () => ({ json: {} }),
        'application.saveBuildType': () => ({ json: {} }),
      });
      try {
        await transport.createGitApp(target(srv.url), {
          repoUrl: 'https://github.com/o/r.git',
          branch: 'main',
          serviceName: 'site',
          projectUuid: 'proj-1',
          buildPack: 'static',
          publishDirectory: 'dist',
          isStatic: true,
        });
        const build = srv.calls.find((c) => c.proc === 'application.saveBuildType');
        expectExactKeys(build as RecordedCall, [
          'applicationId',
          'buildType',
          'dockerfile',
          'dockerContextPath',
          'dockerBuildStage',
          'herokuVersion',
          'railpackVersion',
          'publishDirectory',
          'isStaticSpa',
        ]);
        expect(build?.input).toMatchObject({
          buildType: 'static',
          publishDirectory: 'dist',
          isStaticSpa: true,
        });
      } finally {
        await srv.close();
      }
    });


    it('baseDirectory ⇒ customGitBuildPath préfixé par « / »', async () => {
      const srv = await serveTrpc({
        'environment.byProjectId': () => ({ json: [{ environmentId: 'env-1', isDefault: true }] }),
        'application.create': () => ({ json: { applicationId: 'app-5' } }),
        'application.saveGitProvider': () => ({ json: {} }),
        'application.saveBuildType': () => ({ json: {} }),
      });
      try {
        await transport.createGitApp(target(srv.url), {
          repoUrl: 'https://github.com/o/r.git',
          branch: 'feat/x',
          serviceName: 'svc',
          projectUuid: 'proj-1',
          baseDirectory: 'apps/web',
        });
        const git = srv.calls.find((c) => c.proc === 'application.saveGitProvider');
        expect(git?.input).toMatchObject({
          customGitBuildPath: '/apps/web',
          customGitBranch: 'feat/x',
        });
      } finally {
        await srv.close();
      }
    });

    it('branche absente ⇒ « main » (branche OBLIGATOIRE côté contrat live)', async () => {
      const srv = await serveTrpc({
        'environment.byProjectId': () => ({ json: [{ environmentId: 'env-1', isDefault: true }] }),
        'application.create': () => ({ json: { applicationId: 'app-6' } }),
        'application.saveGitProvider': () => ({ json: {} }),
        'application.saveBuildType': () => ({ json: {} }),
      });
      try {
        await transport.createGitApp(target(srv.url), {
          repoUrl: 'https://github.com/o/r.git',
          branch: '',
          serviceName: 'svc',
          projectUuid: 'proj-1',
        });
        const git = srv.calls.find((c) => c.proc === 'application.saveGitProvider');
        expect(git?.input).toMatchObject({ customGitBranch: 'main' });
      } finally {
        await srv.close();
      }
    });

    it('variables d’environnement ⇒ application.saveEnvironment (5 clés exactes)', async () => {
      const srv = await serveTrpc({
        'environment.byProjectId': () => ({ json: [{ environmentId: 'env-1', isDefault: true }] }),
        'application.create': () => ({ json: { applicationId: 'app-7' } }),
        'application.saveGitProvider': () => ({ json: {} }),
        'application.saveBuildType': () => ({ json: {} }),
        'application.saveEnvironment': () => ({ json: {} }),
      });
      try {
        await transport.createGitApp(target(srv.url), {
          repoUrl: 'https://github.com/o/r.git',
          branch: 'main',
          serviceName: 'svc',
          projectUuid: 'proj-1',
          environment: { A: '1', B: '2' },
        });
        const env = srv.calls.find((c) => c.proc === 'application.saveEnvironment');
        expectMutationEnvelope(env as RecordedCall);
        expectExactKeys(env as RecordedCall, [
          'applicationId',
          'env',
          'buildArgs',
          'buildSecrets',
          'createEnvFile',
        ]);
        expect(env?.input).toEqual({
          applicationId: 'app-7',
          env: 'A=1\nB=2',
          buildArgs: '',
          buildSecrets: '',
          createEnvFile: true,
        });
      } finally {
        await srv.close();
      }
    });


    it('création refusée (HTTP 500) ⇒ erreur bornée et lisible', async () => {
      const srv = await serveTrpc({
        'environment.byProjectId': () => ({ json: [{ environmentId: 'env-1', isDefault: true }] }),
        'application.create': () => ({ status: 500, raw: 'boom interne' }),
      });
      try {
        await expect(
          transport.createGitApp(target(srv.url), {
            repoUrl: 'https://github.com/o/r.git',
            branch: 'main',
            serviceName: 'svc',
            projectUuid: 'proj-1',
          }),
        ).rejects.toThrow(/création de l'application refusée \(HTTP 500\).*boom interne/);
      } finally {
        await srv.close();
      }
    });

    it('source Git refusée ⇒ erreur explicite, le build n’est JAMAIS joué', async () => {
      const srv = await serveTrpc({
        'environment.byProjectId': () => ({ json: [{ environmentId: 'env-1', isDefault: true }] }),
        'application.create': () => ({ json: { applicationId: 'app-8' } }),
        'application.saveGitProvider': () => ({ status: 400, raw: 'branche invalide' }),
        'application.saveBuildType': () => ({ json: {} }),
      });
      try {
        await expect(
          transport.createGitApp(target(srv.url), {
            repoUrl: 'https://github.com/o/r.git',
            branch: 'main',
            serviceName: 'svc',
            projectUuid: 'proj-1',
          }),
        ).rejects.toThrow(/source Git refusée \(HTTP 400\).*branche invalide/);
        expect(srv.calls.some((c) => c.proc === 'application.saveBuildType')).toBe(false);
      } finally {
        await srv.close();
      }
    });

    it('type de build refusé ⇒ erreur explicite (jamais de faux succès)', async () => {
      const srv = await serveTrpc({
        'environment.byProjectId': () => ({ json: [{ environmentId: 'env-1', isDefault: true }] }),
        'application.create': () => ({ json: { applicationId: 'app-9' } }),
        'application.saveGitProvider': () => ({ json: {} }),
        'application.saveBuildType': () => ({ status: 400, raw: 'build type invalide' }),
      });
      try {
        await expect(
          transport.createGitApp(target(srv.url), {
            repoUrl: 'https://github.com/o/r.git',
            branch: 'main',
            serviceName: 'svc',
            projectUuid: 'proj-1',
          }),
        ).rejects.toThrow(/type de build refusé \(HTTP 400\)/);
      } finally {
        await srv.close();
      }
    });

    it('réponse de création sans identifiant ⇒ erreur explicite', async () => {
      const srv = await serveTrpc({
        'environment.byProjectId': () => ({ json: [{ environmentId: 'env-1', isDefault: true }] }),
        'application.create': () => ({ json: { name: 'sans-id' } }),
      });
      try {
        await expect(
          transport.createGitApp(target(srv.url), {
            repoUrl: 'https://github.com/o/r.git',
            branch: 'main',
            serviceName: 'svc',
            projectUuid: 'proj-1',
          }),
        ).rejects.toThrow(/sans identifiant/i);
      } finally {
        await srv.close();
      }
    });
  });


  describe('déploiement, limites et environnement', () => {
    it('deployApp envoie application.deploy avec la SEULE clé applicationId', async () => {
      const srv = await serveTrpc({ 'application.deploy': () => ({ json: {} }) });
      try {
        await expect(transport.deployApp(target(srv.url), 'app-1')).resolves.toBeUndefined();
        const call = srv.calls[0];
        expectMutationEnvelope(call);
        expect(call.proc).toBe('application.deploy');
        expectExactKeys(call, ['applicationId']);
        expect(call.input).toEqual({ applicationId: 'app-1' });
      } finally {
        await srv.close();
      }
    });

    it('deployApp refusé ⇒ erreur HTTP explicite', async () => {
      const srv = await serveTrpc({ 'application.deploy': () => ({ status: 500, raw: 'ko' }) });
      try {
        await expect(transport.deployApp(target(srv.url), 'app-1')).rejects.toThrow(/HTTP 500/);
      } finally {
        await srv.close();
      }
    });

    it('applyAppLimits traduit cpus/memory en cpuLimit/memoryLimit', async () => {
      const srv = await serveTrpc({ 'application.update': () => ({ json: {} }) });
      try {
        await transport.applyAppLimits(target(srv.url), 'app-1', { cpus: '1', memory: '512m' });
        const call = srv.calls[0];
        expectMutationEnvelope(call);
        expectExactKeys(call, ['applicationId', 'cpuLimit', 'memoryLimit']);
        expect(call.input).toEqual({ applicationId: 'app-1', cpuLimit: '1', memoryLimit: '512m' });
      } finally {
        await srv.close();
      }
    });

    it('applyAppLimits sans limite ⇒ aucun appel réseau', async () => {
      const srv = await serveTrpc({});
      try {
        await expect(
          transport.applyAppLimits(target(srv.url), 'app-1', {}),
        ).resolves.toBeUndefined();
        expect(srv.calls).toHaveLength(0);
      } finally {
        await srv.close();
      }
    });

    it('setAppEnvironment envoie une chaîne KEY=VALUE (contrat live)', async () => {
      const srv = await serveTrpc({ 'application.saveEnvironment': () => ({ json: {} }) });
      try {
        await transport.setAppEnvironment(target(srv.url), 'app-1', { A: '1', B: '2' });
        const call = srv.calls[0];
        expectMutationEnvelope(call);
        expectExactKeys(call, [
          'applicationId',
          'env',
          'buildArgs',
          'buildSecrets',
          'createEnvFile',
        ]);
        expect(call.input).toEqual({
          applicationId: 'app-1',
          env: 'A=1\nB=2',
          buildArgs: '',
          buildSecrets: '',
          createEnvFile: true,
        });
      } finally {
        await srv.close();
      }
    });

    it('setAppEnvironment sans variable ⇒ aucun appel réseau', async () => {
      const srv = await serveTrpc({});
      try {
        await transport.setAppEnvironment(target(srv.url), 'app-1', {});
        expect(srv.calls).toHaveLength(0);
      } finally {
        await srv.close();
      }
    });
  });


  describe('domaine et port runtime', () => {
    it('setAppDomains crée UN domaine par fqdn et transmet le port résolu', async () => {
      const srv = await serveTrpc({ 'domain.create': () => ({ json: {} }) });
      try {
        await transport.setAppDomains(
          target(srv.url),
          'app-1',
          ['https://ancien.fr/', 'nouveau.fr'],
          8080,
        );
        expect(srv.calls.map((c) => c.proc)).toEqual(['domain.create', 'domain.create']);
        expectMutationEnvelope(srv.calls[0]);
        // CONTRAT LIVE : `host` (et non `domain`), `domainType` (et non `type`).
        expectExactKeys(srv.calls[0], [
          'applicationId',
          'host',
          'domainType',
          'certificateType',
          'https',
          'port',
        ]);
        expect(srv.calls[0].input).toEqual({
          applicationId: 'app-1',
          host: 'ancien.fr',
          domainType: 'application',
          certificateType: 'letsencrypt',
          https: true,
          port: 8080,
        });
        expect(srv.calls[1].input).toMatchObject({ host: 'nouveau.fr', port: 8080 });
      } finally {
        await srv.close();
      }
    });

    it('setAppDomains sans port ⇒ champ port OMIS (jamais une valeur inventée)', async () => {
      const srv = await serveTrpc({ 'domain.create': () => ({ json: {} }) });
      try {
        await transport.setAppDomain(target(srv.url), 'app-1', 'mon-site.fr');
        expectExactKeys(srv.calls[0], [
          'applicationId',
          'host',
          'domainType',
          'certificateType',
          'https',
        ]);
        expect(srv.calls[0].input).not.toHaveProperty('port');
      } finally {
        await srv.close();
      }
    });

    it('setAppDomains sans domaine ⇒ refus explicite, aucun appel', async () => {
      const srv = await serveTrpc({});
      try {
        await expect(
          transport.setAppDomains(target(srv.url), 'app-1', ['  ']),
        ).rejects.toThrow(/aucun domaine/i);
        expect(srv.calls).toHaveLength(0);
      } finally {
        await srv.close();
      }
    });

    it('domain.create refusé ⇒ erreur explicite', async () => {
      const srv = await serveTrpc({
        'domain.create': () => ({ status: 400, raw: 'host invalide' }),
      });
      try {
        await expect(
          transport.setAppDomain(target(srv.url), 'app-1', 'mon-site.fr'),
        ).rejects.toThrow(/domaine refusé \(HTTP 400\)/);
      } finally {
        await srv.close();
      }
    });

    it('applyNodePort pose PORT et accepte un domaine cohérent', async () => {
      const srv = await serveTrpc({
        'application.saveEnvironment': () => ({ json: {} }),
        'application.one': () => ({ json: { domains: [{ host: 'mon-site.fr', port: 8080 }] } }),
      });
      try {
        await expect(
          transport.applyNodePort(target(srv.url), 'app-1', 8080),
        ).resolves.toBeUndefined();
        expect(srv.calls[0].proc).toBe('application.saveEnvironment');
        expect(srv.calls[0].input).toMatchObject({ env: 'PORT=8080' });
        expectQueryEnvelope(srv.calls[1]);
        expectExactKeys(srv.calls[1], ['applicationId']);
      } finally {
        await srv.close();
      }
    });

    it('applyNodePort refuse un domaine routé sur un AUTRE port (fail-closed)', async () => {
      const srv = await serveTrpc({
        'application.saveEnvironment': () => ({ json: {} }),
        'application.one': () => ({ json: { domains: [{ host: 'mon-site.fr', port: 3000 }] } }),
      });
      try {
        await expect(
          transport.applyNodePort(target(srv.url), 'app-1', 8080),
        ).rejects.toThrow(/ne correspond pas au port résolu \(8080\)/);
      } finally {
        await srv.close();
      }
    });

    it('applyNodePort refuse des domaines à ports incohérents entre eux', async () => {
      const srv = await serveTrpc({
        'application.saveEnvironment': () => ({ json: {} }),
        'application.one': () => ({
          json: {
            domains: [
              { host: 'a.fr', port: 8080 },
              { host: 'b.fr', port: 9090 },
            ],
          },
        }),
      });
      try {
        await expect(
          transport.applyNodePort(target(srv.url), 'app-1', 8080),
        ).rejects.toThrow(/ports de domaine incohérents/);
      } finally {
        await srv.close();
      }
    });

    it('resolveExposedPort lit le port du domaine, null si ambigu ou absent', async () => {
      let domains: unknown = [{ host: 'mon-site.fr', port: '8080' }];
      const srv = await serveTrpc({ 'application.one': () => ({ json: { domains } }) });
      try {
        await expect(transport.resolveExposedPort(target(srv.url), 'app-1')).resolves.toBe(8080);

        domains = [
          { host: 'a.fr', port: 8080 },
          { host: 'b.fr', port: 9090 },
        ];
        await expect(transport.resolveExposedPort(target(srv.url), 'app-1')).resolves.toBeNull();

        domains = [];
        await expect(transport.resolveExposedPort(target(srv.url), 'app-1')).resolves.toBeNull();
      } finally {
        await srv.close();
      }
    });
  });


  describe('statut et cycle de vie', () => {
    it('deploymentStatus remonte le statut BRUT porté par applicationStatus', async () => {
      const srv = await serveTrpc({
        'application.one': () => ({ json: { applicationStatus: 'running' } }),
      });
      try {
        const out = await transport.deploymentStatus(target(srv.url), 'app-1');
        // `running` = BUILD en cours chez Dokploy : le transport ne l’interprète pas.
        expect(out.rawStatus).toBe('running');
        expect(out.detail).toBeUndefined();
      } finally {
        await srv.close();
      }
    });

    it('deploymentStatus : repli sur le champ `status` si `applicationStatus` est absent', async () => {
      const srv = await serveTrpc({ 'application.one': () => ({ json: { status: 'done' } }) });
      try {
        const out = await transport.deploymentStatus(target(srv.url), 'app-1');
        expect(out.rawStatus).toBe('done');
      } finally {
        await srv.close();
      }
    });

    it('deploymentStatus illisible ⇒ unknown + détail, jamais une exception', async () => {
      const srv = await serveTrpc({ 'application.one': () => ({ status: 500, raw: 'ko' }) });
      try {
        const out = await transport.deploymentStatus(target(srv.url), 'app-1');
        expect(out.rawStatus).toBe('unknown');
        expect(out.detail).toContain('500');
      } finally {
        await srv.close();
      }
    });

    it('deploymentStatus sur panneau INJOIGNABLE ⇒ unknown + détail, jamais une exception', async () => {
      // Panneau arrêté (ou port fermé) : l'observation du statut est
      // best-effort — elle ne doit JAMAIS faire échouer la boucle de suivi.
      const srv = await serveTrpc({});
      const closedUrl = srv.url;
      await srv.close();
      const out = await transport.deploymentStatus(target(closedUrl), 'app-1');
      expect(out.rawStatus).toBe('unknown');
      expect(out.detail).toContain('Panneau API');
    });

    it('deploymentStatus en TIMEOUT (panneau saturé par un build) ⇒ unknown, jamais une exception', async () => {
      // Serveur « trou noir » : la connexion est acceptée, la réponse ne vient
      // JAMAIS → le timeout du transport se déclenche (panneau saturé).
      const sockets: net.Socket[] = [];
      const blackhole = net.createServer((socket) => sockets.push(socket));
      await new Promise<void>((resolve) =>
        blackhole.listen(0, '127.0.0.1', () => resolve()),
      );
      const port = (blackhole.address() as net.AddressInfo).port;
      try {
        const out = await transport.deploymentStatus(
          target(`http://127.0.0.1:${port}`),
          'app-1',
        );
        expect(out.rawStatus).toBe('unknown');
        expect(out.detail).toContain('Délai dépassé');
      } finally {
        for (const socket of sockets) socket.destroy();
        await new Promise<void>((resolve) => blackhole.close(() => resolve()));
      }
    });

    it('resolveExposedPort sur panneau INJOIGNABLE ⇒ null (jamais de port inventé)', async () => {
      const srv = await serveTrpc({});
      const closedUrl = srv.url;
      await srv.close();
      await expect(
        transport.resolveExposedPort(target(closedUrl), 'app-1'),
      ).resolves.toBeNull();
    });

    it('stop/start/delete : 404 = succès (idempotence, app déjà absente)', async () => {
      const srv = await serveTrpc({
        'application.stop': () => ({ status: 404, json: {} }),
        'application.start': () => ({ status: 404, json: {} }),
        'application.delete': () => ({ status: 404, json: {} }),
      });
      try {
        await expect(
          transport.stopApplication(target(srv.url), 'app-1'),
        ).resolves.toBeUndefined();
        await expect(
          transport.startApplication(target(srv.url), 'app-1'),
        ).resolves.toBeUndefined();
        await expect(
          transport.deleteApplication(target(srv.url), 'app-1'),
        ).resolves.toBeUndefined();
        expect(srv.calls.map((c) => c.proc)).toEqual([
          'application.stop',
          'application.start',
          'application.delete',
        ]);
        for (const call of srv.calls) {
          expectMutationEnvelope(call);
          expectExactKeys(call, ['applicationId']);
          expect(call.input).toEqual({ applicationId: 'app-1' });
        }
      } finally {
        await srv.close();
      }
    });

    it('une suppression refusée (500) lève une erreur explicite', async () => {
      const srv = await serveTrpc({
        'application.delete': () => ({ status: 500, raw: 'refus' }),
      });
      try {
        await expect(
          transport.deleteApplication(target(srv.url), 'app-1'),
        ).rejects.toThrow(/suppression refusée \(HTTP 500\)/);
      } finally {
        await srv.close();
      }
    });
  });

  describe('projets et serveurs', () => {
    it('listProjects mappe projectId→uuid et écarte les entrées incomplètes', async () => {
      const srv = await serveTrpc({
        'project.all': () => ({
          json: [
            { projectId: 'proj-1', name: 'Partagé', description: 'commun' },
            { id: 'proj-2', name: 'Client' },
            { projectId: 'proj-3' }, // sans nom → écarté
          ],
        }),
      });
      try {
        const out = await transport.listProjects(target(srv.url));
        expect(out).toEqual([
          { uuid: 'proj-1', name: 'Partagé', description: 'commun' },
          { uuid: 'proj-2', name: 'Client', description: null },
        ]);
      } finally {
        await srv.close();
      }
    });

    it('listProjects refusé ⇒ erreur explicite', async () => {
      const srv = await serveTrpc({ 'project.all': () => ({ status: 500, raw: 'ko' }) });
      try {
        await expect(transport.listProjects(target(srv.url))).rejects.toThrow(
          /liste des projets refusée \(HTTP 500\)/,
        );
      } finally {
        await srv.close();
      }
    });

    it('createProject extrait project.projectId (contrat live)', async () => {
      const srv = await serveTrpc({
        'project.create': () => ({ json: { project: { projectId: 'proj-new' } } }),
      });
      try {
        await expect(
          transport.createProject(target(srv.url), { name: 'client-ab12', description: 'dedie' }),
        ).resolves.toEqual({ uuid: 'proj-new', name: 'client-ab12' });
        const call = srv.calls[0];
        expectMutationEnvelope(call);
        expectExactKeys(call, ['name', 'description']);
        expect(call.input).toEqual({ name: 'client-ab12', description: 'dedie' });
      } finally {
        await srv.close();
      }
    });

    it('createProject : repli projectId, puis échec explicite sans identifiant', async () => {
      let reply: unknown = { projectId: 'proj-flat' };
      const srv = await serveTrpc({ 'project.create': () => ({ json: reply }) });
      try {
        await expect(
          transport.createProject(target(srv.url), { name: 'client-cd34' }),
        ).resolves.toEqual({ uuid: 'proj-flat', name: 'client-cd34' });

        reply = { name: 'sans-id' };
        await expect(
          transport.createProject(target(srv.url), { name: 'client-ef56' }),
        ).rejects.toThrow(/sans identifiant/i);
      } finally {
        await srv.close();
      }
    });

    it('listServers renvoie une liste VIDE (Dokploy n’expose pas d’inventaire)', async () => {
      const srv = await serveTrpc({});
      try {
        await expect(transport.listServers(target(srv.url))).resolves.toEqual([]);
        expect(srv.calls).toHaveLength(0);
      } finally {
        await srv.close();
      }
    });
  });
});
