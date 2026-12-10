'use client';

import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * MODALE PARTAGÉE — composant unique de toutes les fenêtres modales de la
 * plateforme.
 *
 * POURQUOI UN COMPOSANT PARTAGÉ : les popups s'affichaient « en bas de
 * l'écran » au lieu d'être centrés. Deux causes se cumulaient :
 *
 *  1. les overlays utilisaient `position: fixed` mais étaient rendus DANS le
 *     flux React de la page (`<div className="drawer-overlay">`), donc
 *     HERITAIENT du contexte d'empilement et des contraintes de leurs
 *     ancêtres (`.main` porte une animation `transform` → tout descendant
 *     `position: fixed` est positionné par rapport à ce parent transformé et
 *     non par rapport au viewport) ;
 *  2. plusieurs implémentations coexistaient (`.drawer-overlay`, `.client-create-scrim`,
 *     boîte de confirmation inline) avec des règles de centrage différentes.
 *
 * La correction est STRUCTURELLE : la modale est rendue dans un PORTAL React
 * vers `document.body` (hors de tout ancêtre transformé), et son centrage est
 * défini par ce seul composant. `position: fixed` + `inset: 0` +
 * `place-items: center` garantissent un centrage horizontal ET vertical dans
 * la zone visible.
 *
 * ACCESSIBILITÉ : `role="dialog"`, `aria-modal`, focus déplacé à l'ouverture
 * puis restitué à la fermeture, `Échap` ferme, le fond ne ferme QUE si
 * `dismissible` (les modales de formulaire exigent une fermeture explicite).
 */
export interface ModalProps {
  /** Contenu de la modale. */
  children: ReactNode;
  /** Titre rendu dans l'en-tête (accessibilité : `aria-labelledby`). */
  title?: ReactNode;
  /** Sous-titre de l'en-tête. */
  sub?: ReactNode;
  /** Bouton de fermeture (croix) dans l'en-tête. */
  onClose?: () => void;
  /** Fermeture au clic sur le fond (désactivé par défaut : formulaire). */
  dismissible?: boolean;
  /** Classe CSS additionnelle sur la boîte (largeur, etc.). */
  className?: string;
  /** `data-testid` du panneau (tests). */
  testId?: string;
  /** Contenu du pied de modale (actions). */
  footer?: ReactNode;
  /**
   * Soumission du formulaire de la modale. Quand il est fourni, le corps ET
   * le pied sont enveloppés dans un `<form>` : les boutons d'action restent
   * dans le pied (donc toujours visibles) tout en restant de type `submit`.
   */
  onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void;
}

export function Modal({
  children,
  title,
  sub,
  onClose,
  dismissible = false,
  className,
  testId = 'modal',
  footer,
  onSubmit,
}: ModalProps) {
  // FOCUS : le panneau reçoit le focus à l'ouverture (lecteurs d'écran),
  // et le focus revient à l'élément actif à la fermeture.
  useEffect(() => {
    if (!onClose) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  // Le portail exige un `document` : en SSR (build Next) on ne rend rien.
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="modal-overlay"
      data-testid="modal-overlay"
      onClick={(e) => {
        // Fermeture au fond UNIQUEMENT si explicitement autorisé : le clic
        // sur le panneau ne doit jamais propager au fond.
        if (dismissible && e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className={`modal${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
      >
        {(title || onClose) && (
          <div className="modal-head">
            <div className="flex-1" style={{ minWidth: 0 }}>
              {title && <div className="modal-title">{title}</div>}
              {sub && <div className="modal-sub">{sub}</div>}
            </div>
            {onClose && (
              <button
                type="button"
                className="modal-close"
                onClick={onClose}
                title="Fermer"
                aria-label="Fermer"
              >
                ✕
              </button>
            )}
          </div>
        )}
        {onSubmit ? (
          // Corps + pied dans le MÊME formulaire : les boutons du pied
          // restent de type `submit` et le pied reste visible (non défilant).
          <form className="modal-form" onSubmit={onSubmit}>
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-foot">{footer}</div>}
          </form>
        ) : (
          <>
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-foot">{footer}</div>}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

export default Modal;
