import {
  CUSTOM_DOMAIN_A_TTL,
  CUSTOM_DOMAIN_MAX_LENGTH,
  isPublicIpv4,
  isWithinPlatformRoot,
  normalizeCustomDomain,
  productAcceptsCustomDomain,
  validateCustomDomain,
} from './custom-domain.util';

// GO P1/P3 — utilitaires PURS du domaine personnalisé : aucune base, aucun
// réseau, aucune horloge. Ces tests fixent le CONTRAT de normalisation et de
// validation (fail-fast, aucune conversion implicite) : une régression ici
// ouvrirait la voie à une commande portant un FQDN invalide, à une URL en
// guise de domaine, ou à un domaine appartenant à la plateforme.

describe('custom-domain.util — NORMALISATION (strict, sans conversion implicite)', () => {
  it('minuscules, espaces de bord et point final retirés', () => {
    expect(normalizeCustomDomain('  Mon-Site.FR.  ')).toBe('mon-site.fr');
    expect(normalizeCustomDomain('MON-SITE.FR')).toBe('mon-site.fr');
    expect(normalizeCustomDomain('mon-site.fr.')).toBe('mon-site.fr');
  });

  it('chaîne vide / espaces seuls ⇒ null (absence de domaine = choix légitime)', () => {
    expect(normalizeCustomDomain('   ')).toBeNull();
    expect(normalizeCustomDomain('')).toBeNull();
    expect(normalizeCustomDomain(null)).toBeNull();
    expect(normalizeCustomDomain(undefined)).toBeNull();
  });

  it('AUCUNE conversion IDNA implicite : le caractère non ASCII est conservé puis REFUSÉ', () => {
    expect(normalizeCustomDomain('mön-site.fr')).toBe('mön-site.fr');
    const verdict = validateCustomDomain(normalizeCustomDomain('mön-site.fr')!);
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toBe('invalid_format');
  });
});

describe('custom-domain.util — VALIDATION LDH stricte', () => {
  it('FQDN valides acceptés (1, 2 et 3 labels, TLD long)', () => {
    expect(validateCustomDomain('mon-site.fr')).toEqual({ ok: true, fqdn: 'mon-site.fr' });
    expect(validateCustomDomain('a.b.c.example.co.uk').ok).toBe(true);
    expect(validateCustomDomain('x1-y2.z9.fr').ok).toBe(true);
  });

  it('TLD punycode accepté, TLD numérique REFUSÉ', () => {
    expect(validateCustomDomain('xn--80ak6aa92e.com').ok).toBe(true);
    const numeric = validateCustomDomain('mon-site.123');
    expect(numeric.ok).toBe(false);
    expect(numeric.reason).toBe('not_fqdn');
  });

  it.each([
    ['schéma HTTPS', 'https://mon-site.fr', 'invalid_format'],
    ['port', 'mon-site.fr:443', 'invalid_format'],
    ['chemin', 'mon-site.fr/path', 'invalid_format'],
    ['espace interne', 'mon site.fr', 'invalid_format'],
    ['tiret en tête de label', '-mon.fr', 'invalid_format'],
    ['tiret en fin de label', 'mon-.fr', 'invalid_format'],
    ['double point', 'mon..fr', 'invalid_format'],
    ['underscore', 'mon_site.fr', 'invalid_format'],
    ['point final (non normalisé)', 'mon-site.fr.', 'invalid_format'],
    ['label > 63 caractères', `${'a'.repeat(64)}.fr`, 'invalid_format'],
  ])('%s ⇒ refus (%s)', (_label, input, reason) => {
    const verdict = validateCustomDomain(input);
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toBe(reason);
  });

  it('adresse IPv4 refusée (un domaine est un NOM, pas une adresse)', () => {
    const verdict = validateCustomDomain('192.168.0.1');
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toBe('not_fqdn');
  });

  it('un seul label ⇒ refus (FQDN exigé)', () => {
    const verdict = validateCustomDomain('localhost');
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toBe('not_fqdn');
  });

  it('longueur > 253 caractères ⇒ refus explicite', () => {
    const long = `${'a'.repeat(60)}.`.repeat(5) + 'fr';
    expect(long.length).toBeGreaterThan(CUSTOM_DOMAIN_MAX_LENGTH);
    const verdict = validateCustomDomain(long);
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toBe('too_long');
  });

  it('chaîne vide ⇒ refus "empty"', () => {
    expect(validateCustomDomain('')).toEqual({ ok: false, fqdn: '', reason: 'empty' });
  });
});

describe('custom-domain.util — RACINES DE LA PLATEFORME', () => {
  it('la racine elle-même et ses sous-domaines appartiennent à la plateforme', () => {
    expect(isWithinPlatformRoot('codediali.com', 'codediali.com')).toBe(true);
    expect(isWithinPlatformRoot('mon-app.codediali.com', 'codediali.com')).toBe(true);
    expect(isWithinPlatformRoot('MON-APP.CODEDIALI.COM.', 'codediali.com')).toBe(true);
  });

  it('un domaine extérieur (ou un simple suffixe) n’appartient PAS à la plateforme', () => {
    expect(isWithinPlatformRoot('mon-site.fr', 'codediali.com')).toBe(false);
    expect(isWithinPlatformRoot('notcodediali.com', 'codediali.com')).toBe(false);
    expect(isWithinPlatformRoot('mon-site.fr', '')).toBe(false);
    expect(isWithinPlatformRoot('', 'codediali.com')).toBe(false);
  });
});

describe('custom-domain.util — IPV4 PUBLIQUE (cible de l’enregistrement A)', () => {
  it('IPv4 publiques acceptées', () => {
    expect(isPublicIpv4('203.0.113.10')).toBe(true);
    expect(isPublicIpv4(' 8.8.8.8 ')).toBe(true);
    expect(isPublicIpv4('51.15.0.1')).toBe(true);
  });

  it('IP privées / réservées / loopback REFUSÉES (un A vers une IP privée ne publie rien)', () => {
    expect(isPublicIpv4('10.0.0.1')).toBe(false);
    expect(isPublicIpv4('172.16.5.4')).toBe(false);
    expect(isPublicIpv4('192.168.0.1')).toBe(false);
    expect(isPublicIpv4('127.0.0.1')).toBe(false);
    expect(isPublicIpv4('169.254.10.1')).toBe(false);
    expect(isPublicIpv4('100.64.0.1')).toBe(false);
    expect(isPublicIpv4('0.0.0.0')).toBe(false);
    expect(isPublicIpv4('224.0.0.1')).toBe(false);
  });

  it('syntaxe invalide / IPv6 / hostname REFUSÉS (jamais d’IP inventée)', () => {
    expect(isPublicIpv4('256.1.1.1')).toBe(false);
    expect(isPublicIpv4('203.0.113')).toBe(false);
    expect(isPublicIpv4('2001:db8::1')).toBe(false);
    expect(isPublicIpv4('srv.exemple.com')).toBe(false);
    expect(isPublicIpv4('')).toBe(false);
    expect(isPublicIpv4(null)).toBe(false);
    expect(isPublicIpv4(undefined)).toBe(false);
  });

  it('zéros initiaux refusés (notation ambiguë)', () => {
    expect(isPublicIpv4('203.0.113.010')).toBe(false);
  });

  it('TTL proposé = 300 s (contrat de l’instruction A)', () => {
    expect(CUSTOM_DOMAIN_A_TTL).toBe(300);
  });
});

describe('custom-domain.util — ÉLIGIBILITÉ PRODUIT (règle partagée checkout / catalogue)', () => {
  it('domainRequired ⇒ accepté', () => {
    expect(productAcceptsCustomDomain({ domainRequired: true })).toBe(true);
  });

  it('freeSubdomainRule ⇒ accepté (alternative « mon propre domaine »)', () => {
    expect(productAcceptsCustomDomain({ freeSubdomainRule: { minLength: 3 } })).toBe(true);
  });

  it('moduleParams.allowCustomDomain ⇒ accepté (opt-in module)', () => {
    expect(productAcceptsCustomDomain({ moduleParams: { allowCustomDomain: true } })).toBe(true);
  });

  it('aucun signal ⇒ refusé (jamais d’opt-in implicite)', () => {
    expect(productAcceptsCustomDomain({})).toBe(false);
    expect(productAcceptsCustomDomain({ moduleParams: { allowCustomDomain: false } })).toBe(false);
    expect(productAcceptsCustomDomain({ moduleParams: { allowCustomDomain: 'oui' } })).toBe(false);
  });
});
