import type { Metadata } from 'next';
import Link from 'next/link';
import { DraftNotice, LegalLinks, MissingInfoList, ToComplete } from '@/components/legal-links';
import { LEGAL_DRAFT_DATE, TERMS_STATUS, missingInfoFor } from '@/lib/legal';

/**
 * Mentions légales — BROUILLON.
 *
 * Aucune identité d'entreprise n'est inventée : chaque mention obligatoire
 * apparaît sous forme de marqueur `[À COMPLÉTER : …]` tant que l'éditeur n'a
 * pas fourni l'information.
 */
export const metadata: Metadata = {
  title: 'Mentions légales',
  robots: { index: false, follow: true },
};

const H2 = { fontSize: 17, marginTop: 26 } as const;
const UL = { lineHeight: 1.75, marginTop: 8 } as const;

export default function MentionsLegalesPage() {
  const missing = missingInfoFor('/mentions-legales');

  return (
    <div className="wrap-md" style={{ paddingTop: 24, paddingBottom: 48 }}>
      <header>
        <h1 className="store-detail-title">Mentions légales</h1>
        <p className="muted">
          Version <code>mentions-legales-2026-10-draft</code> — révision du{' '}
          {new Date(LEGAL_DRAFT_DATE).toLocaleDateString('fr-FR')}.
        </p>
      </header>

      <DraftNotice status={TERMS_STATUS} version="mentions-legales-2026-10-draft" />

      <section style={{ marginTop: 24 }}>
        <h2 style={H2}>1. Éditeur du site</h2>
        <ul style={UL}>
          <li>
            <b>Raison sociale / dénomination</b> : <ToComplete>raison sociale</ToComplete>
          </li>
          <li>
            <b>Forme juridique</b> : <ToComplete>SARL, SAS, SA, auto-entrepreneur…</ToComplete>
          </li>
          <li>
            <b>Capital social</b> : <ToComplete>montant, si applicable</ToComplete>
          </li>
          <li>
            <b>Siège social</b> : <ToComplete>adresse complète</ToComplete>
          </li>
          <li>
            <b>Immatriculation</b> : <ToComplete>RCS / registre équivalent et numéro</ToComplete>
          </li>
          <li>
            <b>TVA / identifiant fiscal</b> : <ToComplete>numéro</ToComplete>
          </li>
          <li>
            <b>Contact</b> : <ToComplete>adresse e-mail et téléphone</ToComplete>
          </li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>2. Directeur de la publication</h2>
        <p style={{ lineHeight: 1.75 }}>
          <ToComplete>nom du directeur de la publication</ToComplete>
        </p>
      </section>

      <section>
        <h2 style={H2}>3. Hébergeur</h2>
        <ul style={UL}>
          <li>
            <b>Nom</b> : <ToComplete>hébergeur du site</ToComplete>
          </li>
          <li>
            <b>Adresse</b> : <ToComplete>adresse de l’hébergeur</ToComplete>
          </li>
          <li>
            <b>Téléphone</b> : <ToComplete>téléphone de l’hébergeur</ToComplete>
          </li>
        </ul>
        <p className="muted" style={{ fontSize: 13 }}>
          L’hébergeur des services déployés par un client peut différer de
          l’hébergeur du site vitrine ; il est alors indiqué au client dans son
          espace.
        </p>
      </section>

      <section>
        <h2 style={H2}>4. Propriété intellectuelle</h2>
        <p style={{ lineHeight: 1.75 }}>
          L’ensemble des éléments du site (textes, interfaces, marques, logos,
          code) est protégé. Toute reproduction non autorisée est interdite. Les
          contenus déployés par les clients restent leur propriété ; ils en
          garantissent la légalité.
        </p>
      </section>

      <section>
        <h2 style={H2}>5. Responsabilité</h2>
        <p style={{ lineHeight: 1.75 }}>
          L’éditeur s’efforce d’assurer l’exactitude des informations publiées
          et la disponibilité du service, sans garantie d’absence d’erreur ou
          d’interruption. Les conditions applicables aux services payants sont
          définies dans les{' '}
          <Link href="/cgv">conditions générales de vente</Link>.
        </p>
      </section>

      <section>
        <h2 style={H2}>6. Données personnelles et cookies</h2>
        <p style={{ lineHeight: 1.75 }}>
          Voir la <Link href="/confidentialite">politique de confidentialité</Link>{' '}
          et la <Link href="/cookies">politique de cookies</Link>.
        </p>
      </section>

      <section>
        <h2 style={H2}>7. Droit applicable</h2>
        <p style={{ lineHeight: 1.75 }}>
          <ToComplete>droit applicable et juridiction compétente</ToComplete>
        </p>
      </section>

      <MissingInfoList items={missing} />

      <footer style={{ marginTop: 36, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
        <LegalLinks />
      </footer>
    </div>
  );
}
