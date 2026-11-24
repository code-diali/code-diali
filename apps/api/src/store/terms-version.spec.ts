import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertTermsConsistent,
  isTermsPublished,
  TERMS,
  TERMS_VERSION,
  type TermsDescriptor,
} from './terms-version';

/**
 * Garde-fous de conformité (V1 / phase 1) sur la version des CGV.
 *
 * Deux familles de tests :
 *  1. invariants du descripteur — un brouillon ne peut jamais être présenté
 *     comme définitif ;
 *  2. contrat API ↔ Web — la version affichée par la page /cgv et le checkout
 *     doit être exactement celle consignée sur les commandes.
 */
describe('CGV — descripteur de version (conformité)', () => {
  const draft = (over: Partial<TermsDescriptor> = {}): TermsDescriptor => ({
    version: 'cgv-2026-10-draft',
    status: 'draft',
    publishedAt: null,
    label: 'Brouillon — en cours de validation',
    ...over,
  });

  describe('état courant', () => {
    it('est cohérent (aucune exception au chargement)', () => {
      expect(() => assertTermsConsistent()).not.toThrow();
    });

    it('expose une version non vide au format cgv-AAAA-MM[-suffixe]', () => {
      expect(TERMS_VERSION).toMatch(/^cgv-\d{4}-\d{2}(-[a-z0-9-]+)?$/);
    });

    it('marque explicitement le brouillon et ne le présente pas comme définitif', () => {
      if (TERMS.status === 'draft') {
        expect(TERMS.publishedAt).toBeNull();
        expect(/draft|brouillon/i.test(TERMS.version)).toBe(true);
        expect(/définitif|definitif/i.test(TERMS.label)).toBe(false);
        expect(isTermsPublished()).toBe(false);
      }
    });

    it('TERMS_VERSION est bien la version du descripteur (source unique)', () => {
      expect(TERMS_VERSION).toBe(TERMS.version);
    });
  });

  describe('invariants', () => {
    it('refuse une version « draft » déclarée publiée', () => {
      expect(() =>
        assertTermsConsistent(
          draft({ status: 'published', publishedAt: '2026-11-01' }),
        ),
      ).toThrow(/marqueur brouillon/i);
    });

    it('refuse une publication sans date', () => {
      expect(() =>
        assertTermsConsistent(
          draft({ version: 'cgv-2026-11', status: 'published', publishedAt: null }),
        ),
      ).toThrow(/sans date de publication/i);
    });

    it('refuse une date de publication qui n\u2019est pas ISO 8601', () => {
      expect(() =>
        assertTermsConsistent(
          draft({ version: 'cgv-2026-11', status: 'published', publishedAt: '01/11/2026' }),
        ),
      ).toThrow(/ISO 8601/i);
    });

    it('refuse un brouillon portant une date de publication', () => {
      expect(() =>
        assertTermsConsistent(
          draft({ version: 'cgv-2026-11-draft', publishedAt: '2026-11-01' }),
        ),
      ).toThrow(/date de publication/i);
    });

    it('accepte une version publiée cohérente', () => {
      expect(() =>
        assertTermsConsistent(
          draft({ version: 'cgv-2026-11', status: 'published', publishedAt: '2026-11-01' }),
        ),
      ).not.toThrow();
    });
  });

  describe('contrat API ↔ Web (page /cgv et checkout)', () => {
    /**
     * Le Web ne peut pas importer ce module (deux builds distincts) : la
     * version est dupliquée dans `apps/web/src/lib/legal.ts`. Ce test casse la
     * suite si les deux divergent — sinon une commande pourrait être liée à
     * une version que l'utilisateur n'a jamais lue.
     */
    const webLegalPath = join(__dirname, '../../../web/src/lib/legal.ts');

    const readWebLegal = (): string => readFileSync(webLegalPath, 'utf8');

    it('la version des CGV du Web est identique à TERMS_VERSION', () => {
      const source = readWebLegal();
      const match = source.match(/export const TERMS_VERSION\s*=\s*'([^']+)'/);
      expect(match).not.toBeNull();
      expect(match![1]).toBe(TERMS_VERSION);
    });

    it('le statut des CGV du Web est identique au statut serveur', () => {
      const source = readWebLegal();
      const match = source.match(/export const TERMS_STATUS[^=]*=\s*'([^']+)'/);
      expect(match).not.toBeNull();
      expect(match![1]).toBe(TERMS.status);
    });

    it('le Web ne présente pas un brouillon comme définitif', () => {
      const source = readWebLegal();
      // Le registre doit porter un libellé « Brouillon » explicite tant que le
      // serveur est en brouillon.
      if (TERMS.status === 'draft') {
        const label = source.match(/export const DRAFT_LABEL\s*=\s*'([^']+)'/);
        expect(label).not.toBeNull();
        expect(label![1]).toMatch(/brouillon/i);
        expect(label![1]).toMatch(/non valid[ée]/i);
      }
      expect(source).not.toMatch(/version\s*d[ée]finitive\s*:/i);
    });
  });
});
