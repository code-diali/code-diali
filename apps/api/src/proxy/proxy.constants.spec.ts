import {
  DEFAULT_INTERNAL_PORT,
  INTERNAL_PORT_BOUNDS,
  PROXY_STATE_FILES,
  RESERVED_INTERNAL_PORTS,
  resolveInstallMode,
  validateInternalPort,
} from './proxy.constants';

describe('proxy.constants — détection de mode (marqueur positif)', () => {
  it('standalone exige env ET marqueur concordants', () => {
    const res = resolveInstallMode({
      envMode: 'standalone',
      markerContent: 'standalone\n',
    });
    expect(res.mode).toBe('standalone');
    expect(res.standalone).toBe(true);
    expect(res.reason).toBe('standalone_confirmed');
  });

  it('défaut SÛR : variable absente ⇒ managed (jamais d’inférence)', () => {
    const res = resolveInstallMode({ envMode: undefined, markerContent: 'standalone' });
    expect(res.mode).toBe('managed');
    expect(res.reason).toBe('install_mode_absent');
  });

  it('variable inconnue ⇒ managed', () => {
    const res = resolveInstallMode({ envMode: 'autonomous', markerContent: 'standalone' });
    expect(res.mode).toBe('managed');
    expect(res.reason).toBe('install_mode_unknown');
  });

  it('managed/coolify explicite ⇒ managed', () => {
    expect(resolveInstallMode({ envMode: 'managed', markerContent: '' }).reason).toBe(
      'install_mode_managed',
    );
    expect(resolveInstallMode({ envMode: 'coolify', markerContent: '' }).reason).toBe(
      'install_mode_managed',
    );
  });

  it('marqueur absent ⇒ managed (env seule ne suffit pas)', () => {
    const res = resolveInstallMode({ envMode: 'standalone', markerContent: null });
    expect(res.mode).toBe('managed');
    expect(res.reason).toBe('marker_absent');
  });

  it('marqueur différent ⇒ managed', () => {
    const res = resolveInstallMode({ envMode: 'standalone', markerContent: 'managed' });
    expect(res.mode).toBe('managed');
    expect(res.reason).toBe('marker_mismatch');
  });
});

describe('proxy.constants — validation du port interne', () => {
  it('accepte un port dans les bornes', () => {
    expect(validateInternalPort(DEFAULT_INTERNAL_PORT)).toEqual([]);
    expect(validateInternalPort(INTERNAL_PORT_BOUNDS.min)).toEqual([]);
    expect(validateInternalPort(INTERNAL_PORT_BOUNDS.max)).toEqual([]);
  });

  it('refuse les ports hors bornes', () => {
    expect(validateInternalPort(80).length).toBeGreaterThan(0);
    expect(validateInternalPort(1023).length).toBeGreaterThan(0);
    expect(validateInternalPort(65536).length).toBeGreaterThan(0);
  });

  it('refuse les ports réservés par la stack', () => {
    for (const port of RESERVED_INTERNAL_PORTS) {
      expect(validateInternalPort(port).length).toBeGreaterThan(0);
    }
  });

  it('refuse un non-entier', () => {
    expect(validateInternalPort(3443.5).length).toBeGreaterThan(0);
  });
});

describe('proxy.constants — contrat de transport', () => {
  it('noms de fichiers stables (contrat API ↔ conteneurs)', () => {
    expect(PROXY_STATE_FILES.request).toBe('internal-port.request');
    expect(PROXY_STATE_FILES.active).toBe('internal-port.active');
    expect(PROXY_STATE_FILES.applied).toBe('internal-port.applied');
    expect(PROXY_STATE_FILES.error).toBe('internal-port.error');
  });
});
