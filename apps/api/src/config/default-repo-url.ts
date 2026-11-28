/**
 * URL du dépôt de démarrage (« guide ») — résolue EXCLUSIVEMENT par
 * l'environnement.
 *
 * Règles (phase corrective post-centralisation) :
 *  - AUCUNE valeur par défaut n'est imposée par le code : le produit accepte
 *    N'IMPORTE QUELLE URL de guide ;
 *  - `DEFAULT_REPO_URL` absente, vide ou composée d'espaces ⇒ chaîne vide
 *    (« non configuré ») : les appelants OMETTENT alors le champ `repoUrl`
 *    au lieu d'inventer un dépôt ;
 *  - la valeur fournie est nettoyée (espaces de bord) mais jamais réécrite :
 *    aucune normalisation d'URL, aucun dépôt de remplacement imposé.
 *
 * Fonction PURE (pas d'E/S, pas d'horloge, pas de réseau) : testable isolément.
 */
export function resolveDefaultRepoUrl(
  env: { DEFAULT_REPO_URL?: string | null | undefined } = process.env,
): string {
  const raw = typeof env.DEFAULT_REPO_URL === 'string' ? env.DEFAULT_REPO_URL : '';
  return raw.trim();
}
