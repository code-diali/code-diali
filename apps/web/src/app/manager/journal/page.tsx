'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuditEntry, AuditPage, listAudit } from '@/lib/api';
import {
  DEFAULT_AUDIT_FILTERS,
  initialAuditPlanState,
  planAuditLoad,
  type AuditFilters,
  type AuditPlanState,
} from '@/lib/audit-log-loader';
import { useAdminSession } from '@/lib/session';
import { useToast } from '@/components/toast';
import { AppShell } from '@/components/app-shell';
import { ADMIN_NAV } from '@/config/nav';
import { Button, Denied, EmptyState, Field, Input, PageIntro, PageLoading, Select } from '@/components/ui';

const PER_PAGE = 50;

// Human-readable labels for the machine action codes.
const ACTION_LABEL: Record<string, string> = {
  'auth.register': 'Inscription',
  'auth.login': 'Connexion',
  'auth.refresh': 'Rafraîchissement de session',
  'auth.logout': 'Déconnexion',
  'user.promote': 'Promotion admin',
  'user.demote': 'Rétrogradation',
  'user.activate': 'Activation',
  'user.deactivate': 'Désactivation',
  'product.create': 'Création produit',
  'product.update': 'Modification produit',
  'product.delete': 'Suppression produit',
  'server.create': 'Création serveur',
  'server.update': 'Modification serveur',
  'server.delete': 'Suppression serveur',
  'server.check': 'Test de connexion serveur',
  'server.panel.verify': 'Vérification API panneau',
  'invite.create': 'Émission invitation',
  'invite.revoke': 'Révocation invitation',
  'invite.accept': 'Acceptation invitation',
  'subscription.create': 'Souscription',
  'subscription.cancel': 'Annulation souscription',
  'subscription.approve': 'Approbation souscription',
  'subscription.reject': 'Rejet souscription',
  'subscription.suspend': 'Suspension souscription',
  'subscription.activate': 'Réactivation souscription',
  'service.request': 'Demande de service',
  'service.assign': 'Affectation serveur',
  'service.remove': 'Retrait serveur',
  'service.provision': 'Provisionnement (stub)',
  'service.activate': 'Activation service',
};

const label = (a: string) => ACTION_LABEL[a] ?? a;

// French word for each resource type (falls back to the raw code).
const RESOURCE_WORD: Record<string, string> = {
  user: 'utilisateur',
  product: 'produit',
  server: 'serveur',
  invitation: 'invitation',
  subscription: 'souscription',
  service: 'service',
};

// Human-readable "Ressource" cell: the name of the affected entity when the
// audit payload carries one (create/update/delete), the short id otherwise.
// The raw `details` JSON is preserved for forensics as a hover tooltip.
function resourceLabel(e: AuditEntry): string {
  const word = RESOURCE_WORD[e.resourceType ?? ''] ?? e.resourceType ?? '';
  const d = e.details && typeof e.details === 'object' ? (e.details as Record<string, any>) : null;
  const name = d ? d.name ?? d.to?.name ?? d.email ?? d.to?.email ?? null : null;
  const who = name ?? (e.resourceId ? `${e.resourceId.slice(0, 8)}…` : '');
  // Servers carry a hostname too — surface it (create/delete in `d.hostname`,
  // update in `d.to.hostname`).
  const host = d ? d.hostname ?? d.to?.hostname ?? null : null;
  return [word, who, host].filter(Boolean).join(' · ');
}

export default function ManagerJournalPage() {
  const { phase, me, token } = useAdminSession();
  const toast = useToast();
  const [data, setData] = useState<AuditPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resourceType, setResourceType] = useState(DEFAULT_AUDIT_FILTERS.resourceType);
  const [action, setAction] = useState(DEFAULT_AUDIT_FILTERS.action);
  const [page, setPage] = useState(1);

  /**
   * Planificateur de chargement (module pur `audit-log-loader`) : il décide
   * QUAND une requête doit partir. Le plan état→clé est mémorisé dans une ref
   * pour que deux rendus successifs ne déclenchent PAS deux appels identiques
   * (pas de boucle, pas de requête redondante).
   */
  const planRef = useRef<AuditPlanState>(initialAuditPlanState());

  const filters: AuditFilters = useMemo(
    () => ({ resourceType, action }),
    [resourceType, action],
  );

  /** Exécute le plan : une requête au maximum, et jamais si la session n'est pas prête. */
  const runPlan = useCallback(
    async (force = false) => {
      const plan = planAuditLoad(planRef.current, {
        phase,
        token,
        filters,
        page,
        perPage: PER_PAGE,
        force,
      });
      planRef.current = plan.state;
      if (!plan.request) return;

      setLoading(true);
      setError(null);
      const r = await listAudit(token, {
        page: plan.request.page,
        perPage: plan.request.perPage,
        resourceType: plan.request.resourceType,
        action: plan.request.action,
      });
      setLoading(false);
      if (!r.ok) {
        setError(
          r.status === 0
            ? 'Impossible de joindre le serveur — réessayez.'
            : 'Impossible de charger le journal — réessayez.',
        );
        toast.error('Impossible de charger le journal.');
        return;
      }
      setData(r.data as AuditPage);
    },
    [phase, token, filters, page, toast],
  );

  /**
   * CHARGEMENT INITIAL — le correctif du symptôme « journal vide à
   * l'ouverture ». L'effet dépend désormais de `phase` (la session admin) :
   * quand elle passe à 'ready', le journal se charge, SANS interaction.
   * Le planificateur (module pur) garantit qu'un seul appel part, et qu'un
   * changement de filtre / de page en déclenche un nouveau.
   */
  useEffect(() => {
    void runPlan();
  }, [runPlan]);

  const totalPages = useMemo(() => {
    if (!data || data.total === 0) return 0;
    return Math.max(1, Math.ceil(data.total / data.perPage));
  }, [data]);

  /** Un changement de filtre ou de page repart de la page 1 (sauf pagination). */
  const changeFilter = (next: Partial<AuditFilters>) => {
    setPage(1);
    setResourceType(next.resourceType ?? resourceType);
    setAction(next.action ?? action);
  };

  if (phase === 'loading') {
    return (
      <AppShell me={null} nav={ADMIN_NAV}>
        <PageLoading />
      </AppShell>
    );
  }

  if (phase === 'denied') {
    return (
      <AppShell me={null} nav={ADMIN_NAV}>
        <Denied />
      </AppShell>
    );
  }

  return (
    <AppShell me={me} nav={ADMIN_NAV} tenant={{ label: 'Administration' }}>
      <div className="wrap-md">
        <PageIntro
          eyebrow="Administration"
          title="Journal d'audit"
          sub="Traçabilité des actions sur la plateforme — append-only, lecture réservée aux administrateurs."
        />

        <div className="row mb">
          <Field label="Type de ressource">
            <Select
              value={resourceType}
              onChange={(e) => changeFilter({ resourceType: e.target.value })}
              className="select-sm"
            >
              <option value="">Tous</option>
              <option value="user">user</option>
              <option value="product">product</option>
              <option value="server">server</option>
              <option value="order">order</option>
              <option value="paymentMethod">paymentMethod</option>
              <option value="walletTransaction">walletTransaction</option>
            </Select>
          </Field>
          <Field label="Action">
            <Input
              value={action}
              placeholder="ex. user.promote"
              onChange={(e) => changeFilter({ action: e.target.value })}
              className="input-sm"
            />
          </Field>
          <Button
            size="sm"
            variant="secondary"
            disabled={loading}
            onClick={() => void runPlan(true)}
            title="Recharger le journal"
          >
            {loading ? 'Chargement…' : 'Rafraîchir'}
          </Button>
          {data && <span className="muted cell-sub" style={{ paddingBottom: 10 }}>{data.total} entrée(s)</span>}
        </div>

        {error && (
          <div className="alert error" role="alert">
            {error}{' '}
            <button type="button" className="alert-retry" onClick={() => void runPlan(true)}>
              Réessayer
            </button>
          </div>
        )}

        {loading && !data ? (
          <p className="muted" role="status">
            Chargement du journal…
          </p>
        ) : data?.items.length === 0 ? (
          <EmptyState>
            {error
              ? 'Aucun journal affiché pour le moment.'
              : 'Aucune entrée pour ces filtres.'}
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Quand</th>
                  <th>Acteur</th>
                  <th>Action</th>
                  <th>Ressource</th>
                </tr>
              </thead>
              <tbody>
                {(data?.items ?? []).map((e: AuditEntry) => (
                  <tr key={e.id}>
                    <td className="muted nowrap">
                      {new Date(e.createdAt).toLocaleString()}
                    </td>
                    <td>{e.actorEmail ?? '—'}</td>
                    <td>{label(e.action)}</td>
                    <td className="muted" title={e.details ? JSON.stringify(e.details) : undefined}>
                      {resourceLabel(e) || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="row mt">
          <Button
            size="sm"
            variant="secondary"
            disabled={!data || data.page <= 1 || loading}
            onClick={() => setPage(Math.max(1, (data?.page ?? 1) - 1))}
          >
            ← Précédent
          </Button>
          <span className="muted cell-sub">
            Page {data?.page ?? 1} / {Math.max(1, totalPages)}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={!data || data.page >= totalPages || loading}
            onClick={() => setPage((data?.page ?? 1) + 1)}
          >
            Suivant →
          </Button>
        </div>
      </div>
    </AppShell>
  );
}
