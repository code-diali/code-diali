import type { Metadata } from 'next';
import Link from 'next/link';
import { DraftNotice, LegalLinks, MissingInfoList, ToComplete } from '@/components/legal-links';
import { LEGAL_DRAFT_DATE, TERMS_STATUS, missingInfoFor } from '@/lib/legal';

/**
 * Politique de cookies et de stockage local — BROUILLON.
 *
 * État réel vérifié dans le code : la plateforme n'utilise QUE des cookies
 * strictement nécessaires (session, intention de commande, état OAuth,
 * challenge MFA) et du stockage local de confort (thème, panier, coordonnées
 * saisies). Aucun outil de mesure d'audience, de publicité ou de profilage
 * n'est installé.
 *
 * CONSÉQUENCE ASSUMÉE : aucun bandeau de consentement n'est affiché, car il
 * n'y a rien à consentir. Un bandeau seul ne constituerait de toute façon pas
 * une gestion complète du consentement : si un traceur non essentiel est
 * ajouté plus tard, un mécanisme de consentement préalable (granulaire,
 * horodaté, révocable) devra être implémenté AVANT son activation.
 */
export const metadata: Metadata = {
  title: 'Politique de cookies et de stockage local',
  robots: { index: false, follow: true },
};

const H2 = { fontSize: 17, marginTop: 26 } as const;
const UL = { lineHeight: 1.75, marginTop: 8 } as const;

const TH = {
  textAlign: 'left' as const,
  padding: '8px 10px',
  borderBottom: '1px solid var(--border)',
  fontSize: 13,
};
const TD = {
  padding: '8px 10px',
  borderBottom: '1px solid var(--border)',
  fontSize: 13,
  verticalAlign: 'top' as const,
};

export default function CookiesPage() {
  const missing = missingInfoFor('/cookies');

  return (
    <div className="wrap-md" style={{ paddingTop: 24, paddingBottom: 48 }}>
      <header>
        <h1 className="store-detail-title">Politique de cookies et de stockage local</h1>
        <p className="muted">
          Version <code>cookies-2026-10-draft</code> — révision du{' '}
          {new Date(LEGAL_DRAFT_DATE).toLocaleDateString('fr-FR')}.
        </p>
      </header>

      <DraftNotice status={TERMS_STATUS} version="cookies-2026-10-draft" />

      <section style={{ marginTop: 24 }}>
        <h2 style={H2}>1. Principe</h2>
        <p style={{ lineHeight: 1.75 }}>
          Un cookie est un petit fichier déposé par le navigateur. Le stockage
          local (<code>localStorage</code>, <code>sessionStorage</code>) remplit
          une fonction voisine sans être transmis automatiquement au serveur.
        </p>
        <p style={{ lineHeight: 1.75 }}>
          <b>Aucun cookie publicitaire, de profilage ou de mesure d’audience
          n’est utilisé.</b> Seuls des mécanismes <b>strictement nécessaires</b>{' '}
          au fonctionnement du service sont déposés. C’est pourquoi aucun
          bandeau de consentement n’est affiché : il n’existe à ce jour aucun
          traitement facultatif à consentir.
        </p>
        <div className="alert warn" role="note" style={{ marginTop: 14 }}>
          <b>Engagement.</b> Si un outil non essentiel (mesure d’audience,
          publicité, support tiers) est ajouté, il ne sera activé qu’après mise
          en place d’un consentement préalable réellement granulaire,
          horodaté, révocable et journalisé. Un simple bandeau ne suffit pas et
          ne sera pas considéré comme une conformité.
        </div>
      </section>

      <section>
        <h2 style={H2}>2. Cookies strictement nécessaires</h2>
        <div style={{ overflowX: 'auto', marginTop: 10 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={TH}>Nom</th>
                <th style={TH}>Finalité</th>
                <th style={TH}>Durée</th>
                <th style={TH}>Attributs</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={TD}><code>ihp_refresh</code></td>
                <td style={TD}>
                  Maintien de la session : permet de renouveler le jeton d’accès
                  sans redemander le mot de passe.
                </td>
                <td style={TD}>30 jours (configurable)</td>
                <td style={TD}>
                  <code>httpOnly</code>, <code>SameSite=Lax</code>,{' '}
                  <code>Secure</code> en production
                </td>
              </tr>
              <tr>
                <td style={TD}><code>ihp_checkout</code></td>
                <td style={TD}>
                  Intention de commande : autorise la création de compte au
                  moment de la commande, et seulement dans ce cadre.
                </td>
                <td style={TD}>10 minutes</td>
                <td style={TD}>
                  <code>httpOnly</code>, <code>SameSite=Lax</code>
                </td>
              </tr>
              <tr>
                <td style={TD}><code>ihp_oauth_state</code></td>
                <td style={TD}>
                  Protection contre les attaques CSRF pendant une connexion
                  OAuth (Google/GitHub), lorsqu’elle est activée.
                </td>
                <td style={TD}>Durée du parcours (courte)</td>
                <td style={TD}>
                  <code>httpOnly</code>, <code>SameSite=Lax</code>
                </td>
              </tr>
              <tr>
                <td style={TD}><code>ihp_mfa</code></td>
                <td style={TD}>
                  Challenge de double authentification après saisie du mot de
                  passe.
                </td>
                <td style={TD}>Durée du challenge (courte)</td>
                <td style={TD}>
                  <code>httpOnly</code>, <code>SameSite=Lax</code>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 style={H2}>3. Stockage local (non transmis automatiquement)</h2>
        <div style={{ overflowX: 'auto', marginTop: 10 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={TH}>Clé</th>
                <th style={TH}>Type</th>
                <th style={TH}>Finalité</th>
                <th style={TH}>Durée</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={TD}><code>codiali.cart.v1</code></td>
                <td style={TD}>localStorage</td>
                <td style={TD}>Conserver le panier entre deux visites.</td>
                <td style={TD}>Jusqu’à effacement</td>
              </tr>
              <tr>
                <td style={TD}><code>codiali.contact.v1</code></td>
                <td style={TD}>localStorage</td>
                <td style={TD}>Préremplir les coordonnées saisies au checkout.</td>
                <td style={TD}>Jusqu’à effacement</td>
              </tr>
              <tr>
                <td style={TD}><code>ihp-theme</code></td>
                <td style={TD}>localStorage</td>
                <td style={TD}>Mémoriser le thème clair/sombre choisi.</td>
                <td style={TD}>Jusqu’à effacement</td>
              </tr>
              <tr>
                <td style={TD}><code>codiali.order.v1</code></td>
                <td style={TD}>sessionStorage</td>
                <td style={TD}>Afficher le récapitulatif de commande dans l’onglet.</td>
                <td style={TD}>Fin de l’onglet</td>
              </tr>
              <tr>
                <td style={TD}><code>ihp_imp_token</code></td>
                <td style={TD}>sessionStorage</td>
                <td style={TD}>
                  Session d’assistance en lecture seule ouverte par un
                  administrateur (jamais persistée entre onglets).
                </td>
                <td style={TD}>Fin de l’onglet</td>
              </tr>
              <tr>
                <td style={TD}><code>icode-topup-attempt</code></td>
                <td style={TD}>sessionStorage</td>
                <td style={TD}>
                  Reprise technique d’une tentative de recharge interrompue.
                </td>
                <td style={TD}>Fin de l’onglet</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 style={H2}>4. Gérer ou supprimer ces mécanismes</h2>
        <ul style={UL}>
          <li>
            Vous pouvez supprimer les cookies et le stockage local depuis les
            réglages de votre navigateur (confidentialité / données de site).
          </li>
          <li>
            La suppression des cookies strictement nécessaires vous déconnecte
            et vide votre panier, sans empêcher la consultation du catalogue.
          </li>
          <li>
            Le blocage total des cookies peut empêcher la connexion et la
            commande.
          </li>
        </ul>
      </section>

      <section>
        <h2 style={H2}>5. Contact</h2>
        <p style={{ lineHeight: 1.75 }}>
          Pour toute question relative aux cookies :{' '}
          <ToComplete>adresse e-mail de contact</ToComplete>. Voir aussi la{' '}
          <Link href="/confidentialite">politique de confidentialité</Link>.
        </p>
      </section>

      <MissingInfoList items={missing} />

      <footer style={{ marginTop: 36, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
        <LegalLinks />
      </footer>
    </div>
  );
}
