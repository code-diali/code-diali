'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { Alert, Badge, Button, PageIntro, PageLoading } from '@/components/ui';
import { useToast } from '@/components/toast';
import { ADMIN_NAV } from '@/config/nav';
import { useAdminSession } from '@/lib/session';
import {
  apiError,
  getProxyInternalPort,
  updateProxyInternalPort,
  type ProxyInternalPortView,
} from '@/lib/api';

/**
 * GO D5 — pilotage admin du port d'écoute INTERNE du mode autonome.
 *
 * Règles d'affichage honnêtes :
 *  - le port PUBLIC (443) n'est jamais modifiable ici (aucun DTO côté API) ;
 *  - le port interne n'est modifiable QUE si le serveur a confirmé le mode
 *    autonome (marqueur positif `INSTALL_MODE=standalone` + fichier marqueur) ;
 *  - l'état affiché est l'état RÉEL observé (PENDING / APPLIED / FAILED), pas
 *    une intention : la page se resynchronise tant qu'un basculement est en
 *    cours (polling 3 s) ;
 *  - en mode géré (panneau), la page est informative et n'expose aucune action.
 */

const PORT_MIN = 1024;
const PORT_MAX = 65535;
const RESERVED = [80, 443, 3000, 3001, 5432, 2019];

const STATUS_LABEL: Record<'PENDING' | 'APPLIED' | 'FAILED', string> = {
  PENDING: 'Basculement en cours',
  APPLIED: 'Appliqué',
  FAILED: 'Échec',
};

const STATUS_TONE: Record<'PENDING' | 'APPLIED' | 'FAILED', 'ok' | 'warn' | 'danger'> = {
  PENDING: 'warn',
  APPLIED: 'ok',
  FAILED: 'danger',
};

const REASON_LABEL: Record<string, string> = {
  standalone_confirmed: 'marqueur autonome confirmé (INSTALL_MODE + fichier marqueur)',
  install_mode_absent: 'INSTALL_MODE absent de l’environnement',
  install_mode_unknown: 'INSTALL_MODE présent mais valeur non reconnue',
  install_mode_managed: 'INSTALL_MODE=managed (déploiement géré)',
  marker_absent: 'fichier marqueur d’installation absent',
  marker_mismatch: 'fichier marqueur d’installation illisible ou différent',
};

function formatStamp(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

function validatePort(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Port requis.';
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return 'Port invalide.';
  if (!Number.isInteger(n)) return 'Le port doit être un entier.';
  if (n < PORT_MIN || n > PORT_MAX) return `Port hors bornes [${PORT_MIN} … ${PORT_MAX}].`;
  if (RESERVED.includes(n)) return `Le port ${n} est réservé par la stack (edge/web/api/db/caddy).`;
  return null;
}

export default function PortsPage() {
  const toast = useToast();
  const { phase, token } = useAdminSession();
  const [view, setView] = useState<ProxyInternalPortView | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await getProxyInternalPort(token);
      if (!res.ok) {
        const msg = apiError(res, 'Lecture de l’état des ports impossible.');
        setLoadError(msg);
        toast.error(msg);
        return;
      }
      setLoadError(null);
      setView(res.data);
      setDraft((prev) => (prev ? prev : String(res.data?.internalPort.desired ?? '')));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    if (phase === 'ready') void load();
  }, [phase, load]);

  // Resynchronisation tant qu'un basculement est en cours (état réel, pas intention).
  const pending = view?.internalPort.status === 'PENDING';
  useEffect(() => {
    if (!pending || !token) return;
    const timer = setInterval(() => {
      void load();
    }, 3000);
    return () => clearInterval(timer);
  }, [pending, token, load]);

  const editable = view?.editable === true;
  const busy = saving || loading;

  const draftPort = useMemo(() => {
    const n = Number(draft.trim());
    return Number.isInteger(n) ? n : null;
  }, [draft]);

  async function save() {
    if (!token || !view || saving) return;
    const issue = validatePort(draft);
    if (issue) {
      setFieldError(issue);
      toast.error(issue);
      return;
    }
    const port = Number(draft.trim());
    if (port === view.internalPort.desired) {
      const msg = 'Ce port est déjà le port demandé.';
      setFieldError(msg);
      toast.error(msg);
      return;
    }
    setFieldError(null);
    setSaving(true);
    try {
      const res = await updateProxyInternalPort(token, port);
      if (!res.ok) {
        const msg = apiError(res, 'Demande de basculement impossible.');
        setFieldError(msg);
        toast.error(msg);
        await load();
        return;
      }
      setView(res.data);
      toast.ok(`Basculement du port interne demandé (${port}) — application en cours.`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setFieldError(msg);
      toast.error(msg);
      await load();
    } finally {
      setSaving(false);
    }
  }

  if (phase === 'loading' || (phase === 'ready' && !view && !loadError)) {
    return <PageLoading label="Chargement de l’état des ports…" />;
  }
  if (phase === 'denied' || !token) {
    return (
      <AppShell me={null} nav={ADMIN_NAV} bare={false}>
        <div className="wrap-md">
          <Alert tone="error" title="Accès refusé">Réservé aux administrateurs.</Alert>
        </div>
      </AppShell>
    );
  }

  const v = view;
  const state = v?.internalPort;

  return (
    <AppShell me={{ email: 'admin', role: 'ADMIN' }} nav={ADMIN_NAV}>
      <div className="wrap-md" style={{ maxWidth: 820 }}>
        <PageIntro
          eyebrow="Administration · Réseau"
          title="Ports & proxy public"
          sub="Le service est publié en HTTPS sur le port public 443 par l’edge autonome. Le port d’écoute interne (entre l’edge et l’application) est configurable ici, sans redémarrage de l’API : sessions et redirections d’authentification restent valides."
        />

        {loadError && !v && <Alert tone="error" title="Erreur de chargement">{loadError}</Alert>}

        {v && (
          <>
            <div className="panel mt">
              <div className="panel-head">
                <b>Mode d’installation</b>
                <div className="row" style={{ gap: 6 }}>
                  <Badge tone={v.mode === 'standalone' ? 'ok' : 'neutral'}>
                    {v.mode === 'standalone' ? 'Autonome' : 'Géré (panneau)'}
                  </Badge>
                  <Badge tone={state?.status ? STATUS_TONE[state.status] : 'neutral'}>
                    {state ? STATUS_LABEL[state.status] : '—'}
                  </Badge>
                </div>
              </div>
              <div className="panel-body stack" style={{ gap: 8 }}>
                <p className="muted" style={{ fontSize: 13 }}>{v.message}</p>
                <p className="muted" style={{ fontSize: 12 }}>
                  Motif de détection : <b style={{ color: 'var(--text-primary)' }}>{v.modeReason}</b>
                  {REASON_LABEL[v.modeReason] ? ` — ${REASON_LABEL[v.modeReason]}` : ''}
                </p>
                {!editable && (
                  <Alert tone="info" title="Mode géré — aucune action possible">
                    Le déploiement sur le panneau ne démarre aucun proxy autonome : le port d'écoute interne
                    n’est ni modifiable ni piloté par cette page. Le basculement n’est possible que
                    sur une installation autonome confirmée par son marqueur.
                  </Alert>
                )}
              </div>
            </div>

            <div className="panel mt">
              <div className="panel-head"><b>Chaîne de publication</b></div>
              <div className="panel-body stack" style={{ gap: 10 }}>
                <div className="row" style={{ gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
                  <span className="muted">
                    Edge public (HTTPS) :{' '}
                    <b style={{ color: 'var(--text-primary)' }}>:{v.publicPort}</b>{' '}
                    <Badge tone={v.chain.edgeReachable ? 'ok' : 'neutral'}>
                      {v.chain.edgeReachable ? 'joignable' : 'injoignable'}
                    </Badge>
                  </span>
                  <span className="muted">
                    Listener interne :{' '}
                    <b style={{ color: 'var(--text-primary)' }}>
                      {state?.active ?? state?.desired ?? '—'}
                    </b>{' '}
                    <Badge tone={v.chain.internalReachable ? 'ok' : 'neutral'}>
                      {v.chain.internalReachable ? 'joignable' : 'injoignable'}
                    </Badge>
                  </span>
                </div>
                <p className="muted" style={{ fontSize: 12 }}>
                  Le port public 443 n’est pas configurable depuis cette page : il est fixé par le
                  contrat de publication (edge autonome). Seul le port d’écoute interne l’est.
                </p>
              </div>
            </div>

            <div className="panel mt">
              <div className="panel-head"><b>Port d’écoute interne</b></div>
              <div className="panel-body stack" style={{ gap: 12 }}>
                <div className="row" style={{ gap: 18, flexWrap: 'wrap', fontSize: 13 }}>
                  <span className="muted">
                    Demandé : <b style={{ color: 'var(--text-primary)' }}>{state?.desired ?? '—'}</b>
                  </span>
                  <span className="muted">
                    En écoute : <b style={{ color: 'var(--text-primary)' }}>{state?.active ?? '—'}</b>
                  </span>
                  <span className="muted">
                    Routé par l’edge :{' '}
                    <b style={{ color: 'var(--text-primary)' }}>{state?.applied ?? '—'}</b>
                  </span>
                </div>
                <div className="row" style={{ gap: 18, flexWrap: 'wrap', fontSize: 12 }}>
                  <span className="muted">Demandé le : {formatStamp(state?.requestedAt ?? null)}</span>
                  <span className="muted">Appliqué le : {formatStamp(state?.appliedAt ?? null)}</span>
                </div>

                {state?.status === 'PENDING' && (
                  <Alert tone="warn" title="Basculement en cours">
                    Le nouveau port a été demandé et persisté ; la chaîne edge/internal doit le
                    confirmer. Cette page se resynchronise automatiquement (l’API n’est pas
                    redémarrée, les sessions actives restent valides).
                  </Alert>
                )}
                {state?.status === 'FAILED' && (
                  <Alert tone="error" title="Basculement en échec">
                    {state.lastError ?? 'Le basculement a échoué sans détail.'} L’ancien port
                    d’écoute reste en place : aucune coupure de service.
                  </Alert>
                )}

                <div className="row" style={{ gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <label className="stack" style={{ gap: 4, fontSize: 13 }}>
                    <span>
                      Nouveau port d’écoute interne{' '}
                      <span className="muted">[{PORT_MIN} … {PORT_MAX}, hors ports réservés]</span>
                    </span>
                    <input
                      className="input"
                      type="number"
                      min={PORT_MIN}
                      max={PORT_MAX}
                      step={1}
                      value={draft}
                      disabled={!editable || busy}
                      aria-label="Nouveau port d’écoute interne"
                      style={{ width: 190 }}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        setFieldError(null);
                      }}
                    />
                  </label>
                  <Button onClick={() => void save()} disabled={!editable || busy} busy={saving}>
                    {saving ? 'Demande…' : 'Demander le basculement'}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => void load()}
                    disabled={busy}
                    busy={loading && !saving}
                  >
                    {loading && !saving ? 'Actualisation…' : 'Actualiser'}
                  </Button>
                </div>
                {fieldError && (
                  <div style={{ color: 'var(--danger, #d33)', fontSize: 12 }} role="alert">
                    {fieldError}
                  </div>
                )}
                <p className="muted" style={{ fontSize: 12 }}>
                  {editable
                    ? 'La demande est persistée en base, puis publiée sur le volume de transport : le listener interne ouvre le nouveau port (l’ancien reste ouvert pendant la bascule) et l’edge recharge sa configuration vers le port confirmé.'
                    : 'Édition désactivée : cette installation n’est pas en mode autonome.'}
                  {draftPort !== null && editable ? ` Port saisi : ${draftPort}.` : ''}
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}


