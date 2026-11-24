import { Injectable } from '@nestjs/common';

/**
 * Preuve de disponibilité HTTP/HTTPS — extraite de ProvisioningService.isServed
 * (17B.3A) pour un usage partagé (awaitAppReady aujourd'hui, réconciliateur 17B
 * demain), SANS changement de comportement : HEAD `https://<fqdn>`,
 * redirects suivis, 2xx/3xx = servi, toute autre issue (timeout, DNS non prêt,
 * erreur réseau, AbortError, statut non accepté) = false. Aucune requête
 * mutative, aucun secret/contenu journalisé.
 */
@Injectable()
export class HttpAvailabilityService {
  private readonly defaultTimeoutMs = 8000;
  private readonly fqdnPattern = /^[a-z0-9.\-]+$/i;

  async isServed(fqdn: string, timeoutMs: number = this.defaultTimeoutMs): Promise<boolean> {
    const host = fqdn.trim();
    if (!host || host.length > 253 || !this.fqdnPattern.test(host)) return false;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`https://${host}`, {
        method: 'HEAD',
        redirect: 'follow',
        signal: controller.signal,
      });
      return res.status >= 200 && res.status < 400;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      controller.abort(); // libère les écoutes restantes ; idempotent après résolution normale
    }
  }

  /**
   * GO P3/P5 — SONDE DE PREUVE PUBLIQUE (contenu attendu), en complément de
   * `isServed` (qui ne teste que le statut).
   *
   * Différences assumées :
   *  - lecture du CORPS (bornée à 64 KiB) : une page servie mais VIDE n'est
   *    pas une preuve de disponibilité du contenu ;
   *  - schéma explicite (`https` par défaut, `http` en repli) : un domaine
   *    client pointé directement sur le serveur de sortie peut ne pas avoir de
   *    certificat valide pour ce nom — la preuve est alorscollected en HTTP
   *    clair, TOUJOURS combinée à la preuve de résolution du domaine (A) par
   *    l'appelant (un 200 HTTP seul ne prouve rien) ;
   *  - aucune requête mutative, aucun secret journalisé, aucun corps stocké.
   */
  async probe(
    fqdn: string,
    scheme: 'https' | 'http' = 'https',
    timeoutMs: number = this.defaultTimeoutMs,
  ): Promise<{
    ok: boolean;
    status: number | null;
    bytes: number;
    contentType: string | null;
    scheme: 'https' | 'http';
  }> {
    const host = fqdn.trim();
    const empty = { ok: false, status: null, bytes: 0, contentType: null, scheme };
    if (!host || host.length > 253 || !this.fqdnPattern.test(host)) return empty;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${scheme}://${host}`, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'user-agent': 'CodeDiali-Proof/1.0 (+public-availability-probe)' },
      });
      const contentType = res.headers.get('content-type');
      // Lecture BORNÉE : on compte les octets servis (preuve de contenu) sans
      // jamais télécharger une page entière ni la conserver.
      let bytes = 0;
      const reader = res.body?.getReader();
      if (reader) {
        try {
          while (bytes < 65_536) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value?.byteLength ?? 0;
          }
        } finally {
          await reader.cancel().catch(() => undefined);
        }
      }
      const status = res.status;
      const ok = status >= 200 && status < 400 && bytes > 0;
      return { ok, status, bytes, contentType, scheme };
    } catch {
      return empty;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }
}