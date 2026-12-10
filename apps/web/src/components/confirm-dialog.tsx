'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui';
import { Modal } from '@/components/modal';
import { IconAlert } from '@/components/icons';

/**
 * Boîte de confirmation plateforme (remplace window.confirm) : rendu en overlay
 * au-dessus de la page, avec libellé clair et 2 actions. Utilisée notamment par
 * l'éditeur produit pour prévenir d'un changement d'onglet avec des modifs non
 * enregistrées. Toutefois, l'alerte navigateur `beforeunload` (fermer/rafraîchir
 * l'onglet) reste native — le CSS ne peut pas la styliser.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirmer',
  cancelLabel = 'Annuler',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warn';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      onClose={onCancel}
      className="confirm-dialog"
      testId="confirm-dialog"
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>
            {busy ? '…' : confirmLabel}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <span
          style={{
            width: 34, height: 34, flex: '0 0 34px', borderRadius: 8,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            background: tone === 'danger' ? 'var(--danger)' : 'var(--warning)',
            color: '#fff',
          }}
        >
          <IconAlert size={18} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-primary)' }}>{title}</div>
          <div className="muted" style={{ fontSize: 13.5, marginTop: 4 }}>{message}</div>
        </div>
      </div>
    </Modal>
  );
}

export default ConfirmDialog;