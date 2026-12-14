// Client HTTP partagé par TOUS les transports de panneau (Coolify, Hestia,
// Dokploy). Extraite de `panel-transport.factory.ts` pour éviter la duplication
// des helpers (une seule implémentation = un seul point de maintenance) et pour
// que le transport Dokploy puisse les importer SANS créer de cycle avec la
// factory (qui, elle, construit le transport).
//
// PROTECTION DES SECRETS : aucune requête n'est journalisée ici (ni URL, ni
// headers, ni corps). Les en-têtes d'authentification (`Authorization`,
// `x-api-key`) ne quittent jamais cette fonction : seuls le statut et le corps
// de RÉPONSE sont remontés à l'appelant, qui n'inclut dans ses messages
// d'erreur qu'un extrait borné du corps.

import * as http from 'node:http';
import * as https from 'node:https';

/**
 * Requête HTTP unique avec timeout ; on collecte le corps texte.
 * Méthode + corps JSON optionnels (POST des opérations de déploiement).
 */
export function httpRequest(
  method: string,
  href: string,
  headers: http.OutgoingHttpHeaders,
  strictTls: boolean,
  timeoutMs: number,
  body?: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(href);
    const isHttps = urlObj.protocol === 'https:';
    const reqLib = (isHttps ? https : http) as typeof http;
    const opts: https.RequestOptions = {
      method,
      hostname: urlObj.hostname,
      port: Number(urlObj.port) || (isHttps ? 443 : 80),
      path: `${urlObj.pathname}${urlObj.search}`,
      rejectUnauthorized: !!strictTls,
      headers: { 'User-Agent': 'iCodePanel/1.0', ...headers },
    };

    let settled = false;
    const settleOk = (status: number, body: string) => {
      if (settled) return;
      settled = true;
      resolve({ status, body });
    };
    const req = reqLib.request(opts, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const status = res.statusCode ?? 0;
        settleOk(status, Buffer.concat(chunks).toString('utf8'));
      });
    });
    const timer = setTimeout(() => {
      try {
        req.destroy();
      } catch {
        /* noop */
      }
      const err = new Error(`timeout-${timeoutMs}`) as NodeJS.ErrnoException;
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);

    req.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(err);
    });
    if (body) req.write(body);
    req.end();
  });
}

/** Requête GET unique avec timeout ; on collecte le corps (JSON pour la version). */
export function httpGet(
  href: string,
  headers: http.OutgoingHttpHeaders,
  strictTls: boolean,
  timeoutMs: number,
): Promise<{ status: number; body: string }> {
  return httpRequest('GET', href, headers, strictTls, timeoutMs);
}

/** Requête avec corps JSON (POST des opérations de déploiement). */
export function httpJson(
  method: string,
  href: string,
  headers: http.OutgoingHttpHeaders,
  strictTls: boolean,
  timeoutMs: number,
  body?: string,
): Promise<{ status: number; body: string }> {
  return httpRequest(
    method,
    href,
    { 'Content-Type': 'application/json', ...headers },
    strictTls,
    timeoutMs,
    body,
  );
}

/** Messages d'échec réseau dans la même veine que la sonde (Phase 8). */
export function networkDetail(err: NodeJS.ErrnoException, timeoutMs: number): string {
  const code = err.code ?? '';
  if (code === 'ECONNREFUSED') return 'Connexion refusée';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'Hôte introuvable';
  if (code === 'ETIMEDOUT') return `Délai dépassé (${timeoutMs} ms)`;
  const msg = String(err.message ?? code);
  if (
    msg.toLowerCase().includes('certificate') ||
    msg.includes('UNABLE_TO_VERIFY') ||
    msg.includes('CERT_HAS_EXPIRED')
  ) {
    return `Erreur TLS : ${msg}`;
  }
  return msg;
}
