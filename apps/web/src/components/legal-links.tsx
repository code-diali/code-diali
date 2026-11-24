import Link from 'next/link';
import type { ReactNode } from 'react';
import { DRAFT_LABEL, LEGAL_DOCS, type LegalStatus } from '@/lib/legal';

/**
 * Liens de pied de page vers les documents légaux publics.
 *
 * Rendu sur toutes les pages publiques via `<StoreShell>` afin que les textes
 * soient accessibles AVANT la commande (exigence d'information
 * précontractuelle) et depuis l'inscription.
 */
export function LegalLinks({ align = 'flex-start' }: { align?: 'flex-start' | 'center' }) {
  return (
    <nav
      aria-label="Informations légales"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '6px 16px',
        alignItems: 'center',
        justifyContent: align,
        fontSize: 13,
      }}
    >
      {LEGAL_DOCS.map((doc) => (
        <Link
          key={doc.href}
          href={doc.href}
          style={{ opacity: 0.85, textDecoration: 'underline', textUnderlineOffset: 3 }}
        >
          {doc.shortTitle}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Bandeau d'avertissement d'un document non définitif.
 *
 * Ne s'affiche JAMAIS « définitif » : si `status === 'published'`, le bandeau
 * devient une simple information de version. C'est le seul endroit qui décide
 * de la formulation — aucune page ne doit écrire « texte définitif » en dur.
 */
export function DraftNotice({
  status,
  version,
  publishedAt,
}: {
  status: LegalStatus;
  version: string;
  publishedAt?: string | null;
}) {
  if (status === 'published') {
    return (
      <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>
        Version publiée <code>{version}</code>
        {publishedAt ? ` — en vigueur depuis le ${formatFr(publishedAt)}` : null}.
      </p>
    );
  }

  return (
    <div className="alert warn" role="note" style={{ marginTop: 18 }}>
      <b>{DRAFT_LABEL}.</b> Ce texte est un <b>brouillon de travail</b> : il
      n’est pas encore opposable et ne constitue pas un document contractuel
      définitif. Les mentions <code>[À COMPLÉTER : …]</code> signalent les
      informations qui doivent être fournies par l’éditeur avant publication.
      <div style={{ marginTop: 6, fontSize: 13 }}>
        Version : <code>{version}</code> — statut : brouillon.
      </div>
    </div>
  );
}

/**
 * Liste des informations manquantes pour un document, avec des marqueurs
 * explicites. Aucune identité, adresse ou immatriculation n'est inventée.
 */
export function MissingInfoList({
  items,
}: {
  items: readonly { id: string; label: string; why: string }[];
}) {
  if (items.length === 0) return null;
  return (
    <section style={{ marginTop: 28 }}>
      <h2 style={{ fontSize: 16 }}>Informations à fournir avant publication</h2>
      <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
        Ces éléments ne peuvent pas être rédigés à la place de l’éditeur. Ils
        apparaissent ci-dessus sous la forme <code>[À COMPLÉTER : …]</code>.
      </p>
      <ul style={{ lineHeight: 1.7, marginTop: 10 }}>
        {items.map((item) => (
          <li key={item.id}>
            <b>[À COMPLÉTER]</b> {item.label} — <span className="muted">{item.why}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Marqueur inline réutilisable dans les brouillons. */
export function ToComplete({ children }: { children: ReactNode }) {
  return (
    <mark
      style={{
        background: 'var(--warn-bg, rgba(240, 180, 60, 0.18))',
        color: 'inherit',
        padding: '0 4px',
        borderRadius: 3,
      }}
    >
      [À COMPLÉTER : {children}]
    </mark>
  );
}

function formatFr(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('fr-FR');
}
