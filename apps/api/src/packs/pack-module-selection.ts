/**
 * Règle de SÉLECTION du module de déploiement d'un pack (source de vérité).
 *
 * PROVENANCE : la CAPACITÉ de lier un pack à un module existe côté API depuis
 * Phase 13 (4) — commit `734d60d` (« modules de déploiement admin + liaison
 * pack ») : `CreatePackDto.deploymentModuleId` + `PacksService` l'écrivent en
 * base. MAIS le formulaire d'administration (`apps/web/src/app/manager/packs/
 * page.tsx`) n'a JAMAIS transmis ce champ (vérifié : `git log --all -S
 * 'deploymentModuleId'` ne renvoie que `734d60d`, côté API ; le blob web de ce
 * commit ne contient pas le champ et la page n'a plus été modifiée ensuite).
 * Conséquence : un pack créé depuis le Manager avait `deploymentModuleId = NULL`
 * ⇒ chaîne PACK → MODULE → SERVEUR rompue ⇒ Roadmap en alerte et provisioning
 * impossible (garde B0 de `provisioning.service.ts`).
 *
 * D'où ce module PUR : la règle d'auto-sélection est calculée par le SERVEUR
 * (jamais par le navigateur), déterministe, testable sans base, et identique à
 * celle que l'interface consomme.
 *
 * RÈGLE (déduite du modèle de données et des règles de compatibilité
 * existantes — `catalog-linkage.ts` et la garde B0 du provisioning) :
 *
 *  ① un module est « ASSOCIABLE » s'il est ACTIF et rattaché à un serveur
 *     Coolify ;
 *  ② un module est « OPÉRATIONNEL » s'il est ASSOCIABLE et que son serveur
 *     dispose d'une `apiBaseUrl` ET d'un jeton API (`apiTokenEnc`) — c'est
 *     exactement la chaîne que `catalog-linkage.ts` déclare « broken » sinon ;
 *  ③ AUTO-SÉLECTION (uniquement si elle est NON ARBITRAIRE) :
 *     - 1 module OPÉRATIONNEL            → il est sélectionné automatiquement ;
 *     - 0 module opérationnel mais
 *       exactement 1 ASSOCIABLE          → il est sélectionné automatiquement
 *                                         (seule méthode de déploiement
 *                                         possible ; l'UI signale que le
 *                                         serveur reste incomplet) ;
 *     - 0 module associable               → aucun lien (le pack reste libre) ;
 *     - 2 modules opérationnels ou plus   → AUCUN choix automatique : la
 *                                         sélection EXIGE un arbitrage humain
 *                                         (jamais de module incompatible
 *                                         désigné au hasard).
 *
 * Le tri est déterministe (code, puis id) : deux exécutions sur le même
 * catalogue donnent le même résultat.
 */

import { isDeploymentPanelProvider } from '../servers/panel-provider';

export interface DeploymentModuleServerSnapshot {
  id?: string | null;
  panelProvider?: string | null;
  apiBaseUrl?: string | null;
  apiTokenEnc?: string | null;
}

/** Instantané minimal d'un module (projection de la relation Prisma). */
export interface DeploymentModuleCandidate {
  id: string;
  name: string;
  code: string;
  kind: string;
  isActive: boolean;
  server?: DeploymentModuleServerSnapshot | null;
}

/** Module proposé à l'admin dans le sélecteur du pack. */
export interface DeploymentModuleOption {
  id: string;
  code: string;
  name: string;
  kind: string;
  /** true = association possible (module actif + serveur d'hébergement compatible). */
  associable: boolean;
  /** true = chaîne complète (serveur compatible + URL + jeton). */
  operational: boolean;
  /** Raison de l'indisponibilité (vide si associable). */
  unavailableReason: string;
}

export interface DeploymentModuleSelection {
  /** Module retenu automatiquement (null ⇒ choix explicite ou aucun module). */
  moduleId: string | null;
  /** true quand `moduleId` a été choisi AUTOMATIQUEMENT (pas par l'admin). */
  auto: boolean;
  /** TOUS les modules connus (triés code puis id) + leur disponibilité. */
  modules: DeploymentModuleOption[];
  /** Modules ASSOCIABLES (triés code puis id). */
  associable: DeploymentModuleOption[];
  /** Modules OPÉRATIONNELS (triés code puis id). */
  operational: DeploymentModuleOption[];
  /** Nombre de modules associables. */
  associableCount: number;
  /** Nombre de modules opérationnels. */
  operationalCount: number;
  /** Motif lisible — affiché tel quel dans l'interface. */
  reason: string;
}


/** Le serveur du module est-il un moteur d'hébergement exploitable ? */
function hasCoolifyServer(server: DeploymentModuleServerSnapshot | null | undefined): boolean {
  return !!server && isDeploymentPanelProvider(server.panelProvider);
}

/** Le serveur dispose-t-il de l'URL d'API ET du jeton (chaîne complète) ? */
function hasUsableCredentials(server: DeploymentModuleServerSnapshot | null | undefined): boolean {
  return (
    !!server &&
    typeof server.apiBaseUrl === 'string' &&
    server.apiBaseUrl.trim() !== '' &&
    typeof server.apiTokenEnc === 'string' &&
    server.apiTokenEnc.trim() !== ''
  );
}

/** Un module est ASSOCIABLE : actif + serveur Coolify. */
export function isAssociableDeploymentModule(module: DeploymentModuleCandidate): boolean {
  return module.isActive === true && hasCoolifyServer(module.server);
}

/** Un module est OPÉRATIONNEL : associable + serveur complet (URL + jeton). */
export function isOperationalDeploymentModule(module: DeploymentModuleCandidate): boolean {
  return isAssociableDeploymentModule(module) && hasUsableCredentials(module.server);
}

/** Motif d'indisponibilité d'un module (pour l'affichage dans le sélecteur). */
export function describeModuleAvailability(module: DeploymentModuleCandidate): string {
  if (module.isActive !== true) return 'Module désactivé.';
  if (!module.server) return 'Aucun serveur associé.';
  if (!isDeploymentPanelProvider(module.server.panelProvider)) {
    return `Serveur non compatible (${module.server.panelProvider ?? 'inconnu'}).`;
  }
  if (typeof module.server.apiBaseUrl !== 'string' || module.server.apiBaseUrl.trim() === '') {
    return 'Serveur d’hébergement sans URL d’API.';
  }
  if (typeof module.server.apiTokenEnc !== 'string' || module.server.apiTokenEnc.trim() === '') {
    return 'Serveur d’hébergement sans jeton API.';
  }
  return '';
}

/** Tri déterministe : code (A, B, C…) puis id. */
function byCodeThenId(a: DeploymentModuleCandidate, b: DeploymentModuleCandidate): number {
  const code = String(a.code ?? '').localeCompare(String(b.code ?? ''), 'en', { sensitivity: 'base' });
  if (code !== 0) return code;
  return String(a.id ?? '').localeCompare(String(b.id ?? ''), 'en', { sensitivity: 'base' });
}

function toOption(module: DeploymentModuleCandidate): DeploymentModuleOption {
  const associable = isAssociableDeploymentModule(module);
  const operational = isOperationalDeploymentModule(module);
  return {
    id: module.id,
    code: module.code,
    name: module.name,
    kind: module.kind,
    associable,
    operational,
    unavailableReason: associable ? '' : describeModuleAvailability(module),
  };
}

/**
 * Calcule l'auto-sélection du module de déploiement d'un pack.
 *
 * Fonction PURE : mêmes entrées ⇒ même sortie (aucun accès base/réseau).
 */
export function selectDefaultDeploymentModule(
  modules: readonly DeploymentModuleCandidate[],
): DeploymentModuleSelection {
  const ordered = [...(modules ?? [])].sort(byCodeThenId);
  const options = ordered.map(toOption);
  const associable = options.filter((o) => o.associable);
  const operational = options.filter((o) => o.operational);

  const base = {
    modules: options,
    associable,
    operational,
    associableCount: associable.length,
    operationalCount: operational.length,
  };

  if (ordered.length === 0) {
    return {
      ...base,
      moduleId: null,
      auto: false,
      reason:
        'Aucun module de déploiement : créez d’abord un module (A/B) puis revenez lier le pack.',
    };
  }

  if (operational.length === 1) {
    const chosen = operational[0];
    return {
      ...base,
      moduleId: chosen.id,
      auto: true,
      reason: `Module « ${chosen.name} » (${chosen.code}) sélectionné automatiquement : c’est le seul module de déploiement opérationnel.`,
    };
  }

  if (operational.length === 0 && associable.length === 1) {
    const chosen = associable[0];
    return {
      ...base,
      moduleId: chosen.id,
      auto: true,
      reason: `Module « ${chosen.name} » (${chosen.code}) sélectionné automatiquement : seule méthode de déploiement disponible, mais son serveur d'hébergement est incomplet (URL d’API ou jeton manquant).`,
    };
  }

  if (operational.length > 1) {
    return {
      ...base,
      moduleId: null,
      auto: false,
      reason: `${operational.length} modules de déploiement opérationnels (${operational
        .map((o) => o.code)
        .join(', ')}) : choisissez explicitement le module de ce pack (aucun choix automatique arbitraire).`,
    };
  }

  return {
    ...base,
    moduleId: null,
    auto: false,
    reason:
      associable.length === 0
        ? 'Aucun module de déploiement exploitable (module actif + serveur d’hébergement complet requis) : la liaison reste à configurer dans « Configuration de déploiement ».'
        : `${associable.length} modules de déploiement disponibles mais aucun serveur d’hébergement complet : choisissez explicitement le module de ce pack.`,
  };
}
