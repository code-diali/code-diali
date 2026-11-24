import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { promises as dns } from 'dns';
import { CustomDomainService } from './custom-domain.service';

// GO P2-B — service du DOMAINE PERSONNALISÉ : réservation (unicité croisée),
// preuve de POSSESSION par ENREGISTREMENT A (résolution vers l'IP publique du
// serveur d'hébergement) et preuve PUBLIQUE (HTTP/HTTPS non vide), puis
// transition de domaine sans perte de données.
//
// Plus AUCUN challenge TXT, AUCUN HMAC, AUCUN secret serveur : la possession
// se prouve par le pointage DNS du client. Aucun réseau réel (DNS et HTTP
// mockés), aucune base réelle (Prisma mocké), aucun panneau réel (transport
// mocké), aucune clé de chiffrement réelle (Crypto mocké).

jest.mock('dns', () => ({
  promises: { resolve4: jest.fn() },
}));

const resolve4 = dns.resolve4 as unknown as jest.Mock;

type PrismaMock = {
  domain: { findMany: jest.Mock };
  order: { findFirst: jest.Mock; findUnique: jest.Mock; update: jest.Mock };
  deployment: { findFirst: jest.Mock; update: jest.Mock };
  clientSubdomain: { findFirst: jest.Mock };
};

/** Serveur d'hébergement factice (IP publique + panneau Coolify). */
const SERVER = {
  id: 'srv1',
  hostname: 'srv.exemple.com',
  ipAddress: '203.0.113.10',
  panelProvider: 'COOLIFY',
  apiBaseUrl: 'https://panel.exemple.com/api/v1',
  apiTokenEnc: 'tok-chiffre',
  // « 0 » = serveur DU PANNEAU : son IP n'est jamais une cible d'enregistrement A.
  coolifyServerUuid: '0',
  strictTls: true,
};

/** Déploiement factice (application Coolify déjà créée). */
const DEPLOYMENT = {
  id: 'dep1',
  fqdn: 'mon-site.fr',
  coolifyUuid: 'app1',
  server: SERVER,
};

function makeService(opts?: {
  order?: Record<string, unknown> | null;
  probe?: jest.Mock;
  servers?: Array<{ uuid: string; ip: string }>;
  setAppDomains?: jest.Mock;
  deployApp?: jest.Mock;
}) {
  const prisma: PrismaMock = {
    domain: { findMany: jest.fn().mockResolvedValue([]) },
    order: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(opts?.order ?? null),
      update: jest.fn().mockResolvedValue({ id: 'ord1' }),
    },
    deployment: {
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ id: 'dep1' }),
    },
    clientSubdomain: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const http = {
    probe:
      opts?.probe ??
      jest
        .fn()
        .mockResolvedValue({ ok: false, status: null, bytes: 0, contentType: null, scheme: 'https' }),
  };
  const crypto = { decrypt: jest.fn().mockReturnValue('tok-en-clair') };
  const transport = {
    setAppDomains: opts?.setAppDomains ?? jest.fn().mockResolvedValue(undefined),
    deployApp: opts?.deployApp ?? jest.fn().mockResolvedValue(undefined),
    listServers: jest.fn().mockResolvedValue(opts?.servers ?? []),
  };
  const panelFactory = { create: jest.fn(() => transport) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new CustomDomainService(
    prisma as never,
    http as never,
    crypto as never,
    panelFactory as never,
    audit as never,
  );
  return { service, prisma, http, crypto, transport, panelFactory, audit };
}

/** Commande « domaine personnalisé » standard (déploiement + serveur connus). */
const ORDER = {
  id: 'ord1',
  domainType: 'EXISTING_DOMAIN',
  domainValue: 'mon-site.fr',
  domainStatus: 'AWAITING_NS_PROPAGATION',
  product: { pack: { deploymentModule: { server: SERVER } } },
  deployments: [DEPLOYMENT],
};

/** Sonde HTTP : le domaine répond-il publiquement (contenu non vide) ? */
function probeOk(status = 200, bytes = 256) {
  return jest.fn().mockResolvedValue({
    ok: true,
    status,
    bytes,
    contentType: 'text/html',
    scheme: 'https',
  });
}

function probeKo(status: number | null = 404) {
  return jest.fn().mockResolvedValue({
    ok: false,
    status,
    bytes: 0,
    contentType: null,
    scheme: 'https',
  });
}

describe('CustomDomainService — PREUVE DE RÉSOLUTION (enregistrement A)', () => {
  it('résolution vers l’IP attendue ⇒ preuve obtenue', async () => {
    const { service } = makeService();
    resolve4.mockResolvedValueOnce(['203.0.113.10']);
    await expect(service.verifyDns('mon-site.fr', '203.0.113.10')).resolves.toEqual({
      resolved: ['203.0.113.10'],
      ok: true,
    });
    expect(resolve4).toHaveBeenCalledWith('mon-site.fr');
  });

  it('résolution vers une AUTRE IP ⇒ refus "dns_mismatch" (fail-closed)', async () => {
    const { service } = makeService();
    resolve4.mockResolvedValueOnce(['198.51.100.5']);
    const out = await service.verifyDns('mon-site.fr', '203.0.113.10');
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('dns_mismatch');
    expect(out.resolved).toEqual(['198.51.100.5']);
  });

  it('PLUSIEURS IP publiques acceptées (serveurs redondants) ⇒ l’une d’elles suffit', async () => {
    const { service } = makeService();
    resolve4.mockResolvedValueOnce(['198.51.100.5', '203.0.113.10']);
    await expect(
      service.verifyDns('mon-site.fr', ['198.51.100.5', '203.0.113.10']),
    ).resolves.toMatchObject({ ok: true });
  });

  it('AUCUNE résolution (NXDOMAIN) ⇒ refus "dns_not_found"', async () => {
    const { service } = makeService();
    resolve4.mockRejectedValueOnce(new Error('ENOTFOUND'));
    await expect(service.verifyDns('mon-site.fr', '203.0.113.10')).resolves.toEqual({
      resolved: [],
      ok: false,
      reason: 'dns_not_found',
    });
  });

  it('IP attendue INCONNUE (serveur sans IP publique) ⇒ refus SANS interroger le DNS', async () => {
    const { service } = makeService();
    // Le mock DNS est partagé par le fichier : on repart d'un historique vide.
    resolve4.mockClear();
    await expect(service.verifyDns('mon-site.fr', null)).resolves.toEqual({
      resolved: [],
      ok: false,
      reason: 'expected_ipv4_unknown',
    });
    expect(resolve4).not.toHaveBeenCalled();
  });

  it('IP attendue PRIVÉE ⇒ refus (une IP privée ne peut pas être publiée)', async () => {
    const { service } = makeService();
    const out = await service.verifyDns('mon-site.fr', '10.0.0.1');
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('expected_ipv4_unknown');
  });
});

describe('CustomDomainService — IP ATTENDUE (serveur d’hébergement)', () => {
  it('IP du serveur COOLIFY d’hébergement (GET /servers) ⇒ source "coolify.server.ip"', async () => {
    const { service, transport } = makeService({
      servers: [{ uuid: 'srv-uuid-1', ip: '198.51.100.7' }],
    });
    const order = {
      ...ORDER,
      deployments: [
        {
          ...DEPLOYMENT,
          server: { ...SERVER, ipAddress: null, coolifyServerUuid: 'srv-uuid-1' },
        },
      ],
    };
    const out = await service.expectedIpv4(order as never);
    expect(out.ipv4).toBe('198.51.100.7');
    expect(out.source).toBe('coolify.server.ip');
    expect(transport.listServers).toHaveBeenCalled();
  });

  it('serveur du PANNEAU (uuid "0") EXCLU ⇒ repli sur Server.ipAddress', async () => {
    const { service, transport } = makeService();
    const out = await service.expectedIpv4(ORDER as never);
    expect(out.ipv4).toBe('203.0.113.10');
    expect(out.source).toBe('server.ipAddress');
    // Le panneau n'est JAMAIS interrogé pour une cible d'enregistrement A.
    expect(transport.listServers).not.toHaveBeenCalled();
  });

  it('panneau INJOIGNABLE ⇒ repli best-effort sur Server.ipAddress', async () => {
    const { service, transport } = makeService();
    transport.listServers.mockRejectedValueOnce(new Error('panneau injoignable'));
    const order = {
      ...ORDER,
      deployments: [
        { ...DEPLOYMENT, server: { ...SERVER, coolifyServerUuid: 'srv-uuid-1' } },
      ],
    };
    const out = await service.expectedIpv4(order as never);
    expect(out.ipv4).toBe('203.0.113.10');
    expect(out.source).toBe('server.ipAddress');
  });

  it('IP DÉCLARÉE non publique ⇒ AUCUNE cible inventée (fail-closed)', async () => {
    const { service } = makeService();
    const order = {
      ...ORDER,
      deployments: [{ ...DEPLOYMENT, server: { ...SERVER, ipAddress: '10.0.0.1' } }],
    };
    const out = await service.expectedIpv4(order as never);
    expect(out.ipv4).toBeNull();
    expect(out.reason).toBe('server_ip_not_public');
    expect(out.accepted).toEqual([]);
  });

  it('serveur INCONNU ⇒ "server_unknown"', async () => {
    const { service } = makeService();
    const order = { ...ORDER, deployments: [], product: null };
    const out = await service.expectedIpv4(order as never);
    expect(out.ipv4).toBeNull();
    expect(out.reason).toBe('server_unknown');
  });
});

describe('CustomDomainService — PREUVE COMPLÈTE (résolution A + publication)', () => {
  it('A correct + publication ⇒ READY, et SEUL domainStatus est écrit', async () => {
    const { service, prisma } = makeService({ order: { ...ORDER }, probe: probeOk() });
    resolve4.mockResolvedValueOnce(['203.0.113.10']);
    const out = await service.proveAndUpdate('ord1');
    expect(out.dnsResolved).toBe(true);
    expect(out.dnsRecords).toEqual(['203.0.113.10']);
    expect(out.publicServed).toBe(true);
    expect(out.publicStatus).toBe(200);
    expect(out.domainStatus).toBe('READY');
    expect(prisma.order.update).toHaveBeenCalledWith({
      where: { id: 'ord1' },
      data: { domainStatus: 'READY' },
    });
  });

  it('A correct MAIS publication absente ⇒ AWAITING_NS_PROPAGATION (jamais READY)', async () => {
    const { service, prisma } = makeService({ order: { ...ORDER }, probe: probeKo() });
    resolve4.mockResolvedValueOnce(['203.0.113.10']);
    const out = await service.proveAndUpdate('ord1');
    expect(out.dnsResolved).toBe(true);
    expect(out.publicServed).toBe(false);
    expect(out.domainStatus).toBe('AWAITING_NS_PROPAGATION');
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('A INCORRECT ⇒ AWAITING_NS_PROPAGATION (jamais READY, même si le site répond)', async () => {
    const { service, prisma } = makeService({ order: { ...ORDER }, probe: probeOk() });
    resolve4.mockResolvedValueOnce(['198.51.100.5']);
    const out = await service.proveAndUpdate('ord1');
    expect(out.dnsResolved).toBe(false);
    expect(out.publicServed).toBe(true);
    expect(out.domainStatus).toBe('AWAITING_NS_PROPAGATION');
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('statut READY mais preuves perdues ⇒ retour EXPLICITE à AWAITING_NS_PROPAGATION', async () => {
    const { service, prisma } = makeService({
      order: { ...ORDER, domainStatus: 'READY' },
      probe: probeOk(),
    });
    resolve4.mockResolvedValueOnce(['198.51.100.5']);
    const out = await service.proveAndUpdate('ord1');
    expect(out.domainStatus).toBe('AWAITING_NS_PROPAGATION');
    expect(prisma.order.update).toHaveBeenCalledWith({
      where: { id: 'ord1' },
      data: { domainStatus: 'AWAITING_NS_PROPAGATION' },
    });
  });

  it('IP publique indisponible ⇒ AUCUNE preuve, AUCUNE activation', async () => {
    const { service, prisma } = makeService({
      order: {
        ...ORDER,
        deployments: [{ ...DEPLOYMENT, server: { ...SERVER, ipAddress: '10.0.0.5' } }],
      },
      probe: probeOk(),
    });
    const out = await service.proveAndUpdate('ord1');
    expect(out.dnsResolved).toBe(false);
    expect(out.domainStatus).toBe('AWAITING_NS_PROPAGATION');
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('commandes SANS domaine personnalisé ⇒ refus (aucune vérification inutile)', async () => {
    const { service } = makeService({
      order: { id: 'ord2', domainType: 'FREE_SUBDOMAIN', domainValue: 'x.codediali.com' },
    });
    await expect(service.proveAndUpdate('ord2')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('commande introuvable ⇒ refus explicite', async () => {
    const { service } = makeService({ order: null });
    await expect(service.proveAndUpdate('inconnue')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('CustomDomainService — TRANSITION (changement de domaine, zéro perte de données)', () => {
  /** Commande en transition : nouveau domaine visé, ANCIEN domaine encore attaché. */
  const PENDING_ORDER = {
    ...ORDER,
    domainValue: 'nouveau.fr',
    deployments: [{ ...DEPLOYMENT, fqdn: 'ancien.fr' }],
  };

  it('nouveau résolu mais NON publié ⇒ le nouveau est attaché SANS retire l’ancien', async () => {
    const { service, transport, prisma } = makeService({
      order: { ...PENDING_ORDER },
      probe: probeKo(),
    });
    resolve4.mockResolvedValueOnce(['203.0.113.10']);
    const out = await service.proveAndUpdate('ord1');
    expect(transport.setAppDomains).toHaveBeenCalledWith(
      expect.anything(),
      'app1',
      ['ancien.fr', 'nouveau.fr'],
    );
    expect(transport.deployApp).toHaveBeenCalled();
    // L'ancien domaine n'est PAS détaché : aucun remplacement dangereux.
    expect(prisma.deployment.update).not.toHaveBeenCalled();
    expect(out.switched).toBe(false);
    expect(out.activeFqdn).toBe('ancien.fr');
    expect(out.domainStatus).toBe('AWAITING_NS_PROPAGATION');
  });

  it('nouveau résolu ET publié ⇒ bascule sur la MÊME application (ancien détaché)', async () => {
    const { service, transport, prisma } = makeService({
      order: { ...PENDING_ORDER },
      probe: probeOk(),
    });
    resolve4.mockResolvedValueOnce(['203.0.113.10']);
    const out = await service.proveAndUpdate('ord1');
    expect(transport.setAppDomains).toHaveBeenCalledWith(
      expect.anything(),
      'app1',
      ['nouveau.fr'],
    );
    expect(prisma.deployment.update).toHaveBeenCalledWith({
      where: { id: 'dep1' },
      data: { fqdn: 'nouveau.fr' },
    });
    expect(out.switched).toBe(true);
    expect(out.activeFqdn).toBe('nouveau.fr');
    expect(out.domainStatus).toBe('READY');
  });

  it('ÉCHEC de l’association multi-domaines ⇒ AUCUN remplacement dangereux', async () => {
    const setAppDomains = jest.fn().mockRejectedValue(new Error('panneau indisponible'));
    const { service, prisma, audit } = makeService({
      order: { ...PENDING_ORDER },
      probe: probeKo(),
      setAppDomains,
    });
    resolve4.mockResolvedValueOnce(['203.0.113.10']);
    const out = await service.proveAndUpdate('ord1');
    // Une seule tentative, et JAMAIS avec le seul nouveau domaine.
    expect(setAppDomains).toHaveBeenCalledTimes(1);
    expect(setAppDomains).toHaveBeenCalledWith(
      expect.anything(),
      'app1',
      ['ancien.fr', 'nouveau.fr'],
    );
    expect(prisma.deployment.update).not.toHaveBeenCalled();
    expect(out.switched).toBe(false);
    expect(out.activeFqdn).toBe('ancien.fr');
    expect(out.domainStatus).toBe('AWAITING_NS_PROPAGATION');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'custom_domain.transition.attach.failed' }),
    );
  });

  it('preuve DNS absente ⇒ AUCUNE association de domaine (jamais de domaine non prouvé)', async () => {
    const { service, transport } = makeService({
      order: { ...PENDING_ORDER },
      probe: probeKo(),
    });
    resolve4.mockResolvedValueOnce(['198.51.100.5']);
    const out = await service.proveAndUpdate('ord1');
    expect(transport.setAppDomains).not.toHaveBeenCalled();
    expect(out.domainStatus).toBe('AWAITING_NS_PROPAGATION');
  });
});

describe('CustomDomainService — INSTRUCTIONS (contrat de l’enregistrement A)', () => {
  it('instructions : enregistrement A (hôte, IP attendue, TTL 300)', async () => {
    const { service } = makeService({ order: { ...ORDER } });
    resolve4.mockResolvedValueOnce([]);
    const out = await service.instructions('ord1');
    expect(out.record).toEqual({
      type: 'A',
      host: 'mon-site.fr',
      value: '203.0.113.10',
      ttl: 300,
    });
    expect(out.expectedIpv4).toBe('203.0.113.10');
    expect(out.ipv4Source).toBe('server.ipAddress');
    expect(out.dns.ok).toBe(false);
    expect(out.publication.served).toBe(false);
    expect(out.notes.join(' ')).toContain('enregistrement A');
  });

  it('AUCUNE trace de challenge TXT / HMAC dans le contrat', async () => {
    const { service } = makeService({ order: { ...ORDER } });
    resolve4.mockResolvedValueOnce([]);
    const out = await service.instructions('ord1');
    const json = JSON.stringify(out);
    expect(json).not.toContain('TXT');
    expect(json).not.toContain('_codediali-verify');
    expect(json).not.toContain('challenge');
  });

  it('IP publique indisponible ⇒ consigne explicite, AUCUNE IP inventée', async () => {
    const { service } = makeService({
      order: {
        ...ORDER,
        deployments: [{ ...DEPLOYMENT, server: { ...SERVER, ipAddress: '10.0.0.5' } }],
      },
    });
    resolve4.mockResolvedValueOnce([]);
    const out = await service.instructions('ord1');
    expect(out.record.value).toBeNull();
    expect(out.ipv4Reason).toBe('server_ip_not_public');
    expect(out.notes.join(' ')).toContain('pas encore disponible');
  });

  it('commande sans domaine personnalisé ⇒ refus (instructions non délivrées)', async () => {
    const { service } = makeService({ order: { ...ORDER, domainValue: null } });
    await expect(service.instructions('ord1')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('CustomDomainService — CHANGEMENT DE DOMAINE (client propriétaire)', () => {
  it('nouveau domaine ⇒ il devient la CIBLE de la commande, l’ancien reste attaché', async () => {
    const { service, prisma, transport, audit } = makeService({
      order: { ...ORDER, deployments: [{ ...DEPLOYMENT, fqdn: 'ancien.fr' }] },
    });
    resolve4.mockResolvedValueOnce([]);
    const out = await service.changeDomain('ord1', ' Nouveau.FR. ');
    expect(prisma.order.update).toHaveBeenCalledWith({
      where: { id: 'ord1' },
      data: { domainValue: 'nouveau.fr', domainStatus: 'AWAITING_NS_PROPAGATION' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'custom_domain.change.requested' }),
    );
    // AUCUNE association immédiate : l'ancien domaine sert encore.
    expect(transport.setAppDomains).not.toHaveBeenCalled();
    expect(out.changed).toBe(true);
    expect(out.fqdn).toBe('nouveau.fr');
    expect(out.transition).toEqual({
      pending: true,
      from: 'ancien.fr',
      to: 'nouveau.fr',
    });
  });

  it('demande identique au domaine de la commande ⇒ idempotent (aucune écriture)', async () => {
    const { service, prisma } = makeService({ order: { ...ORDER } });
    resolve4.mockResolvedValueOnce([]);
    const out = await service.changeDomain('ord1', 'mon-site.fr');
    expect(out.changed).toBe(false);
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('domaine DÉJÀ attaché à l’application ⇒ adoption (faute de frappe corrigée)', async () => {
    const { service, prisma, audit } = makeService({
      order: { ...ORDER, deployments: [{ ...DEPLOYMENT, fqdn: 'ancien.fr' }] },
    });
    resolve4.mockResolvedValueOnce([]);
    const out = await service.changeDomain('ord1', 'ancien.fr');
    expect(prisma.order.update).toHaveBeenCalledWith({
      where: { id: 'ord1' },
      data: { domainValue: 'ancien.fr', domainStatus: 'AWAITING_NS_PROPAGATION' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'custom_domain.change.adopted' }),
    );
    expect(out.changed).toBe(true);
  });

  it('domaine DÉJÀ RÉSERVÉ ⇒ 409 Conflict (aucune double réservation)', async () => {
    const { service, prisma } = makeService({ order: { ...ORDER } });
    prisma.order.findFirst.mockResolvedValue({ id: 'ordX' });
    await expect(service.changeDomain('ord1', 'reserve.fr')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('domaine de la PLATEFORME ⇒ refus explicite', async () => {
    const { service, prisma } = makeService({ order: { ...ORDER } });
    prisma.domain.findMany.mockResolvedValue([{ name: 'codediali.com' }]);
    await expect(service.changeDomain('ord1', 'mon.codediali.com')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('FQDN invalide ⇒ refus BadRequest', async () => {
    const { service } = makeService({ order: { ...ORDER } });
    await expect(service.changeDomain('ord1', 'https://mon-site.fr')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('commande hors périmètre (sous-domaine gratuit) ⇒ refus, AUCUN changement', async () => {
    const { service, prisma } = makeService({
      order: { id: 'ord2', domainType: 'FREE_SUBDOMAIN', domainValue: 'x.codediali.com' },
    });
    await expect(service.changeDomain('ord2', 'mon-site.fr')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('commande introuvable ⇒ 404', async () => {
    const { service } = makeService({ order: null });
    await expect(service.changeDomain('inconnue', 'mon-site.fr')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('CustomDomainService — RÉSERVATION (unicité croisée)', () => {
  it('domaine libre ⇒ disponible (aucun jeton de challenge exposé publiquement)', async () => {
    const { service } = makeService();
    const out = await service.checkAvailability('Mon-Site.FR.');
    expect(out).toEqual({ available: true, fqdn: 'mon-site.fr' });
    expect(JSON.stringify(out)).not.toContain('value');
  });

  it('domaine de la PLATEFORME ⇒ platform_owned', async () => {
    const { service, prisma } = makeService();
    prisma.domain.findMany.mockResolvedValue([{ name: 'codediali.com' }]);
    await expect(service.checkAvailability('mon.codediali.com')).resolves.toEqual({
      available: false,
      fqdn: 'mon.codediali.com',
      reason: 'platform_owned',
    });
  });

  it('commande vivante sur le même FQDN ⇒ reserved', async () => {
    const { service, prisma } = makeService();
    prisma.order.findFirst.mockResolvedValue({ id: 'ord1' });
    await expect(service.checkAvailability('mon-site.fr')).resolves.toEqual({
      available: false,
      fqdn: 'mon-site.fr',
      reason: 'reserved',
    });
  });

  it('déploiement existant sur le même FQDN ⇒ reserved', async () => {
    const { service, prisma } = makeService();
    prisma.deployment.findFirst.mockResolvedValue({ id: 'dep1' });
    await expect(service.checkAvailability('mon-site.fr')).resolves.toMatchObject({
      available: false,
      reason: 'reserved',
    });
  });

  it('sous-domaine déjà alloué sur le même FQDN ⇒ reserved', async () => {
    const { service, prisma } = makeService();
    prisma.clientSubdomain.findFirst.mockResolvedValue({ id: 'cs1' });
    await expect(service.checkAvailability('mon-site.fr')).resolves.toMatchObject({
      available: false,
      reason: 'reserved',
    });
  });

  it('FQDN invalide ⇒ refus motivé (jamais de commande)', async () => {
    const { service } = makeService();
    await expect(service.checkAvailability('https://mon-site.fr')).resolves.toMatchObject({
      available: false,
      reason: 'invalid_format',
    });
  });

  it('conflit ⇒ ConflictException 409 (construite par le service)', () => {
    const { service } = makeService();
    expect(service.conflict('mon-site.fr')).toBeInstanceOf(ConflictException);
  });
});
