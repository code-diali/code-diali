import type { Metadata } from 'next';
import Link from 'next/link';
import {
  DraftNotice,
  LegalLinks,
  MissingInfoList,
  ToComplete,
} from '@/components/legal-links';
import {
  LEGAL_DRAFT_DATE,
  TERMS_STATUS,
  TERMS_VERSION,
  missingInfoFor,
} from '@/lib/legal';

/**
 * Page publique des conditions générales de vente (V1 / M4).
 *
 * HONNÊTETÉ : le texte définitif n'est PAS encore fourni. Cette page est un
 * brouillon de travail explicitement marqué comme tel ; elle n'invente aucune
 * identité juridique, aucune clause et ne se présente jamais comme validée par
 * un juriste. Les modalités opérationnelles ci-dessous sont, elles, vérifiées
 * dans le code (virement, solde prépayé, devise, confirmation manuelle).
 *
 * À la publication du texte final :
 *   1. remplacer les marqueurs `[À COMPLÉTER : …]` ;
 *   2. passer `TERMS` au statut `published` avec une date ISO
 *      (`apps/api/src/store/terms-version.ts`) ;
 *   3. répercuter version + statut dans `apps/web/src/lib/legal.ts`
 *      (un test de contrat casse la suite en cas de divergence).
 */
export const metadata: Metadata = {
  title: 'Conditions générales de vente',
  robots:
    TERMS_STATUS === 'published'
      ? { index: true, follow: true }
      : { index: false, follow: true },
};

const H2 = { fontSize: 17, marginTop: 26 } as const;
const UL = { lineHeight: 1.75, marginTop: 8 } as const;

export default function CgvPage() {
  const missing = missingInfoFor('/cgv');

  return (
    <div className="wrap-md" style={{ paddingTop: 24, paddingBottom: 48 }}>
      <header>
        <h1 className="store-detail-title">Conditions générales de vente</h1>
        <p className="muted">
          Version <code>{TERMS_VERSION}</code> — révision du{' '}
          {new Date(LEGAL_DRAFT_DATE).toLocaleDateString('fr-FR')}.
        </p>
      </header>

      <DraftNotice status={TERMS_STATUS} version={TERMS_VERSION} />

      <section style={{ marginTop: 24 }}>
        <h2 style={H2}>1. Objet et champ d’application</h2>
        <p style={{ lineHeight: 1.75 }}>
          Les présentes conditions régissent les commandes de services
          d’hébergement et de déploiement passées sur ce site, ainsi que leur
          exécution. Elles s’appliquent à toute commande, y compris gratuite,
          et prévalent sur toute condition contraire du client.
        </p>
        <p style={{ lineHeight: 1.75 }}>
          Le prestataire est <ToComplete>raison sociale, forme juridique, siège social</ToComplete>{' '}
          (voir la page <Link href="/mentions-legales">Mentions légales</Link>).
        </p>
      </section>

      <section>
        <h2 style={H2}>2. Commande</h2>
        <ul style={UL}>
          <li>
            Le client sélectionne une offre, choisit un sous-domaine et valide
            son panier. Le prix est <b>recalculé côté serveur</b> au moment de la
            commande ; le client ne peut pas imposer un montant.
          </li>
          <li>
            L’acceptation des présentes conditions est <b>obligatoire</b> et
            enregistrée sur la commande (horodatage et version du texte accepté).
            Une commande sans acceptation est refusée.
          </li>
          <li>
            La commande est créée à l’état « en attente de règlement ». Aucun
            droit d’usage n’est ouvert avant confirmation du paiement par le
            serveur.
          </li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>3. Prix, devise et taxes</h2>
        <ul style={UL}>
          <li>
            Les prix sont affichés hors taxes et taxes éventuelles, puis
            totalisés avant validation. Le détail figure au récapitulatif de
            commande.
          </li>
          <li>
            Devise de facturation : <b>USD</b> (dollar américain), sauf
            paramétrage différent de la plateforme.
          </li>
          <li>
            Les frais d’installation, remises et options éventuels sont indiqués
            avant la confirmation.
          </li>
          <li>
            <ToComplete>règles de TVA applicables et mentions fiscales</ToComplete>
          </li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>4. Moyens de paiement</h2>
        <ul style={UL}>
          <li>
            <b>Virement bancaire</b> : la référence à indiquer est le numéro de
            facture. Le règlement est <b>confirmé manuellement</b> par l’équipe
            après vérification de la réception des fonds.
          </li>
          <li>
            <b>Solde prépayé</b> : le compte peut être alimenté par virement ; le
            solde est ensuite débité pour régler une commande ou une facture.
          </li>
          <li>
            <b>Carte bancaire</b> : proposée uniquement lorsque le prestataire de
            paiement est activé et opérationnel. Aucun numéro de carte n’est
            stocké par la plateforme.
          </li>
          <li>
            <ToComplete>délais de confirmation, frais bancaires éventuels, politique de remboursement</ToComplete>
          </li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>5. Exécution et provisionnement</h2>
        <ul style={UL}>
          <li>
            Le service est provisionné <b>après confirmation du règlement</b>.
            Le délai dépend de la complexité du déploiement et de la
            disponibilité des services tiers.
          </li>
          <li>
            Le client est responsable du contenu déployé, de la légalité de son
            site et de la sécurité de ses accès.
          </li>
          <li>
            <ToComplete>délais indicatifs, engagements de disponibilité (SLA), modalités de sauvegarde</ToComplete>
          </li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>6. Renouvellement, suspension et résiliation</h2>
        <ul style={UL}>
          <li>
            Les abonnements se renouvellent par émission d’une nouvelle facture à
            chaque échéance. Le renouvellement est traité manuellement par
            l’équipe : la facture se règle depuis le solde ou par virement, et la
            nouvelle période est activée à la confirmation du règlement.
          </li>
          <li>
            À défaut de règlement, le service peut être suspendu puis résilié
            selon les modalités et préavis définis ci-dessous.
          </li>
          <li>
            <ToComplete>préavis, modalités de résiliation, sort des données et réversibilité</ToComplete>
          </li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>7. Droit de rétractation</h2>
        <p style={{ lineHeight: 1.75 }}>
          <ToComplete>
            applicabilité du droit de rétractation, délai, formulaire type et
            exceptions (services pleinement exécutés avec accord préalable)
          </ToComplete>
        </p>
      </section>

      <section>
        <h2 style={H2}>8. Garanties et responsabilité</h2>
        <p style={{ lineHeight: 1.75 }}>
          <ToComplete>
            garanties applicables, limites de responsabilité, exclusion des
            dommages indirects, plafonds
          </ToComplete>
        </p>
      </section>

      <section>
        <h2 style={H2}>9. Données personnelles</h2>
        <p style={{ lineHeight: 1.75 }}>
          Le traitement des données est décrit dans la{' '}
          <Link href="/confidentialite">politique de confidentialité</Link>. Les
          cookies et le stockage local sont décrits dans la{' '}
          <Link href="/cookies">politique de cookies</Link>.
        </p>
      </section>

      <section>
        <h2 style={H2}>10. Réclamations et médiation</h2>
        <ul style={UL}>
          <li>
            Toute réclamation peut être adressée au support depuis l’espace
            client.{' '}
            <ToComplete>adresse e-mail et délai de traitement des réclamations</ToComplete>
          </li>
          <li>
            <ToComplete>médiateur de la consommation compétent et coordonnées</ToComplete>
          </li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>11. Droit applicable et juridiction</h2>
        <p style={{ lineHeight: 1.75 }}>
          <ToComplete>droit applicable et tribunal compétent</ToComplete>
        </p>
      </section>

      <section>
        <h2 style={H2}>12. Entrée en vigueur et version</h2>
        <p style={{ lineHeight: 1.75 }}>
          Chaque commande conserve la version des conditions acceptée
          (<code>termsVersion</code>). La version en vigueur est{' '}
          <code>{TERMS_VERSION}</code>.{' '}
          <ToComplete>date d’entrée en vigueur de la version publiée</ToComplete>
        </p>
      </section>

      <MissingInfoList items={missing} />

      <footer style={{ marginTop: 36, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
        <LegalLinks />
      </footer>
    </div>
  );
}
