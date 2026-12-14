/**
 * Catalogue des FOURNISSEURS DE PANNEAU « moteur de déploiement » (les seuls
 * panels capables de porter une application : Coolify, Dokploy).
 *
 * RÔLE : ce module est la source de vérité UNIQUE pour savoir si un
 * `Server.panelProvider` peut porter un déploiement. Toutes les gardes
 * applicatives (catalog-linkage, packs, checkout, provisioning, deployments)
 * s'appuient sur `isDeploymentPanelProvider` — plus de comparaison en dur à
 * `'COOLIFY'`, qui aurait exclu Dokploy du parcours.
 *
 * Le nom du provider est une donnée d'ADMINISTRATION (l'admin choisit son
 * moteur dans l'interface). Il ne doit JAMAIS être renvoyé au client final :
 * d'où `sanitizePanelErrorMessage`, appliqué à la frontière client.
 */

/** Les providers qui savent déployer une application (ordre d'affichage admin). */
export const DEPLOYMENT_PANEL_PROVIDERS = ['COOLIFY', 'DOKPLOY'] as const;

/** Type fermé des providers de déploiement. */
export type DeploymentPanelProvider = (typeof DEPLOYMENT_PANEL_PROVIDERS)[number];

/** Tous les providers de panneau connus (déploiement ou non). */
export const PANEL_PROVIDERS = ['HESTIA', 'COOLIFY', 'DOKPLOY'] as const;

/**
 * Le provider peut-il porter un déploiement ?
 * `NONE` (aucun panneau), `HESTIA` (SSH, pas de moteur d'apps) et toute valeur
 * inconnue sont exclus — jamais de repli silencieux.
 */
export function isDeploymentPanelProvider(value: unknown): value is DeploymentPanelProvider {
  return (
    typeof value === 'string' &&
    (DEPLOYMENT_PANEL_PROVIDERS as readonly string[]).includes(value)
  );
}

/**
 * Neutralise le nom d'un fournisseur dans un message destiné au client.
 *
 * Les transports parlent de leur moteur dans leurs messages d'erreur (utile
 * pour l'administrateur, qui doit savoir quel panneau a refusé). Mais ces
 * messages remontent parfois en HTTP 4xx/5xx : le client final ne doit jamais
 * apprendre quel moteur d'hébergement il utilise. On remplace donc le nom par
 * un terme générique, sans toucher au reste du message (statut HTTP, cause).
 */
export function sanitizePanelErrorMessage(message: string): string {
  let out = String(message ?? '');
  for (const name of ['Coolify', 'Dokploy', 'Hestia']) {
    out = out.replace(new RegExp(name, 'gi'), 'Panneau');
  }
  return out;
}
