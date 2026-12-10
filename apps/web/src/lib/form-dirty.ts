/**
 * « Modifications non enregistrées » — MODÈLE PUR (testable sans React).
 *
 * POURQUOI UN MODÈLE À PART : le faux avertissement « Modifications non
 * enregistrées » venait de trois défauts distincts :
 *
 *  1. la comparaison se faisait contre la PROP `product` (rechargée par le
 *     parent après chaque enregistrement) et non contre les valeurs
 *     INITIALES chargées → l'onglet pouvait rester « sale » même après un
 *     enregistrement réussi ;
 *  2. certaines comparaisons mélangeaient des représentations différentes de la
 *     MÊME valeur (chaîne `'0'` vs chaîne vide pour un prix nul) → un écart
 *     imaginaire signalait une modification dès l'ouverture ;
 *  3. un onglet démonté (changement d'onglet) laissait son drapeau « sale »
 *     dans le parent → l'avertissement global restait affiché à tort.
 *
 * Le modèle ci-dessous fixe les trois points :
 *  - une BASELINE (copie des valeurs chargées) sert de référence unique ;
 *  - `deepEqual` compare des structures imbriquées, listes et `null`
 *    correctement ;
 *  - `markSaved()` ne remet la baseline à jour qu'APRÈS un enregistrement
 *    RÉUSSI ; un échec (`markFailed()`) conserve les modifications.
 *
 * Module SANS React et sans I/O (le hook d'adaptation vit dans
 * `use-form-dirty.ts`) : il se teste avec `node:assert`
 * (cf. `apps/web/scripts/form-dirty-tests.mjs`).
 */


/** Compare deux valeurs structures (objets imbriqués, listes, `null`). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  // `null` et `undefined` sont DISTINCTS (une valeur absente ≠ une valeur
  // nulle) : les traiter comme égaux masquerait une modification réelle.
  if (a === null || b === null || a === undefined || b === undefined) {
    return false;
  }
  if (typeof a !== 'object' || typeof b !== 'object') {
    // NaN === NaN est faux en JS : on le traite comme égal (même saisie).
    return Number.isNaN(a) && Number.isNaN(b);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const aKeys = Object.keys(ao);
  const bKeys = Object.keys(bo);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(bo, key)) return false;
    if (!deepEqual(ao[key], bo[key])) return false;
  }
  return true;
}

/** Modèle d'état « modifié » d'un formulaire. */
export interface DirtyModel<T> {
  /** Valeurs de référence (copie des valeurs INITIALES chargées). */
  getBaseline(): T;
  /** Valeurs courantes du formulaire. */
  getCurrent(): T;
  /** Vrai si les valeurs courantes diffèrent de la référence. */
  isDirty(): boolean;
  /** Remplace les valeurs courantes (à chaque saisie). */
  setCurrent(next: T): void;
  /**
   * Remplace la RÉFÉRENCE — utilisé à l'hydratation : lorsque les données
   * arrivent (chargement asynchrone), la référence devient la valeur
   * chargée, ce qui NE signale aucune modification.
   */
  setBaseline(next: T): void;
  /** Enregistrement RÉUSSI : la référence devient la valeur courante. */
  markSaved(): void;
  /** Enregistrement ÉCHOUÉ : la référence est conservée (modifs toujours signalées). */
  markFailed(): void;
}

/** Crée le modèle d'état « modifié » d'un formulaire. */
export function createDirtyModel<T>(initial: T): DirtyModel<T> {
  let baseline = initial;
  let current = initial;
  return {
    getBaseline: () => baseline,
    getCurrent: () => current,
    isDirty: () => !deepEqual(baseline, current),
    setCurrent: (next: T) => {
      current = next;
    },
    setBaseline: (next: T) => {
      baseline = next;
    },
    markSaved: () => {
      baseline = current;
    },
    markFailed: () => {
      /* la référence est volontairement inchangée */
    },
  };
}

/** Registre des onglets « sales » (état INDEPENDANT par onglet). */
export interface DirtyRegistry {
  /** Signale l'état d'un onglet. */
  set(key: string, dirty: boolean): void;
  /** État d'un onglet (false par défaut). */
  get(key: string): boolean;
  /** Clés des onglets actuellement « sales ». */
  dirtyKeys(): string[];
  /** Vrai si au moins un onglet est « sale ». */
  hasDirty(): boolean;
  /** Oublie un onglet (démonté) : son drapeau ne peut plus bloquer la navigation. */
  forget(key: string): void;
}

/** Crée le registre des onglets « sales ». */
export function createDirtyRegistry(): DirtyRegistry {
  const state = new Map<string, boolean>();
  return {
    set: (key: string, dirty: boolean) => {
      if (dirty) state.set(key, true);
      else state.delete(key);
    },
    get: (key: string) => state.get(key) === true,
    dirtyKeys: () => Array.from(state.keys()),
    hasDirty: () => state.size > 0,
    forget: (key: string) => {
      state.delete(key);
    },
  };
}
