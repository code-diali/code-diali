/**
 * Logique PURE du formulaire « pack ↔ module de déploiement ».
 *
 * PROVENANCE : la capacité de lier un pack à un module existe côté API depuis
 * Phase 13 (4) — commit `734d60d` — mais le formulaire d'administration
 * n'a JAMAIS transmis `deploymentModuleId` (le champ n'apparaît ni dans
 * `EMPTY`, ni dans `startEdit`, ni dans le payload de `handleSave`). Un pack
 * créé depuis le Manager restait donc sans module : la chaîne
 * PACK → MODULE → SERVEUR était rompue (Roadmap en alerte réelle, provisioning
 * refusé par la garde B0).
 *
 * Ce module est PUR (aucun React, aucune E/S) pour être testable avec le même
 * harnais que `scripts/readiness-tests.mjs` (transpilation TS + `node:assert`).
 * La RÈGLE d'auto-sélection, elle, est calculée par l'API
 * (`GET /api/packs/deployment-module-default`) : l'interface ne fait que
 * REFLETER ce verdict et permettre à l'admin de le corriger.
 */

/** Module tel que connu par l'interface (projection de l'API). */
export interface PackModuleLike {
  id: string;
  name: string;
  code: string;
  kind: string;
  isActive: boolean;
  server?: {
    id?: string | null;
    name?: string | null;
    hostname?: string | null;
    panelProvider?: string | null;
  } | null;
}

/** Verdict serveur de la règle d'auto-sélection. */
export interface PackModuleSelectionLike {
  moduleId: string | null;
  auto: boolean;
  modules?: {
    id: string;
    code: string;
    name: string;
    kind: string;
    associable: boolean;
    operational: boolean;
    unavailableReason: string;
  }[];
  reason: string;
}

/** Option du sélecteur « module de déploiement ». */
export interface PackModuleOptionView {
  id: string;
  label: string;
  /** false ⇒ option non sélectionnable (module indisponible). */
  selectable: boolean;
  /** Motif affiché sous le sélecteur (indisponibilité / auto-sélection). */
  hint: string;
}

/** Étiquette courte du type de module (A = projet partagé, B = projet client). */
export function moduleKindLabel(kind?: string): string {
  return kind === 'PER_CLIENT_PROJECT' ? 'B · projet client dédié' : 'A · projet partagé';
}

/**
 * Un module est-il utilisable côté interface (actif + serveur EXHÉBITANT un
 * moteur de déploiement) ?
 *
 * Les moteurs de déploiement sont COOLIFY et DOKPLOY (HESTIA est un panneau
 * SSH sans moteur d'apps, NONE n'est pas de moteur). La liste doit rester
 * alignée avec la source de vérité API (`DEPLOYMENT_PANEL_PROVIDERS`).
 */
export function isModuleUsableLocally(module: PackModuleLike): boolean {
  const provider = module.server?.panelProvider;
  return module.isActive === true && (provider === 'COOLIFY' || provider === 'DOKPLOY');
}

/**
 * Options du sélecteur de module.
 *
 * Source de vérité : le verdict de l'API (`selection.modules` — disponibilité
 * calculée côté serveur). Repli : si l'endpoint n'a pas répondu, la même règle
 * est appliquée localement (module actif + serveur d’hébergement) pour que le
 * formulaire reste utilisable — la SAUVEGARDE reste, elle, côté API.
 */
export function buildPackModuleOptions(
  modules: readonly PackModuleLike[],
  selection: PackModuleSelectionLike | null,
  currentModuleId?: string | null,
): PackModuleOptionView[] {
  const availability = new Map<string, { selectable: boolean; hint: string }>();
  for (const m of selection?.modules ?? []) {
    availability.set(m.id, {
      selectable: m.associable,
      hint: m.associable ? '' : m.unavailableReason,
    });
  }

  return modules.map((m) => {
    const known = availability.get(m.id);
    const isCurrent = !!currentModuleId && currentModuleId === m.id;
    // Le module DÉJÀ lié au pack reste sélectionnable même s'il est devenu
    // indisponible (désactivé, serveur retiré) : la relation n'est jamais
    // perdue par un simple enregistrement d'un autre champ.
    const selectable = isCurrent ? true : known ? known.selectable : isModuleUsableLocally(m);
    const hint = isCurrent
      ? 'Association actuelle du pack (conservée).'
      : known
        ? known.hint
        : selectable
          ? ''
          : m.isActive !== true
            ? 'Module désactivé.'
            : 'Aucun serveur d’hébergement rattaché.';
    const server = m.server?.name || m.server?.hostname;
    const label = `${m.code} · ${m.name} — ${moduleKindLabel(m.kind)}${
      server ? ` (${server})` : ''
    }`;
    return { id: m.id, label, selectable, hint };
  });
}

/**
 * Module initial du formulaire.
 *
 * - en ÉDITION : la valeur PERSISTÉE du pack (jamais perdue) ;
 * - en CRÉATION : le module proposé par l'API (auto-sélection) ;
 * - sinon : aucun module (l'admin choisit — aucun module arbitraire n'est
 *   imposé quand la règle serveur ne peut pas trancher).
 */
export function resolveInitialModuleId(
  current: string,
  selection: PackModuleSelectionLike | null,
  modules: readonly PackModuleLike[],
): string {
  if (current) return current;
  const suggested = selection?.moduleId ?? null;
  if (suggested && modules.some((m) => m.id === suggested)) return suggested;
  return '';
}

/**
 * Message affiché sous le sélecteur : ce que le serveur a décidé et ce que
 * l'admin peut en faire.
 */
export function describeModuleSelection(
  selection: PackModuleSelectionLike | null,
): string {
  if (!selection) return '';
  if (selection.auto && selection.moduleId) {
    return `${selection.reason} Vous pouvez choisir un autre module ou le retirer.`;
  }
  return selection.reason;
}
