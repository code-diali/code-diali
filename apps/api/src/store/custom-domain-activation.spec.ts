import { BadRequestException } from '@nestjs/common';
import { promises as dns } from 'dns';
import { CustomDomainService } from './custom-domain.service';

// GO P2-B — GARDE D'ACTIVATION du domaine personnalisé + INSTRUCTIONS.
//
// Plus AUCUN challenge TXT : la preuve de POSSESSION est l'ENREGISTREMENT A
// (le domaine doit résoudre vers l'IP publique du serveur d'hébergement) et la
// preuve PUBLIQUE est la réponse HTTP/HTTPS non vide sur le FQDN EXACT du
// client. L'activation n'est autorisée qu'APRÈS les DEUX preuves.

jest.mock('dns', () => ({
  promises: { resolve4: jest.fn() },
}));

const resolve4 = dns.resolve4 as unknown as jest.Mock;

/** Serveur d'hébergement factice (IP publique + panneau Coolify). */
const SERVER = {
  id: 'srv1',
  hostname: 'srv.exemple.com',
  ipAddress: '203.0.113.10',
  panelProvider: 'COOLIFY',
  apiBaseUrl: 'https://panel.exemple.com/api/v1',
  apiTokenEnc: 'tok-chiffre',
  // « 0 » = serveur DU PANNEAU : jamais une cible d'enregistrement A.
  coolifyServerUuid: '0',
  strictTls: true,
};

function makeService(order: Record<string, unknown> | null, probeOk = true) {
  const prisma = {
    domain: { findMany: jest.fn().mockResolvedValue([]) },
    order: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(order),
      update: jest.fn().mockResolvedValue({ id: 'ord1' }),
    },
    deployment: {
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ id: 'dep1' }),
    },
    clientSubdomain: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const http = {
    probe: jest.fn().mockResolvedValue(
      probeOk
        ? { ok: true, status: 200, bytes: 256, contentType: 'text/html', scheme: 'https' }
        : { ok: false, status: 404, bytes: 0, contentType: null, scheme: 'https' },
    ),
  };
  const crypto = { decrypt: jest.fn().mockReturnValue('tok-en-clair') };
  const transport = {
    setAppDomains: jest.fn().mockResolvedValue(undefined),
    deployApp: jest.fn().mockResolvedValue(undefined),
    listServers: jest.fn().mockResolvedValue([]),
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
  return { service, prisma, http, transport, audit };
}

const ORDER = {
  id: 'ord1',
  domainType: 'EXISTING_DOMAIN',
  domainValue: 'mon-site.fr',
  domainStatus: 'AWAITING_NS_PROPAGATION',
  product: { pack: { deploymentModule: { server: SERVER } } },
  deployments: [{ id: 'dep1', fqdn: 'mon-site.fr', coolifyUuid: 'app1', server: SERVER }],
};

describe('CustomDomainService — GARDE D’ACTIVATION (fail-closed)', () => {
  it('commande absente ⇒ custom_domain_order_absent', async () => {
    const { service } = makeService(null);
    await expect(service.activationBlocker('ord1')).resolves.toEqual({
      reason: 'custom_domain_order_absent',
    });
  });

  it('commande HORS périmètre (sous-domaine gratuit) ⇒ aucun blocage (non-régression)', async () => {
    const { service } = makeService({ ...ORDER, domainType: 'FREE_SUBDOMAIN' });
    await expect(service.activationBlocker('ord1')).resolves.toBeNull();
  });

  it('domaine absent de la commande ⇒ custom_domain_missing', async () => {
    const { service } = makeService({ ...ORDER, domainValue: null });
    await expect(service.activationBlocker('ord1')).resolves.toEqual({
      reason: 'custom_domain_missing',
    });
  });

  it('déploiement absent ⇒ custom_domain_deployment_missing', async () => {
    const { service } = makeService({ ...ORDER, deployments: [] });
    await expect(service.activationBlocker('ord1')).resolves.toEqual({
      reason: 'custom_domain_deployment_missing',
    });
  });

  it('app Coolify absente ⇒ custom_domain_app_missing', async () => {
    const { service } = makeService({
      ...ORDER,
      deployments: [{ id: 'dep1', fqdn: 'mon-site.fr', coolifyUuid: null }],
    });
    await expect(service.activationBlocker('ord1')).resolves.toEqual({
      reason: 'custom_domain_app_missing',
    });
  });

  it('FQDN posé DIFFÉRENT du FQDN choisi par le client ⇒ custom_domain_not_configured', async () => {
    const { service } = makeService({
      ...ORDER,
      deployments: [{ id: 'dep1', fqdn: 'autre.codediali.com', coolifyUuid: 'app1' }],
    });
    await expect(service.activationBlocker('ord1')).resolves.toEqual({
      reason: 'custom_domain_not_configured',
    });
  });

  it('enregistrement A ABSENT ⇒ activation REFUSÉE (custom_domain_dns_unverified)', async () => {
    const { service } = makeService({ ...ORDER });
    resolve4.mockRejectedValueOnce(new Error('ENOTFOUND'));
    await expect(service.activationBlocker('ord1')).resolves.toEqual({
      reason: 'custom_domain_dns_unverified',
      detail: 'dns_not_found',
    });
  });

  it('enregistrement A vers une AUTRE IP ⇒ activation REFUSÉE (dns_mismatch)', async () => {
    const { service } = makeService({ ...ORDER });
    resolve4.mockResolvedValueOnce(['198.51.100.5']);
    await expect(service.activationBlocker('ord1')).resolves.toEqual({
      reason: 'custom_domain_dns_unverified',
      detail: 'dns_mismatch',
    });
  });

  it('IP publique du serveur INDISPONIBLE ⇒ activation REFUSÉE (expected_ipv4_unknown)', async () => {
    const { service } = makeService({
      ...ORDER,
      deployments: [
        {
          id: 'dep1',
          fqdn: 'mon-site.fr',
          coolifyUuid: 'app1',
          server: { ...SERVER, ipAddress: '10.0.0.5' },
        },
      ],
    });
    await expect(service.activationBlocker('ord1')).resolves.toEqual({
      reason: 'custom_domain_dns_unverified',
      detail: 'expected_ipv4_unknown',
    });
  });

  it('domaine non publié (HTTP vide / erreur) ⇒ activation REFUSÉE (custom_domain_not_public)', async () => {
    const { service } = makeService({ ...ORDER }, false);
    resolve4.mockResolvedValueOnce(['203.0.113.10']);
    await expect(service.activationBlocker('ord1')).resolves.toEqual({
      reason: 'custom_domain_not_public',
      detail: 'not_public',
    });
  });

  it('preuve DOUBLE complète (A + publication) ⇒ aucun blocage + statut du domaine READY', async () => {
    const { service, prisma } = makeService({ ...ORDER });
    resolve4.mockResolvedValueOnce(['203.0.113.10']);
    await expect(service.activationBlocker('ord1')).resolves.toBeNull();
    expect(prisma.order.update).toHaveBeenCalledWith({
      where: { id: 'ord1' },
      data: { domainStatus: 'READY' },
    });
  });
});

describe('CustomDomainService — INSTRUCTIONS (propriétaire de la commande)', () => {
  it('instructions complètes : enregistrement A (hôte, IP attendue, TTL 300)', async () => {
    const { service } = makeService({ ...ORDER });
    resolve4.mockResolvedValueOnce([]);
    const out = await service.instructions('ord1');
    expect(out.fqdn).toBe('mon-site.fr');
    expect(out.record).toEqual({
      type: 'A',
      host: 'mon-site.fr',
      value: '203.0.113.10',
      ttl: 300,
    });
    expect(out.expectedIpv4).toBe('203.0.113.10');
    expect(out.ipv4Source).toBe('server.ipAddress');
    expect(out.notes.join(' ')).toContain('203.0.113.10');
  });

  it('AUCUNE trace de challenge TXT / HMAC dans les instructions', async () => {
    const { service } = makeService({ ...ORDER });
    resolve4.mockResolvedValueOnce([]);
    const out = await service.instructions('ord1');
    const json = JSON.stringify(out);
    expect(json).not.toContain('TXT');
    expect(json).not.toContain('_codediali-verify');
    expect(json).not.toContain('pepper-de-test');
  });

  it('commande sans domaine personnalisé ⇒ refus (instructions non délivrées)', async () => {
    const { service } = makeService({ ...ORDER, domainValue: null });
    await expect(service.instructions('ord1')).rejects.toBeInstanceOf(BadRequestException);
  });
});
