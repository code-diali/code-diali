'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  apiError,
  getPaymentSettings,
  listAdminPaymentMethods,
  updateAdminPaymentMethod,
  updatePaymentSettings,
  type AdminPaymentMethod,
  type PaymentCapabilities,
} from '@/lib/api';
import { useAdminSession } from '@/lib/session';
import { useToast } from '@/components/toast';
import { AppShell } from '@/components/app-shell';
import { ADMIN_NAV } from '@/config/nav';
import {
  Badge,
  Button,
  Denied,
  EmptyState,
  Field,
  Input,
  PageIntro,
  PageLoading,
  Panel,
  Select,
} from '@/components/ui';

type Phase = 'loading' | 'denied' | 'ready';

const TYPE_LABEL: Record<string, string> = {
  BANK_TRANSFER: 'Virement bancaire',
  MANUAL_TRANSFER: 'Transfert manuel',
  CARD: 'Carte bancaire',
};

const FEE_TYPE_LABEL: Record<string, string> = {
  NONE: 'Aucun',
  PERCENT: 'Pourcentage',
  FIXED: 'Fixe',
  PERCENT_AND_FIXED: 'Pourcentage + fixe',
};

const FEE_TYPE_KEYS = ['NONE', 'PERCENT', 'FIXED', 'PERCENT_AND_FIXED'];

/** Les quatre PARCOURS activables (interrupteurs en base — pas de fichier env). */
const TOGGLES: {
  key: keyof PaymentCapabilities;
  label: string;
  detail: string;
}[] = [
  {
    key: 'walletPaymentEnabled',
    label: 'Règlement par solde',
    detail: 'Le client règle une commande avec le solde de son portefeuille.',
  },
  {
    key: 'bankTransferTopupEnabled',
    label: 'Virement — recharge du portefeuille',
    detail: 'Le client dépose une demande de recharge par virement (validation admin avant crédit du solde).',
  },
  {
    key: 'cardOrderPaymentEnabled',
    label: 'Carte — règlement de commande',
    detail: "Paiement direct d'une commande par carte (page hébergée, sans portefeuille).",
  },
  {
    key: 'cardTopupEnabled',
    label: 'Carte — recharge du portefeuille',
    detail: 'Recharge du portefeuille par carte (page hébergée, mode test).',
  },
];

const STATE_LABEL: Record<string, string> = {
  operational: 'Opérationnel',
  incomplete: 'En attente de configuration',
  disabled: 'Désactivé',
};

const STATE_TONE: Record<string, 'green' | 'amber' | 'gray'> = {
  operational: 'green',
  incomplete: 'amber',
  disabled: 'gray',
};

/**
 * CHANTIER C — champs STRUCTURÉS des coordonnées bancaires.
 *
 * L'admin ne doit plus saisir du JSON brut pour rendre le virement
 * opérationnel : chaque champ a sa place, et le bloc construit la
 * `config` attendue par l'API. Le beneficiary / bankName / iban / bic /
 * instructions ne sont JAMAIS codés en dur : ils viennent de la saisie
 * admin (les valeurs du dépôt de test restent des valeurs de test).
 */
const BANK_FIELDS = [
  { key: 'beneficiary', label: 'Bénéficiaire', placeholder: 'CODE DIALI' },
  { key: 'bankName', label: 'Banque', placeholder: 'Nom de la banque' },
  { key: 'iban', label: 'IBAN / coordonnées bancaires', placeholder: 'FR00 0000 0000 0000 0000 0000 000' },
  { key: 'bic', label: 'BIC / SWIFT', placeholder: 'XXXFRPP' },
  { key: 'instructions', label: 'Instructions pour le client', placeholder: 'Indiquez la référence à porter sur le virement…' },
] as const;

type BankConfig = Record<string, string>;

/** Extrait les champs structurés d'une `config` libre. */
function readBankConfig(config: unknown): BankConfig {
  const out: BankConfig = {};
  if (!config || typeof config !== 'object' || Array.isArray(config)) return out;
  const rec = config as Record<string, unknown>;
  for (const f of BANK_FIELDS) {
    const v = rec[f.key];
    out[f.key] = typeof v === 'string' ? v : '';
  }
  return out;
}

/** Construit la `config` finale : champs structurés + clés techniques conservées. */
function buildBankConfig(
  bank: BankConfig,
  previous: unknown,
): Record<string, unknown> {
  const base: Record<string, unknown> =
    previous && typeof previous === 'object' && !Array.isArray(previous)
      ? { ...(previous as Record<string, unknown>) }
      : {};
  // Le marqueur « non configuré » du seed disparaît dès que l'admin saisit
  // de vraies coordonnées (sinon le moyen resterait « en attente »).
  delete base.configurationRequired;
  for (const f of BANK_FIELDS) {
    const value = (bank[f.key] ?? '').trim();
    if (value) base[f.key] = value;
    else delete base[f.key];
  }
  return base;
}

/** Le virement est-il prêt à être proposé au client ? */
function bankConfigComplete(bank: BankConfig): boolean {
  const hasIban = !!(bank.iban ?? '').trim();
  const hasBeneficiary = !!(bank.beneficiary ?? '').trim();
  const hasBank = !!(bank.bankName ?? '').trim();
  return hasIban || (hasBeneficiary && hasBank);
}

/** Frais lisibles (le serveur expose `feePercent` en string décimale). */
function feeSummary(m: AdminPaymentMethod): string {
  const parts: string[] = [];
  if (m.feeType === 'PERCENT' || m.feeType === 'PERCENT_AND_FIXED') {
    parts.push(`${m.feePercent ?? '0'} %`);
  }
  if (m.feeType === 'FIXED' || m.feeType === 'PERCENT_AND_FIXED') {
    parts.push(`${m.feeFixedCents} cts`);
  }
  return parts.length ? parts.join(' + ') : '—';
}

/**
 * GO P9 (lot E1 / M-06) — écran « moyens de paiement » (ADMIN) : la gestion
 * (activer/désactiver, ordre d'affichage, config d'affichage non secrète,
 * frais) existait côté API sans AUCUNE interface, l'admin dépendait du
 * support dev. `configEnc` (secrets carte) n'est ni exposé ni modifiable ici —
 * seul `hasConfigEnc` est visible. Chaque PATCH est tracé `payment.method.update`
 * avec les VALEURS de frais (audit M-05 complété en P9a).
 */
export default function ManagerPaymentMethodsPage() {
  const { phase: sessionPhase, me, token } = useAdminSession();
  const toast = useToast();

  const [phase, setPhase] = useState<Phase>('loading');
  const [rows, setRows] = useState<AdminPaymentMethod[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(true);
  const [displayOrder, setDisplayOrder] = useState('0');
  const [feeType, setFeeType] = useState('NONE');
  const [feePercent, setFeePercent] = useState('');
  const [feeFixedCents, setFeeFixedCents] = useState('0');
  const [configText, setConfigText] = useState('{}');
  // CHANTIER C — champs structurés des coordonnées bancaires (virement).
  const [bank, setBank] = useState<BankConfig>({});
  const [busy, setBusy] = useState(false);
  // Parcours de paiement (les trois interrupteurs en base).
  const [caps, setCaps] = useState<PaymentCapabilities | null>(null);
  const [capsBusy, setCapsBusy] = useState(false);

  const load = useCallback(
    async (t: string) => {
      const r = await listAdminPaymentMethods(t);
      if (!r.ok) {
        toast.error('Impossible de charger les moyens de paiement.');
        return;
      }
      setRows(r.data);
      const c = await getPaymentSettings(t);
      if (c.ok) setCaps(c.data);
    },
    [toast],
  );

  /**
   * Bascule UN interrupteur de parcours. La valeur est relue depuis le
   * serveur (PAS un optimiste local) : l'état affiché est toujours celui de
   * la base. Le gate reste appliqué côté serveur à chaque opération.
   */
  const toggleCap = async (key: keyof PaymentCapabilities) => {
    if (!caps) return;
    setCapsBusy(true);
    const r = await updatePaymentSettings(token, { [key]: !caps[key] });
    setCapsBusy(false);
    if (!r.ok) {
      toast.error(apiError(r, 'Modification impossible.'));
      return;
    }
    setCaps(r.data);
    toast.ok('Parcours de paiement mis à jour (journalisé côté serveur).');
  };

  useEffect(() => {
    if (sessionPhase === 'loading') return;
    if (sessionPhase === 'denied') {
      setPhase('denied');
      return;
    }
    setPhase('ready');
    void load(token);
  }, [sessionPhase, token, load]);

  const resetForm = () => {
    setEditingId(null);
    setIsActive(true);
    setDisplayOrder('0');
    setFeeType('NONE');
    setFeePercent('');
    setFeeFixedCents('0');
    setConfigText('{}');
    setBank({});
  };

  const startEdit = (row: AdminPaymentMethod) => {
    setEditingId(row.id);
    setIsActive(row.isActive);
    setDisplayOrder(String(row.displayOrder));
    setFeeType(FEE_TYPE_KEYS.includes(row.feeType) ? row.feeType : 'NONE');
    setFeePercent(row.feePercent ?? '');
    setFeeFixedCents(String(row.feeFixedCents ?? 0));
    setConfigText(JSON.stringify(row.config ?? {}, null, 2));
    setBank(readBankConfig(row.config));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingId) return;

    const orderNum = Number(displayOrder.trim());
    if (!Number.isInteger(orderNum) || orderNum < 0) {
      toast.warn("L'ordre d'affichage doit être un entier ≥ 0.");
      return;
    }
    const percentNum = Number(feePercent.trim().replace(',', '.'));
    const needsPercent = feeType === 'PERCENT' || feeType === 'PERCENT_AND_FIXED';
    if (needsPercent && (!Number.isFinite(percentNum) || percentNum < 0 || percentNum > 100)) {
      toast.warn('Le pourcentage de frais doit être compris entre 0 et 100.');
      return;
    }
    const fixedNum = Number(feeFixedCents.trim());
    const needsFixed = feeType === 'FIXED' || feeType === 'PERCENT_AND_FIXED';
    if (needsFixed && (!Number.isInteger(fixedNum) || fixedNum < 0)) {
      toast.warn('Les frais fixes doivent être un entier ≥ 0 (en centimes).');
      return;
    }
    let configObj: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(configText.trim() || '{}');
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        toast.warn('La config doit être un objet JSON ({ ... }).');
        return;
      }
      configObj = parsed as Record<string, unknown>;
    } catch {
      toast.warn('La config n’est pas un JSON valide.');
      return;
    }

    // CHANTIER C — les champs structurés (coordonnées bancaires) sont la
    // source de vérité pour un virement : ils écrasent la config JSON afin
    // qu'aucune valeur saisie ne soit perdue, et l'activation est refusée
    // tant que les coordonnées ne sont pas complètes (sinon le moyen
    // resterait « en attente de configuration » côté client).
    const editingRow = rows?.find((m) => m.id === editingId) ?? null;
    const isTransfer =
      editingRow?.type === 'BANK_TRANSFER' || editingRow?.type === 'MANUAL_TRANSFER';
    if (isTransfer) {
      if (!bankConfigComplete(bank)) {
        toast.warn(
          'Coordonnées bancaires incomplètes : renseignez au moins l’IBAN, ou le bénéficiaire et la banque.',
        );
        return;
      }
      configObj = buildBankConfig(bank, configObj);
    }

    setBusy(true);
    const r = await updateAdminPaymentMethod(token, editingId, {
      isActive,
      displayOrder: orderNum,
      feeType,
      ...(needsPercent ? { feePercent: percentNum } : {}),
      ...(needsFixed ? { feeFixedCents: fixedNum } : {}),
      config: configObj,
    });
    setBusy(false);
    if (!r.ok) {
      toast.error(apiError(r, 'Modification impossible.'));
      return;
    }
    toast.ok('Moyen de paiement modifié.');
    resetForm();
    await load(token);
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
        <Denied />
      </AppShell>
    );
  }

  const editing = rows?.find((m) => m.id === editingId) ?? null;

  return (
    <AppShell me={me} nav={ADMIN_NAV} tenant={{ label: 'Administration' }} activeHref="/manager/moyens-paiement">
      <div className="wrap-md">
        <PageIntro
          eyebrow="Administration"
          title="Moyens de paiement"
          sub="Activation, ordre d'affichage, config d'affichage non secrète et frais — jamais les secrets de carte (configEnc)."
        />

        <Panel
          title="Parcours de paiement"
          sub="Quatre interrupteurs stockés en base (jamais un fichier d'environnement). Chaque écriture est journalisée avec l'ancienne et la nouvelle valeur ; le serveur ré-applique le réglage à TOUTE opération — un appel API direct reçoit le même refus (409), sans effet."
        >
          {!caps ? (
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>
              Chargement des réglages…
            </p>
          ) : (
            <div className="row" style={{ gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              {TOGGLES.map((t) => {
                const on = caps[t.key];
                return (
                  <div
                    key={t.key}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: '12px 14px',
                      minWidth: 260,
                      flex: '1 1 260px',
                    }}
                  >
                    <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}>
                      <strong style={{ fontSize: 14 }}>{t.label}</strong>
                      <Badge tone={on ? 'green' : 'gray'}>{on ? 'Activé' : 'Désactivé'}</Badge>
                    </div>
                    <p className="muted" style={{ fontSize: 12, margin: '6px 0 10px' }}>
                      {t.detail}
                    </p>
                    <Button
                      size="sm"
                      variant={on ? 'secondary' : 'primary'}
                      disabled={capsBusy}
                      onClick={() => void toggleCap(t.key)}
                    >
                      {capsBusy
                        ? 'Enregistrement…'
                        : on
                          ? 'Désactiver'
                          : 'Activer'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        {editing && (
          <Panel title={`Modifier — ${editing.name}`}>
            <form onSubmit={submit}>
              <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
                <Field label="Actif">
                  <Select
                    value={isActive ? '1' : '0'}
                    onChange={(e) => setIsActive(e.target.value === '1')}
                    className="select-sm"
                  >
                    <option value="1">Oui (visible en checkout)</option>
                    <option value="0">Non (masqué)</option>
                  </Select>
                </Field>
                <Field label="Ordre d'affichage" hint="Entier ≥ 0 (croissant)">
                  <Input
                    type="number"
                    min={0}
                    value={displayOrder}
                    onChange={(e) => setDisplayOrder(e.target.value)}
                    className="input-sm"
                  />
                </Field>
                <Field label="Type de frais">
                  <Select value={feeType} onChange={(e) => setFeeType(e.target.value)} className="select-sm">
                    {FEE_TYPE_KEYS.map((k) => (
                      <option key={k} value={k}>{FEE_TYPE_LABEL[k]}</option>
                    ))}
                  </Select>
                </Field>
                {(feeType === 'PERCENT' || feeType === 'PERCENT_AND_FIXED') && (
                  <Field label="Frais en %" hint="0 à 100">
                    <Input
                      value={feePercent}
                      onChange={(e) => setFeePercent(e.target.value)}
                      className="input-sm"
                      placeholder="2.5"
                    />
                  </Field>
                )}
                {(feeType === 'FIXED' || feeType === 'PERCENT_AND_FIXED') && (
                  <Field label="Frais fixes (centimes)" hint="Entier ≥ 0">
                    <Input
                      type="number"
                      min={0}
                      value={feeFixedCents}
                      onChange={(e) => setFeeFixedCents(e.target.value)}
                      className="input-sm"
                    />
                  </Field>
                )}
              </div>
              {editing &&
                (editing.type === 'BANK_TRANSFER' ||
                  editing.type === 'MANUAL_TRANSFER') && (
                  <div className="mt">
                    <div className="section-title" style={{ marginBottom: 8 }}>
                      <h3>Coordonnées bancaires</h3>
                      <span className="muted" style={{ fontSize: 12 }}>
                        Renseignez les coordonnées réelles de votre compte — elles
                        sont affichées au client lors du règlement. Tant que ces
                        informations sont absentes, le moyen reste « en attente
                        de configuration » et n’est pas proposé au checkout.
                      </span>
                    </div>
                    <div className="grid-form" style={{ gap: 12 }}>
                      {BANK_FIELDS.map((f) => (
                        <Field
                          key={f.key}
                          label={f.label}
                          hint={
                            f.key === 'iban'
                              ? 'IBAN, ou coordonnées bancaires complètes.'
                              : undefined
                          }
                        >
                          <Input
                            value={bank[f.key] ?? ''}
                            onChange={(e) =>
                              setBank((b) => ({ ...b, [f.key]: e.target.value }))
                            }
                            placeholder={f.placeholder}
                            className="input-sm"
                          />
                        </Field>
                      ))}
                    </div>
                    {!bankConfigComplete(bank) && (
                      <div className="alert warn" style={{ marginTop: 10 }}>
                        <b>Coordonnées incomplètes.</b> Saisissez au moins l’IBAN,
                        ou le bénéficiaire et la banque, pour pouvoir activer ce
                        moyen de paiement.
                      </div>
                    )}
                  </div>
                )}
              <Field
                label="Config d'affichage (JSON non secret)"
                hint="Coordonnées de virement, instructions… — les secrets (configEnc) ne sont jamais exposés."
                className="mt"
              >
                <textarea
                  className="input"
                  rows={6}
                  spellCheck={false}
                  value={configText}
                  onChange={(e) => setConfigText(e.target.value)}
                  style={{ fontFamily: 'ui-monospace, monospace', fontSize: 13 }}
                />
              </Field>
              <div className="row mt">
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? 'Enregistrement…' : 'Enregistrer'}
                </Button>
                <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={resetForm}>
                  Annuler
                </Button>
                {editing.hasConfigEnc && (
                  <span className="muted cell-sub">
                    Secrets de carte présents (configEnc) — jamais modifiables depuis cette page.
                  </span>
                )}
              </div>
            </form>
          </Panel>
        )}

        {!rows || rows.length === 0 ? (
          <EmptyState>Aucun moyen de paiement configuré.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Type</th>
                  <th>État</th>
                  <th>Actif</th>
                  <th>Ordre</th>
                  <th>Frais</th>
                  <th>Config</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td className="nowrap">{TYPE_LABEL[m.type] ?? m.type}</td>
                    <td className="nowrap">
                      {m.state ? (
                        <Badge tone={STATE_TONE[m.state] ?? 'gray'}>
                          {STATE_LABEL[m.state] ?? m.state}
                        </Badge>
                      ) : (
                        <span className="muted">—</span>
                      )}
                      {m.stateReason ? (
                        <div className="muted" style={{ fontSize: 12, maxWidth: 320 }}>
                          {m.stateReason}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <Badge tone={m.isActive ? 'green' : 'gray'}>{m.isActive ? 'Actif' : 'Inactif'}</Badge>
                    </td>
                    <td className="nowrap">{m.displayOrder}</td>
                    <td className="nowrap">
                      {feeSummary(m)}{' '}
                      <span className="muted">({FEE_TYPE_LABEL[m.feeType] ?? m.feeType})</span>
                    </td>
                    <td className="muted nowrap" title={JSON.stringify(m.config ?? {})}>
                      {m.config && Object.keys(m.config).length ? `${Object.keys(m.config).length} clé(s)` : '—'}
                      {m.hasConfigEnc ? ' + secrets' : ''}
                    </td>
                    <td className="nowrap" style={{ textAlign: 'right' }}>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={editingId === m.id || busy}
                        onClick={() => startEdit(m)}
                      >
                        Éditer
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
