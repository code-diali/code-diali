import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveDefaultRepoUrl } from './default-repo-url';

// Phase corrective post-centralisation — le produit ne doit IMPOSER AUCUN dépôt
// de guide : l'URL vient de l'environnement (DEFAULT_REPO_URL) et peut être
// absente. Ces tests verrouillent ce contrat + l'absence de toute valeur
// personnelle dans les sources de seed.

describe('resolveDefaultRepoUrl — dépôt de démarrage', () => {
  /**
   * A9/A10 — garde ANTI-PII générique : la liste blanche ne contient que des
   * comptes de DÉMONSTRATION (aucun compte personnel), et le motif de
   * détection des identifiants est lui-même générique (aucun nom de personne
   * écrit en dur dans le dépôt).
   */
  const ALLOWED_OWNERS = ['octocat', 'heroku', 'example-org'];
  /** Domaines réservés / de documentation acceptés dans les sources. */
  const ALLOWED_EMAIL = /@(example|exemple)\.(com|test|invalid)$|[A-Za-z0-9.-]+\.invalid$/;

  it('URL personnalisée acceptée (espaces de bord retirés, valeur conservée)', () => {
    expect(
      resolveDefaultRepoUrl({ DEFAULT_REPO_URL: '  https://github.com/exemple-org/mon-guide.git  ' }),
    ).toBe('https://github.com/exemple-org/mon-guide.git');
  });

  it('URL absente ⇒ chaîne vide (« non configuré », aucun dépôt inventé)', () => {
    expect(resolveDefaultRepoUrl({})).toBe('');
    expect(resolveDefaultRepoUrl({ DEFAULT_REPO_URL: undefined })).toBe('');
    expect(resolveDefaultRepoUrl({ DEFAULT_REPO_URL: null })).toBe('');
  });

  it('URL vide ou composée d’espaces seuls ⇒ chaîne vide', () => {
    expect(resolveDefaultRepoUrl({ DEFAULT_REPO_URL: '' })).toBe('');
    expect(resolveDefaultRepoUrl({ DEFAULT_REPO_URL: '   ' })).toBe('');
  });

  it('AUCUNE valeur par défaut implicite : sans configuration, rien n’est imposé', () => {
    const out = resolveDefaultRepoUrl({});
    expect(out).toBe('');
    expect(out).not.toContain('github.com');
    expect(out).not.toContain('http');
  });

  it('les seeds ne figent AUCUNE URL GitHub hors comptes de DÉMONSTRATION autorisés', () => {
    // Garde GÉNÉRIQUE (sans aucun nom de compte personnel) : toute URL GitHub
    // citée dans un seed doit appartenir à un compte de démonstration ou à une
    // organisation explicitement listée — la liste blanche ci-dessus. Un dépôt
    // personnel ou une URL propre à une personne ne peut donc pas s'introduire.
    // A9 — les URL canoniques vivent désormais dans le module de contrat PARTAGÉ
    // (`seed-product-contract.ts`) : le garde doit le scanner LUI AUSSI, sinon
    // une URL personnelle pourrait s'y introduire en échappant au contrôle.
    const sources = [
      'prisma/seed-store.ts',
      'prisma/seed-catalog.ts',
      'src/config/seed-product-contract.ts',
    ].map((rel) => readFileSync(join(__dirname, '..', '..', rel), 'utf8'));
    for (const source of sources) {
      const urls = source.match(/https?:\/\/github\.com\/[^/\s'"<>)]+\/[^/\s'"<>)]+/gi) ?? [];
      for (const url of urls) {
        const owner = new URL(url).pathname.split('/')[1] ?? '';
        expect(ALLOWED_OWNERS).toContain(owner);
      }
    }
    // Les DEUX seeds doivent continuer à lire le dépôt de guide dans l'env.
    for (const rel of ['prisma/seed-store.ts', 'prisma/seed-catalog.ts']) {
      expect(readFileSync(join(__dirname, '..', '..', rel), 'utf8')).toContain('DEFAULT_REPO_URL');
    }
  });

  it('aucune identité personnelle dans les sources de seed ni de configuration', () => {
    // A9/A10 — garde ANTI-PII, entièrement GÉNÉRIQUE (aucun nom de personne en
    // dur) : comptes GitHub limités à la liste blanche de démonstration, e-mails
    // limités aux domaines réservés, aucun chemin Windows personnel.
    const sources = [
      'prisma/seed-store.ts',
      'prisma/seed-catalog.ts',
      'prisma/seed-product-resolver.ts',
      'src/config/seed-product-contract.ts',
      'src/config/default-repo-url.ts',
    ].map((rel) => readFileSync(join(__dirname, '..', '..', rel), 'utf8'));
    for (const source of sources) {
      const owners = source.match(/github\.com\/[^/\s'"<>)]+/gi) ?? [];
      for (const raw of owners) {
        expect(ALLOWED_OWNERS).toContain(raw.slice('github.com/'.length));
      }
      const emails = source.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
      for (const email of emails) {
        expect(email).toMatch(ALLOWED_EMAIL);
      }
      // Chemin Windows personnel (`C:\Users\<prénom>`) : le placeholder
      // documenté `C:\Users\<...>` est accepté, pas un nom réel.
      expect(source).not.toMatch(/C:\\Users\\(?!<)[^\\\s"']+/);
    }
  });
});
