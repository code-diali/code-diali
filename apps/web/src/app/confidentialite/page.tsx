import type { Metadata } from 'next';
import Link from 'next/link';
import { DraftNotice, LegalLinks, MissingInfoList, ToComplete } from '@/components/legal-links';
import {
  LEGAL_DRAFT_DATE,
  TERMS_STATUS,
  missingInfoFor,
} from '@/lib/legal';

/**
 * Politique de confidentialité — BROUILLON.
 *
 * Décrit uniquement ce que le code fait réellement (données de compte,
 * commandes, factures, tickets, journaux, cookies techniques). Aucune
 * identité, aucun sous-traitant et aucune durée ne sont inventés : ils
 * apparaissent sous forme de marqueurs `[À COMPLÉTER : …]`.
 */
export const metadata: Metadata = {
  title: 'Politique de confidentialité',
  robots: { index: false, follow: true },
};

const H2 = { fontSize: 17, marginTop: 26 } as const;
const UL = { lineHeight: 1.75, marginTop: 8 } as const;

export default function ConfidentialitePage() {
  const missing = missingInfoFor('/confidentialite');

  return (
    <div className="wrap-md" style={{ paddingTop: 24, paddingBottom: 48 }}>
      <header>
        <h1 className="store-detail-title">Politique de confidentialité</h1>
        <p className="muted">
          Version <code>confidentialite-2026-10-draft</code> — révision du{' '}
          {new Date(LEGAL_DRAFT_DATE).toLocaleDateString('fr-FR')}.
        </p>
      </header>

      <DraftNotice status={TERMS_STATUS} version="confidentialite-2026-10-draft" />

      <section style={{ marginTop: 24 }}>
        <h2 style={H2}>1. Responsable du traitement</h2>
        <p style={{ lineHeight: 1.75 }}>
          Le responsable du traitement est l’éditeur du site :{' '}
          <ToComplete>raison sociale, siège social, contact</ToComplete>.
        </p>
      </section>

      <section>
        <h2 style={H2}>2. Données que nous traitons</h2>
        <ul style={UL}>
          <li>
            <b>Compte</b> : adresse e-mail, nom (facultatif), mot de passe
            stocké sous forme de hachage, préférences de sécurité (double
            authentification), historique de connexion.
          </li>
          <li>
            <b>Commandes et facturation</b> : coordonnées de facturation,
            produits et options commandés, montants, statuts, factures PDF,
            références de règlement.
          </li>
          <li>
            <b>Support</b> : contenu des tickets et messages échangés avec
            l’équipe.
          </li>
          <li>
            <b>Technique</b> : journaux d’audit (actions administratives),
            adresse IP et agent utilisateur lors des opérations sensibles
            (authentification, commande, paiement).
          </li>
          <li>
            <b>Paiement</b> : aucune donnée de carte bancaire n’est stockée par
            la plateforme ; le prestataire de paiement traite ces données.
          </li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>3. Finalités et bases légales</h2>
        <ul style={UL}>
          <li>
            <b>Exécution du contrat</b> : création du compte, traitement des
            commandes, provisionnement, facturation, support.
          </li>
          <li>
            <b>Obligation légale</b> : conservation des factures et documents
            comptables, obligations fiscales.
          </li>
          <li>
            <b>Intérêt légitime</b> : sécurité du service, prévention des abus,
            journalisation des actions administratives.
          </li>
          <li>
            <b>Consentement</b> : uniquement lorsqu’un traitement facultatif est
            mis en place (par exemple une mesure d’audience non essentielle).
            Aucun suivi non nécessaire n’est activé à ce jour.
          </li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>4. Durées de conservation</h2>
        <p style={{ lineHeight: 1.75 }}>
          Les données sont conservées pendant la durée nécessaire aux finalités
          ci-dessus, puis archivées ou supprimées.{' '}
          <ToComplete>
            durées précises par catégorie (compte, factures, journaux, tickets)
          </ToComplete>
        </p>
      </section>

      <section>
        <h2 style={H2}>5. Destinataires et sous-traitants</h2>
        <p style={{ lineHeight: 1.75 }}>
          <ToComplete>
            liste des sous-traitants (hébergement, messagerie, paiement,
            sauvegarde) et garanties contractuelles
          </ToComplete>
        </p>
      </section>

      <section>
        <h2 style={H2}>6. Transferts hors Union européenne</h2>
        <p style={{ lineHeight: 1.75 }}>
          <ToComplete>
            existence et localisation des transferts, garanties appropriées
          </ToComplete>
        </p>
      </section>

      <section>
        <h2 style={H2}>7. Cookies et stockage local</h2>
        <p style={{ lineHeight: 1.75 }}>
          Les cookies strictement nécessaires au fonctionnement (session,
          panier, sécurité) sont décrits dans la{' '}
          <Link href="/cookies">politique de cookies</Link>. Aucun outil de
          mesure d’audience ou de publicité n’est installé à ce jour.
        </p>
      </section>

      <section>
        <h2 style={H2}>8. Sécurité</h2>
        <ul style={UL}>
          <li>Accès aux données limité par rôle et vérification d’appartenance.</li>
          <li>Cookies de session <code>httpOnly</code> et <code>SameSite</code>.</li>
          <li>Secrets techniques chiffrés (AES-256-GCM) et jamais réaffichés.</li>
          <li>Journalisation des actions sensibles.</li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>9. Vos droits</h2>
        <p style={{ lineHeight: 1.75 }}>
          Vous disposez d’un droit d’accès, de rectification, d’effacement, de
          limitation, d’opposition et de portabilité, ainsi que du droit de
          retirer votre consentement lorsqu’il est la base du traitement.
        </p>
        <p style={{ lineHeight: 1.75 }}>
          Pour exercer ces droits : <ToComplete>adresse e-mail de contact et procédure</ToComplete>.
        </p>
        <p style={{ lineHeight: 1.75 }}>
          Vous pouvez également introduire une réclamation auprès de l’autorité
          de contrôle compétente : <ToComplete>CNIL ou autorité locale</ToComplete>.
        </p>
      </section>

      <section>
        <h2 style={H2}>10. Délégué à la protection des données</h2>
        <p style={{ lineHeight: 1.75 }}>
          <ToComplete>coordonnées du DPO, si un DPO est désigné</ToComplete>
        </p>
      </section>

      <section>
        <h2 style={H2}>11. Modifications</h2>
        <p style={{ lineHeight: 1.75 }}>
          Cette politique peut évoluer. La version en vigueur et sa date de
          révision sont indiquées en tête de page.
        </p>
      </section>

      <MissingInfoList items={missing} />

      <footer style={{ marginTop: 36, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
        <LegalLinks />
      </footer>
    </div>
  );
}
