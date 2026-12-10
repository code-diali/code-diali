'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { createDirtyModel, type DirtyModel } from '@/lib/form-dirty';

/**
 * Hook d'adaptation React du modèle « modifications non enregistrées ».
 *
 * Il encapsule le modèle pur (`lib/form-dirty.ts`) :
 *  - `dirty` = l'état courant diffère de la RÉFÉRENCE (valeurs initiales
 *    chargées) ;
 *  - `markSaved()` n'est appelé qu'APRÈS un enregistrement RÉUSSI → l'onglet
 *    redevient propre ;
 *  - un échec d'enregistrement ne touche PAS la référence → les modifications
 *    restent signalées ;
 *  - `hydrate(values)` remplace la référence quand les données arrivent
 *    (chargement asynchrone) : aucun faux avertissement à l'ouverture.
 *
 * La comparaison porte sur un OBJET DE VALEURS (snapshot) et non sur des
 * champs dispersés : les champs imbriqués, les listes et les valeurs nulles
 * sont donc traités uniformlyément.
 */
export interface UseFormDirtyResult<T> {
  /** Vrai si l'utilisateur a modifié quelque chose depuis le dernier succès. */
  dirty: boolean;
  /** Marque l'état courant comme enregistré (baseline = état courant). */
  markSaved: () => void;
  /** Signale un échec d'enregistrement : les modifications restent signalées. */
  markFailed: () => void;
  /** Remplace la référence (hydratation des données chargées). */
  hydrate: (values: T) => void;
}

export function useFormDirty<T extends Record<string, unknown>>(
  current: T,
): UseFormDirtyResult<T> {
  const modelRef = useRef<DirtyModel<T> | null>(null);
  if (modelRef.current === null) {
    modelRef.current = createDirtyModel<T>(current);
  }
  const model = modelRef.current;

  // L'état courant du modèle est synchronisé à chaque rendu : le modèle pur
  // reste ainsi l'unique source de vérité de la comparaison.
  model.setCurrent(current);

  // Compteur incrémenté quand la RÉFÉRENCE change (markSaved / hydrate) :
  // il force le recalcul de `dirty` sans dépendre de l'identité de `current`.
  const [baselineVersion, setBaselineVersion] = useState(0);

  const dirty = useMemo(() => {
    // `baselineVersion` n'est pas lu directement : il force le recalcul quand
    // la référence a changé (markSaved / hydrate).
    void baselineVersion;
    return model.isDirty();
  }, [model, current, baselineVersion]);

  const markSaved = useCallback(() => {
    // Enregistrement RÉUSSI : la référence devient l'état courant.
    model.markSaved();
    setBaselineVersion((v) => v + 1);
  }, [model]);

  const markFailed = useCallback(() => {
    // ÉCHEC : la référence est volontairement conservée → les modifications
    // restent signalées à l'utilisateur.
    model.markFailed();
    setBaselineVersion((v) => v + 1);
  }, [model]);

  const hydrate = useCallback(
    (values: T) => {
      // Données chargées : la référence devient la valeur chargée → aucune
      // modification signalée (aucun faux avertissement).
      model.setBaseline(values);
      model.setCurrent(values);
      setBaselineVersion((v) => v + 1);
    },
    [model],
  );

  return { dirty, markSaved, markFailed, hydrate };
}
