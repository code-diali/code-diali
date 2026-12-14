import {
  DeploymentModuleCandidate,
  describeModuleAvailability,
  isAssociableDeploymentModule,
  isOperationalDeploymentModule,
  selectDefaultDeploymentModule,
} from './pack-module-selection';

/**
 * NON-RÉGRESSION de l'auto-sélection du module de déploiement d'un pack.
 *
 * Rappel de la provenance : la capacité API existe depuis `734d60d`, mais le
 * formulaire admin n'a jamais transmis `deploymentModuleId` ⇒ un pack créé
 * depuis le Manager restait sans module ⇒ Roadmap en alerte + provisioning
 * impossible. Ces tests verrouillent la RÈGLE retenue :
 *   - jamais de choix ARBITRAIRE quand plusieurs modules sont possibles ;
 *   - jamais de lien vers un module désactivé ou sans serveur Coolify ;
 *   - sélection automatique quand (et seulement quand) elle est non arbitraire.
 */

const serverOk = {
  id: 'srv-1',
  panelProvider: 'COOLIFY',
  apiBaseUrl: 'https://panel.example.test/api/v1',
  apiTokenEnc: 'enc:token',
};

function module(over: Partial<DeploymentModuleCandidate> = {}): DeploymentModuleCandidate {
  return {
    id: 'mod-a',
    name: 'Module A — projet partagé',
    code: 'A',
    kind: 'SHARED_PROJECT',
    isActive: true,
    server: serverOk,
    ...over,
  };
}

describe('selectDefaultDeploymentModule', () => {
  it('aucun module ⇒ aucun lien auto et un motif explicite', () => {
    const out = selectDefaultDeploymentModule([]);
    expect(out.moduleId).toBeNull();
    expect(out.auto).toBe(false);
    expect(out.associableCount).toBe(0);
    expect(out.modules).toHaveLength(0);
    expect(out.reason).toContain('Aucun module de déploiement');
  });

  it('expose TOUS les modules connus (y compris indisponibles) avec leur motif', () => {
    const out = selectDefaultDeploymentModule([
      module({ id: 'mod-a', code: 'A' }),
      module({ id: 'mod-z', code: 'Z', isActive: false }),
    ]);
    expect(out.modules).toHaveLength(2);
    const inactive = out.modules.find((m) => m.id === 'mod-z');
    expect(inactive?.associable).toBe(false);
    expect(inactive?.unavailableReason).toContain('désactivé');
  });

  it('un seul module opérationnel ⇒ sélection AUTOMATIQUE', () => {
    const out = selectDefaultDeploymentModule([module()]);
    expect(out.moduleId).toBe('mod-a');
    expect(out.auto).toBe(true);
    expect(out.operationalCount).toBe(1);
    expect(out.reason).toContain('automatiquement');
  });

  it('un seul module associable au serveur incomplet ⇒ sélection auto MAIS motif « incomplet »', () => {
    const out = selectDefaultDeploymentModule([
      module({ server: { ...serverOk, apiTokenEnc: null } }),
    ]);
    expect(out.moduleId).toBe('mod-a');
    expect(out.auto).toBe(true);
    expect(out.operationalCount).toBe(0);
    expect(out.associableCount).toBe(1);
    expect(out.reason).toContain('incomplet');
  });

  it('module désactivé ⇒ jamais auto-sélectionné', () => {
    const out = selectDefaultDeploymentModule([module({ isActive: false })]);
    expect(out.moduleId).toBeNull();
    expect(out.auto).toBe(false);
    expect(out.associableCount).toBe(0);
  });

  it('module sans serveur ⇒ jamais auto-sélectionné', () => {
    const out = selectDefaultDeploymentModule([module({ server: null })]);
    expect(out.moduleId).toBeNull();
    expect(out.associableCount).toBe(0);
    expect(out.reason).toContain('Aucun module de déploiement exploitable');
  });

  it('module sur un serveur NON Coolify ⇒ jamais auto-sélectionné', () => {
    const out = selectDefaultDeploymentModule([
      module({ server: { ...serverOk, panelProvider: 'NONE' } }),
    ]);
    expect(out.moduleId).toBeNull();
    expect(out.associableCount).toBe(0);
  });


  it('DEUX modules opérationnels ⇒ AUCUN choix arbitraire (choix explicite exigé)', () => {
    const out = selectDefaultDeploymentModule([
      module({ id: 'mod-a', code: 'A' }),
      module({ id: 'mod-b', code: 'B', name: 'Module B — projet client', kind: 'PER_CLIENT_PROJECT' }),
    ]);
    expect(out.moduleId).toBeNull();
    expect(out.auto).toBe(false);
    expect(out.operationalCount).toBe(2);
    expect(out.reason).toContain('choisissez explicitement');
  });

  it('un module opérationnel + un module non opérationnel ⇒ sélection du SEUL opérationnel', () => {
    const out = selectDefaultDeploymentModule([
      module({ id: 'mod-a', code: 'A' }),
      module({ id: 'mod-b', code: 'B', server: { ...serverOk, apiBaseUrl: null } }),
    ]);
    expect(out.moduleId).toBe('mod-a');
    expect(out.auto).toBe(true);
    expect(out.associableCount).toBe(2);
    expect(out.operationalCount).toBe(1);
  });

  it('deux modules associables mais aucun opérationnel ⇒ choix explicite exigé', () => {
    const out = selectDefaultDeploymentModule([
      module({ id: 'mod-a', code: 'A', server: { ...serverOk, apiTokenEnc: null } }),
      module({ id: 'mod-b', code: 'B', server: { ...serverOk, apiBaseUrl: null } }),
    ]);
    expect(out.moduleId).toBeNull();
    expect(out.auto).toBe(false);
    expect(out.associableCount).toBe(2);
    expect(out.operationalCount).toBe(0);
  });

  it('résultat DÉTERMINISTE : l’ordre d’entrée ne change rien', () => {
    const a = module({ id: 'mod-a', code: 'A' });
    const b = module({ id: 'mod-b', code: 'B', name: 'Module B', kind: 'PER_CLIENT_PROJECT' });
    const first = selectDefaultDeploymentModule([a, b]);
    const second = selectDefaultDeploymentModule([b, a]);
    expect(second.associable.map((m) => m.code)).toEqual(first.associable.map((m) => m.code));
    expect(second.moduleId).toBe(first.moduleId);
  });
});

describe('isAssociableDeploymentModule / isOperationalDeploymentModule', () => {
  it('actif + Coolify complet ⇒ associable ET opérationnel', () => {
    expect(isAssociableDeploymentModule(module())).toBe(true);
    expect(isOperationalDeploymentModule(module())).toBe(true);
  });

  it('actif + Dokploy complet ⇒ associable ET opérationnel', () => {
    const m = module({ server: { ...serverOk, panelProvider: 'DOKPLOY' } });
    expect(isAssociableDeploymentModule(m)).toBe(true);
    expect(isOperationalDeploymentModule(m)).toBe(true);
    expect(describeModuleAvailability(m)).toBe('');
  });

  it('serveur Hestia (pas de moteur d’apps) ⇒ ni associable ni opérationnel', () => {
    const m = module({ server: { ...serverOk, panelProvider: 'HESTIA' } });
    expect(isAssociableDeploymentModule(m)).toBe(false);
    expect(isOperationalDeploymentModule(m)).toBe(false);
  });

  it('serveur sans jeton ⇒ associable mais NON opérationnel', () => {
    const m = module({ server: { ...serverOk, apiTokenEnc: null } });
    expect(isAssociableDeploymentModule(m)).toBe(true);
    expect(isOperationalDeploymentModule(m)).toBe(false);
  });

  it('désactivé ⇒ ni associable ni opérationnel', () => {
    const m = module({ isActive: false });
    expect(isAssociableDeploymentModule(m)).toBe(false);
    expect(isOperationalDeploymentModule(m)).toBe(false);
  });
});

describe('describeModuleAvailability', () => {
  it('module opérationnel ⇒ aucun motif', () => {
    expect(describeModuleAvailability(module())).toBe('');
  });

  it('module désactivé ⇒ motif explicite', () => {
    expect(describeModuleAvailability(module({ isActive: false }))).toContain('désactivé');
  });

  it('serveur sans moteur de déploiement ⇒ motif explicite', () => {
    expect(
      describeModuleAvailability(module({ server: { ...serverOk, panelProvider: 'NONE' } })),
    ).toContain('non compatible');
  });
});
