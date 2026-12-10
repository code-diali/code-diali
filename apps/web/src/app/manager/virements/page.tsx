'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  acceptAdminOrderTransfer,
  apiError,
  fetchOrderTransferProofBlob,
  listAdminOrderTransfers,
  rejectAdminOrderTransfer,
  TRANSFER_STATUS_LABEL,
  TRANSFER_STATUS_TONE,
  type AdminOrderTransferItem,
  type OrderTransferPage,
} from '@/lib/api';
import { useAdminSession } from '@/lib/session';
import { useToast } from '@/components/toast';
import { AppShell } from '@/components/app-shell';
import { Modal } from '@/components/modal';
import { ADMIN_NAV } from '@/config/nav';
import {
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  PageIntro,
  PageLoading,
  Panel,
  StatCard,
} from '@/components/ui';

type Phase = 'loading' | 'denied' | 'ready';

/** Décision en cours sur une demande (modale centrée, pas de dialogue natif). */
type Decision = {
  kind: 'accept' | 'reject';
  row: AdminOrderTransferItem;
};

const PER_PAGE = 20;

/**
 * ChANTIER C — virements bancaires des COMMANDES (équipe).
 *
 * Chaque déclaration client est `PENDING` (AUCUN droit ouvert, commande
 * `PENDING_PAYMENT`). « Confirmer » exige la RÉFÉRENCE DE RAPPROCHEMENT
 * bancaire réellement constatée (unicité serveur : un encaissement ne finance
 * qu'une seule commande) et confirme le règlement de la commande dans la MÊME
 * transaction — une double validation n'ouvre jamais deux fois les droits.
 * « Refuser » n'ouvre AUCUN droit : la commande reste payable et le motif est
 * conservé. Le justificatif s'ouvre en flux (équipe uniquement).
 */
export default function ManagerTransfersPage() {
  const { phase: sessionPhase, me, token } = useAdminSession();
  const toast = useToast();

  const [phase, setPhase] = useState<Phase>('loading');
  const [data, setData] = useState<OrderTransferPage | null>(null);
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Décision (acceptation / refus) : saisie dans une MODALE CENTRÉE (jamais
  // un dialogue natif) — la référence de rapprochement est obligatoire.
  const [decision, setDecision] = useState<Decision | null>(null);
  const [bankRef, setBankRef] = useState('');
  const [comment, setComment] = useState('');

  const load = useCallback(
    async (t: string, p: number) => {
      const r = await listAdminOrderTransfers(t, { page: p, perPage: PER_PAGE });
      if (r.ok) setData(r.data);
      else toast.error(apiError(r, 'Impossible de charger les demandes de virement.'));
    },
    [toast],
  );

  useEffect(() => {
    if (sessionPhase === 'loading') return;
    if (sessionPhase === 'denied') {
      setPhase('denied');
      return;
    }
    setPhase('ready');
    void load(token, 1);
  }, [sessionPhase, token, load]);

  const changePage = (p: number) => {
    setPage(p);
    void load(token, p);
  };
  /** Ouvre la modale de décision (acceptation ou refus). */
  const openDecision = (kind: Decision['kind'], row: AdminOrderTransferItem) => {
    setDecision({ kind, row });
    setBankRef('');
    setComment('');
  };

  /** Fermeture de la modale (sans effet de bord). */
  const closeDecision = () => {
    if (busyId) return; // action en cours : pas de fermeture accidentelle
    setDecision(null);
    setBankRef('');
    setComment('');
  };

  /**
   * Soumission de la décision.
   *
   * ACCEPTATION : la référence de rapprochement bancaire constatée est
   * OBLIGATOIRE (unicité serveur : un encaissement ne finance qu'une seule
   * commande) ; le règlement de la commande est exécuté par le serveur dans la
   * MÊME transaction (une double validation n'ouvre jamais deux fois les
   * droits).
   *
   * REFUS : aucun droit ouvert — la commande reste payable, le motif est
   * conservé.
   */
  const submitDecision = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!decision) return;
    const row = decision.row;
    if (decision.kind === 'accept') {
      const ref = bankRef.trim();
      if (ref.length < 3 || ref.length > 64) {
        toast.error('Référence de rapprochement bancaire requise (3 à 64 caractères).');
        return;
      }
      setBusyId(row.id);
      const r = await acceptAdminOrderTransfer(token, row.id, {
        bankRef: ref,
        comment: comment.trim() || undefined,
      });
      setBusyId(null);
      if (!r.ok) {
        toast.error(apiError(r, 'Confirmation impossible.'));
        await load(token, page);
        return;
      }
      setDecision(null);
      toast.ok('Virement confirmé — la commande est réglée et le traitement est lancé.');
      await load(token, page);
      return;
    }
    setBusyId(row.id);
    const r = await rejectAdminOrderTransfer(token, row.id, comment.trim() || undefined);
    setBusyId(null);
    if (!r.ok) {
      toast.error(apiError(r, 'Refus impossible.'));
      await load(token, page);
      return;
    }
    setDecision(null);
    toast.ok('Demande refusée — aucun droit ouvert, la commande reste payable.');
    await load(token, page);
  };

  const openProof = async (row: AdminOrderTransferItem) => {
    setBusyId(row.id);
    const r = await fetchOrderTransferProofBlob(token, row.id);
    setBusyId(null);
    if (!r.ok || !r.blob) {
      toast.error('Justificatif introuvable.');
      return;
    }
    const url = URL.createObjectURL(r.blob);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  if (sessionPhase === 'loading' || phase === 'loading') {
    return (
      <AppShell me={null} nav={ADMIN_NAV}>
        <PageLoading />
      </AppShell>
    );
  }

  if (sessionPhase === 'denied' || phase === 'denied') {
    return (
      <AppShell me={null} nav={ADMIN_NAV}>
        <EmptyState>Accès réservé aux administrateurs.</EmptyState>
      </AppShell>
    );
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.perPage)) : 1;

  return (
    <AppShell
      me={me}
      nav={ADMIN_NAV}
      tenant={{ label: 'Administration' }}
      activeHref="/manager/virements"
    >
      <div className="wrap-md">
        <PageIntro
          eyebrow="Administration"
          title="Virements bancaires — commandes"
          sub="Déclarations de virement transmises par les clients. « Confirmer » exige la référence de l’encaissement réellement constaté et règle la commande (une seule fois) ; « Refuser » n’ouvre aucun droit — la commande reste payable et le motif est conservé."
        />

        <div className="grid-2 mb">
          <StatCard
            label="En attente de contrôle"
            value={data ? data.total : 0}
            sub="Déclarations non traitées"
            icon={<span aria-hidden>⏳</span>}
          />
          <Panel title="Règle de traitement">
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              Une même référence d&apos;encaissement ne peut valider qu&apos;une seule
              commande (unicité garantie côté serveur). La confirmation et le
              règlement de la commande sont exécutés dans une transaction unique :
              un échec laisse la demande et la commande inchangées.
            </p>
          </Panel>
        </div>
        <Panel title="Déclarations de virement">
          {!data || data.items.length === 0 ? (
            <EmptyState>Aucune demande de virement en attente.</EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Déclarée le</th>
                    <th>Client</th>
                    <th>Commande</th>
                    <th>Référence</th>
                    <th style={{ textAlign: 'right' }}>Montant</th>
                    <th>Statut</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((row) => (
                    <tr key={row.id}>
                      <td className="nowrap">
                        {new Date(row.createdAt).toLocaleString()}
                      </td>
                      <td className="nowrap">
                        <b>{row.customer.name || row.customer.email}</b>
                        {row.customer.name && (
                          <div className="muted" style={{ fontSize: 12 }}>
                            {row.customer.email}
                          </div>
                        )}
                      </td>
                      <td className="nowrap">
                        {row.order.productName}
                        <div className="muted mono" style={{ fontSize: 12 }}>
                          {row.order.id.slice(0, 10)}…
                        </div>
                      </td>
                      <td className="nowrap mono">{row.reference}</td>
                      <td className="nowrap" style={{ textAlign: 'right', fontWeight: 600 }}>
                        {(row.amountCents / 100).toFixed(2)} {row.currency}
                      </td>
                      <td className="nowrap">
                        <Badge tone={TRANSFER_STATUS_TONE[row.status] ?? 'neutral'}>
                          {TRANSFER_STATUS_LABEL[row.status] ?? row.status}
                        </Badge>
                      </td>
                      <td className="nowrap" style={{ textAlign: 'right' }}>
                        {row.proofFileName && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busyId === row.id}
                              onClick={() => void openProof(row)}
                            >
                              Justificatif
                            </Button>{' '}
                          </>
                        )}
                        <Button
                          size="sm"
                          disabled={busyId === row.id}
                          onClick={() => openDecision('accept', row)}
                        >
                          Confirmer
                        </Button>{' '}
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busyId === row.id}
                          onClick={() => openDecision('reject', row)}
                        >
                          Refuser
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totalPages > 1 && (
            <div className="row" style={{ marginTop: 12 }}>
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => changePage(page - 1)}
              >
                Précédent
              </Button>{' '}
              <span className="muted cell-sub">
                Page {page} / {totalPages}
              </span>{' '}
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= totalPages}
                onClick={() => changePage(page + 1)}
              >
                Suivant
              </Button>
            </div>
          )}
        </Panel>
      </div>

      {decision && (
        <Modal
          onClose={closeDecision}
          className="confirm-dialog"
          testId="transfer-decision"
          onSubmit={submitDecision}
          title={
            decision.kind === 'accept'
              ? 'Confirmer le virement bancaire'
              : 'Refuser la déclaration de virement'
          }
          sub={`Demande ${decision.row.reference} — ${decision.row.customer.email} — ${(decision.row.amountCents / 100).toFixed(2)} ${decision.row.currency}`}
          footer={
            <>
              <Button variant="secondary" onClick={closeDecision} disabled={!!busyId}>
                Annuler
              </Button>
              <Button
                type="submit"
                variant={decision.kind === 'accept' ? 'primary' : 'danger'}
                disabled={!!busyId}
              >
                {busyId
                  ? '…'
                  : decision.kind === 'accept'
                    ? 'Confirmer le règlement'
                    : 'Refuser la demande'}
              </Button>
            </>
          }
        >
          {decision.kind === 'accept' ? (
            <>
              <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
                Le règlement de la commande{' '}
                <b>{decision.row.order.productName}</b> est confirmé par la
                référence d&apos;encaissement ci-dessous. Le serveur règle la
                commande en une transaction unique : un doublon n&apos;ouvre
                jamais deux fois les droits.
              </p>
              <Field
                label="Référence de rapprochement bancaire"
                htmlFor="transfer-bank-ref"
                required
                hint="Reprise telle qu'elle figure sur votre relevé bancaire (3 à 64 caractères)."
              >
                <Input
                  id="transfer-bank-ref"
                  value={bankRef}
                  onChange={(e) => setBankRef(e.target.value)}
                  placeholder="VIR-2026-000123"
                  autoFocus
                  maxLength={64}
                />
              </Field>
              <Field
                label="Commentaire (facultatif)"
                htmlFor="transfer-comment"
                hint="Observation conservée avec la demande (traçabilité)."
              >
                <Input
                  id="transfer-comment"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Encaissement reçu le…"
                  maxLength={500}
                />
              </Field>
            </>
          ) : (
            <>
              <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
                Aucun droit ne sera ouvert et aucun montant ne sera crédité : la
                commande reste <b>payable</b> et le client peut corriger puis
                re-déclarer son virement.
              </p>
              <Field
                label="Motif du refus (facultatif)"
                htmlFor="transfer-comment"
                hint="Motif conservé avec la demande et visible par le client."
              >
                <Input
                  id="transfer-comment"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Référence introuvable sur le relevé…"
                  maxLength={500}
                />
              </Field>
            </>
          )}
        </Modal>
      )}
    </AppShell>
  );
}
