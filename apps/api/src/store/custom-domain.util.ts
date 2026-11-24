/**
 * GO P1/P2-B — utilitaires PURS du domaine personnalisé (FQDN choisi par le
 * client). Aucun accès réseau, aucune base : fonctions pures, testables
 * isolément, réutilisées par le checkout, le contrôleur public et le service
 * de vérification DNS.
 *
 * Principes (cf. GO « P1 — API checkout » / « P2-B — API du domaine ») :
 *  - NORMALISATION STRICTE : minuscules, espaces retirés, point final retiré
 *    (« example.com. » ≡ « example.com »). RIEN d'autre n'est « corrigé » :
 *    un schéma, un port, un chemin ou un caractère non-ASCII sont REFUSÉS
 *    (le client doit fournir un FQDN, pas une URL).
 *  - VALIDATION LDH stricte : labels 1-63 caractères, `a-z0-9-`, pas de
 *    tiret en tête/queue, au moins 2 labels, TLD alphabétique (ou punycode
 *    `xn--`). Les adresses IP sont donc refusées (le domaine est un nom).
 *  - AUCUNE conversion implicite : pas d'IDNA, pas de traduction ; le refus
 *    est explicite pour que le client sache quoi corriger.
 *  - GO P2-B : le challenge TXT et le HMAC sont SUPPRIMÉS. La preuve de
 *    possession est désormais l'ENREGISTREMENT A (résolution vers l'IP
 *    publique du serveur d'hébergement) ; seule une IPv4 PUBLIQUE peut donc
 *    être publiée comme cible d'un enregistrement A.
 *  - GO P2-B : la règle d'ÉLIGIBILITÉ d'un produit au domaine personnalisé est
 *    factorisée ICI (source unique partagée par le checkout et la vue
 *    publique) : aucune divergence possible entre l'API et le web.
 */

/** Longueur maximale d'un FQDN (RFC 1035). */
export const CUSTOM_DOMAIN_MAX_LENGTH = 253;

/** TTL proposé au client pour son enregistrement A (secondes). */
export const CUSTOM_DOMAIN_A_TTL = 300;

/**
 * Motifs de rejet NORMALISÉS (contrat API stable : le message lisible est
 * composé par l'appelant, la machine ne renvoie que le motif).
 */
export type CustomDomainRejectReason =
  | 'empty'
  | 'invalid_format'
  | 'too_long'
  | 'not_fqdn'
  | 'platform_owned'
  | 'reserved';

export interface CustomDomainValidation {
  /** true = le FQDN est syntaxiquement exploitable. */
  ok: boolean;
  /** FQDN canonique (minuscules, sans point final) — vide si rejet. */
  fqdn: string;
  /** Motif du rejet (absent si `ok`). */
  reason?: CustomDomainRejectReason;
}

/** Label DNS « LDH » : alphanumériques + tirets, pas de tiret aux extrémités. */
const LABEL_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/**
 * Normalisation canonique d'une saisie client. Renvoie `null` si l'entrée est
 * vide (après trim) — l'absence de domaine personnalisé est un choix
 * légitime, pas une erreur.
 */
export function normalizeCustomDomain(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;
  return trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed;
}

/**
 * Validation stricte d'un FQDN déjà normalisé. Ne lève jamais : renvoie un
 * verdict + le motif (l'appelant décide du code HTTP et du message).
 */
export function validateCustomDomain(fqdn: string): CustomDomainValidation {
  if (!fqdn) return { ok: false, fqdn: '', reason: 'empty' };
  if (fqdn.length > CUSTOM_DOMAIN_MAX_LENGTH) return { ok: false, fqdn, reason: 'too_long' };
  // jeu de caractères strict : refuse schéma (« https:// »), port (« :443 »),
  // chemin (« /x »), espace, IDN non-ASCII, caractères de contrôle.
  if (!/^[a-z0-9.-]+$/.test(fqdn)) return { ok: false, fqdn, reason: 'invalid_format' };
  if (fqdn.includes('..')) return { ok: false, fqdn, reason: 'invalid_format' };
  const labels = fqdn.split('.');
  if (labels.length < 2) return { ok: false, fqdn, reason: 'not_fqdn' };
  for (const label of labels) {
    if (!label || label.length > 63) return { ok: false, fqdn, reason: 'invalid_format' };
    if (!LABEL_PATTERN.test(label)) return { ok: false, fqdn, reason: 'invalid_format' };
  }
  const tld = labels[labels.length - 1]!;
  const isAlphaTld = /^[a-z]{2,}$/.test(tld);
  const isPunycodeTld = /^xn--[a-z0-9]+$/.test(tld);
  if (!isAlphaTld && !isPunycodeTld) return { ok: false, fqdn, reason: 'not_fqdn' };
  return { ok: true, fqdn };
}

/**
 * Le FQDN candidat est-il situé SOUS une racine détenue par la plateforme
 * (zone Cloudflare CODE DIALI) — ou est-il cette racine elle-même ?
 * Un tel domaine ne peut PAS être revendiqué comme « domaine externe » : il
 * appartient déjà à l'espace des sous-domaines gratuits.
 */
export function isWithinPlatformRoot(fqdn: string, root: string): boolean {
  const candidate = fqdn.trim().toLowerCase().replace(/\.$/, '');
  const base = root.trim().toLowerCase().replace(/\.$/, '');
  if (!candidate || !base) return false;
  return candidate === base || candidate.endsWith(`.${base}`);
}

// ── IPv4 PUBLIQUE (cible d'un enregistrement A) ───────────────────────────────

/** Un octet IPv4 décimal (0-255, sans zéro initial). */
const IPV4_OCTET = '(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])';
const IPV4_RE = new RegExp(`^${IPV4_OCTET}(\\.${IPV4_OCTET}){3}$`);

/**
 * L'adresse est-elle une IPv4 PUBLIQUE (donc utilisable comme cible d'un
 * enregistrement A exposed au client) ?
 *
 * Sont REFUSÉS : le réseau (0/8), le loopback (127/8), le link-local
 * (169.254/16), les trois plages privées (10/8, 172.16/12, 192.168/16), la
 * CGNAT (100.64/10) et le multicast/réservé (224/4+). Une IPv6 n'est jamais
 * une cible A : elle est refusée par la syntaxe.
 *
 * GO P2-B : l'IP du PANNEAU Coolify (ou du hostname de panel) n'est JAMAIS
 * utilisée comme cible : seule l'IP déclarée du serveur d'HÉBERGEMENT fait
 * foi (cf. `CustomDomainService.expectedIpv4`).
 */
export function isPublicIpv4(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  const raw = value.trim();
  if (!IPV4_RE.test(raw)) return false;
  const [a, b] = raw.split('.').map((n) => Number(n));
  if (a === 0 || a === 127) return false; // réseau / loopback
  if (a === 169 && b === 254) return false; // link-local
  if (a === 10) return false; // privé
  if (a === 172 && b >= 16 && b <= 31) return false; // privé
  if (a === 192 && b === 168) return false; // privé
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a >= 224) return false; // multicast / réservé
  return true;
}

/**
 * Éligibilité d'un produit au DOMAINE PERSONNALISÉ (source unique de vérité).
 *
 *  - `domainRequired` : le produit exige un domaine client ;
 *  - `freeSubdomainRule` : le produit propose le sous-domaine gratuit, donc
 *    le choix « mon propre domaine » doit exister en alternative ;
 *  - `moduleParams.allowCustomDomain` : opt-in explicite par module.
 *
 * Partagée par `CheckoutService` (contrôle serveur) et `ProductsService`
 * (exposition publique `customDomainAllowed`) : les deux ne peuvent plus
 * diverger.
 */
export function productAcceptsCustomDomain(input: {
  domainRequired?: boolean | null;
  freeSubdomainRule?: unknown | null;
  moduleParams?: unknown | null;
}): boolean {
  if (input.domainRequired === true) return true;
  if (input.freeSubdomainRule) return true;
  const params = (input.moduleParams ?? {}) as Record<string, unknown>;
  return params.allowCustomDomain === true;
}
