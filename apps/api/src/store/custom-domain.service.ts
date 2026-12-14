import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { promises as dns } from 'dns';
import { AuditService } from '../audit/audit.service';
import { HttpAvailabilityService } from '../common/http-availability.service';
import { CryptoService } from '../crypto/crypto.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  PanelTransportFactory,
  type PanelKind,
  type PanelTarget,
} from '../servers/panel-transport.factory';
import {
  CUSTOM_DOMAIN_A_TTL,
  isPublicIpv4,
  isWithinPlatformRoot,
  normalizeCustomDomain,
  validateCustomDomain,
} from './custom-domain.util';

/**
 * Serveur d'HÉBERGEMENT (extrait minimal). `ipAddress` est l'adresse du
 * serveur qui héberge l'application — l'IP du PANNEAU Coolify n'est jamais
 * utilisée comme cible d'un enregistrement A.
 */
type CustomDomainServer = {
  id: string;
  hostname: string;
  ipAddress: string | null;
  panelProvider: string;
  apiBaseUrl: string | null;
  apiTokenEnc: string | null;
  coolifyServerUuid: string | null;
  strictTls: boolean;
};

/** Commande lue pour les opérations « domaine personnalisé ». */
type CustomDomainOrder = {
  id: string;
  domainType: string;
  domainValue: string | null;
  domainStatus: string;
  product?: {
    pack?: {
      deploymentModule?: { server?: CustomDomainServer | null } | null;
    } | null;
  } | null;
  deployments?: Array<{
    id: string;
    fqdn: string | null;
    coolifyUuid: string | null;
    server?: CustomDomainServer | null;
  }>;
};

/**
 * GO P1/P2-B/P5 — service du DOMAINE PERSONNALISÉ (domaine déjà possédé par le
 * client, « EXISTING_DOMAIN »).
 *
 * GO P2-B — le challenge TXT et le HMAC sont SUPPRIMÉS : la preuve de
 * possession est désormais l'ENREGISTREMENT A que le client pointe vers l'IP
 * PUBLIQUE du serveur d'hébergement réellement associé à l'application. Aucun
 * secret serveur n'est plus requis, aucun jeton n'est plus exposé.
 *
 * Quatre responsabilités strictement séparées :
 *
 *  1. RÉSERVATION (checkout) — validation stricte du FQDN, refus des domaines
 *     appartenant à la plateforme (zones Cloudflare CODE DIALI) et unicité
 *     croisée entre commandes vivantes, déploiements et sous-domaines déjà
 *     alloués. La réservation est posée DÈS la commande (`Order.domainValue`).
 *
 *  2. INSTRUCTIONS DNS (A) — le FQDN, le type d'enregistrement attendu (A),
 *     l'IPv4 PUBLIQUE du serveur d'hébergement (jamais l'IP du panneau
 *     Coolify), l'état de résolution et de publication, et les instructions
 *     client. Lecture seule : l'API n'écrit JAMAIS dans la zone du client.
 *
 *  3. PREUVES — (a) RÉSOLUTION : le domaine doit résoudre vers l'IP attendue ;
 *     (b) PUBLICATION : le domaine doit RÉPONDRE publiquement (HTTP/HTTPS,
 *     contenu non vide). `READY` exige les DEUX ; sinon la commande reste
 *     `AWAITING_NS_PROPAGATION`.
 *
 *  4. TRANSITION (changement de domaine par le client) — le nouveau domaine
 *     est d'abord POSÉ comme domaine « cible » de la commande, l'ancien reste
 *     Attaché à l'APPLICATION existante ; le nouveau n'est attaché à l'app
 *     qu'une fois la résolution prouvée, et l'ancien n'est détaché qu'une fois
 *     la publication prouvée. Aucune nouvelle application, aucune perte de
 *     données.
 *
 * AUCUNE écriture DNS n'est faite par ce service : la zone du client
 * appartient au client ; on ne remplace JAMAIS un enregistrement existant et
 * on ne crée aucun enregistrement dans une zone que nous ne gérons pas.
 */
@Injectable()
export class CustomDomainService {
  private readonly log = new Logger(CustomDomainService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly http: HttpAvailabilityService,
    private readonly crypto: CryptoService,
    private readonly panelFactory: PanelTransportFactory,
    private readonly audit: AuditService,
  ) {}

  // ── Normalisation / validation ─────────────────────────────────────────────

  /**
   * Normalise + valide une saisie client. Lève un `BadRequestException` avec
   * un message lisible (le motif machine reste dans les logs d'audit).
   */
  requireValidFqdn(raw: string | null | undefined): string {
    const normalized = normalizeCustomDomain(raw);
    if (!normalized) {
      throw new BadRequestException('Domaine personnalisé requis.');
    }
    const verdict = validateCustomDomain(normalized);
    if (!verdict.ok) {
      throw new BadRequestException(this.messageFor(verdict.reason ?? 'invalid_format'));
    }
    return verdict.fqdn;
  }

  /** Message client-facing d'un motif de rejet. */
  messageFor(reason: string): string {
    switch (reason) {
      case 'empty':
        return 'Domaine personnalisé requis.';
      case 'too_long':
        return 'Domaine trop long (253 caractères maximum).';
      case 'not_fqdn':
        return 'Domaine invalide : saisissez un nom de domaine complet (ex. mon-site.fr).';
      case 'platform_owned':
        return 'Ce domaine est réservé à CODE DIALI : choisissez un sous-domaine offert ou un autre domaine.';
      case 'reserved':
        return 'Ce domaine est déjà réservé : il est associé à une autre commande ou à un autre déploiement.';
      default:
        return 'Domaine invalide : saisissez un nom de domaine complet (ex. mon-site.fr).';
    }
  }

  // ── Réservation / unicité ──────────────────────────────────────────────────

  /**
   * Disponibilité d'un domaine personnalisé : syntaxe + propriété de la
   * plateforme + unicité croisée (commandes vivantes / déploiements /
   * sous-domaines alloués). Lecture seule — la réservation effective est
   * posée par la création de commande.
   */
  async checkAvailability(raw: string | null | undefined): Promise<{
    available: boolean;
    fqdn: string;
    reason?: string;
  }> {
    const normalized = normalizeCustomDomain(raw);
    if (!normalized) return { available: false, fqdn: '', reason: 'empty' };
    const verdict = validateCustomDomain(normalized);
    if (!verdict.ok) return { available: false, fqdn: normalized, reason: verdict.reason };

    const platformOwned = await this.isPlatformOwned(verdict.fqdn);
    if (platformOwned) return { available: false, fqdn: verdict.fqdn, reason: 'platform_owned' };

    const taken = await this.isAlreadyReserved(verdict.fqdn);
    if (taken) return { available: false, fqdn: verdict.fqdn, reason: 'reserved' };

    return { available: true, fqdn: verdict.fqdn };
  }

  /** Le FQDN est-il la racine d'une zone CODE DIALI ou l'un de ses sous-domaines ? */
  async isPlatformOwned(fqdn: string): Promise<boolean> {
    const roots = await this.prisma.domain.findMany({ select: { name: true } });
    return roots.some((r) => isWithinPlatformRoot(fqdn, r.name));
  }

  /**
   * Unicité croisée : une commande vivante, un déploiement ou un sous-domaine
   * déjà alloué portent-ils ce FQDN ? (Commandes CANCELLED/REFUNDED libérées.)
   */
  async isAlreadyReserved(fqdn: string): Promise<boolean> {
    const [order, deployment, clientSubdomain] = await Promise.all([
      this.prisma.order.findFirst({
        where: {
          domainValue: fqdn,
          domainType: 'EXISTING_DOMAIN',
          status: { notIn: ['CANCELLED', 'REFUNDED'] },
        },
        select: { id: true },
      }),
      this.prisma.deployment.findFirst({ where: { fqdn }, select: { id: true } }),
      this.prisma.clientSubdomain.findFirst({ where: { fqdn }, select: { id: true } }),
    ]);
    return Boolean(order || deployment || clientSubdomain);
  }

  /**
   * Contrôle d'unicité À L'INTÉRIEUR d'une transaction (course de deux
   * checkouts simultanés sur le même domaine). Renvoie un idifiant en cas de
   * conflit ; `null` = pas de conflit.
   */
  async findConflictInTx(
    tx: Prisma.TransactionClient,
    fqdn: string,
  ): Promise<string | null> {
    const order = await tx.order.findFirst({
      where: {
        domainValue: fqdn,
        domainType: 'EXISTING_DOMAIN',
        status: { notIn: ['CANCELLED', 'REFUNDED'] },
      },
      select: { id: true },
    });
    if (order) return order.id;
    const deployment = await tx.deployment.findFirst({ where: { fqdn }, select: { id: true } });
    if (deployment) return deployment.id;
    const sub = await tx.clientSubdomain.findFirst({ where: { fqdn }, select: { id: true } });
    return sub ? sub.id : null;
  }

  // ── Contexte serveur / IP attendue ─────────────────────────────────────────

  /** Commande lue pour les opérations « domaine personnalisé » (select minimal). */
  private async loadOrder(orderId: string): Promise<CustomDomainOrder | null> {
    const serverSelect = {
      id: true,
      hostname: true,
      ipAddress: true,
      panelProvider: true,
      apiBaseUrl: true,
      apiTokenEnc: true,
      coolifyServerUuid: true,
      strictTls: true,
    } as const;
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        domainType: true,
        domainValue: true,
        domainStatus: true,
        product: {
          select: {
            pack: {
              select: {
                deploymentModule: { select: { server: { select: serverSelect } } },
              },
            },
          },
        },
        deployments: {
          take: 1,
          select: {
            id: true,
            fqdn: true,
            coolifyUuid: true,
            server: { select: serverSelect },
          },
        },
      },
    });
    return order as unknown as CustomDomainOrder | null;
  }

  /**
   * Serveur d'HÉBERGEMENT retenu pour la commande : le serveur du
   * déploiement s'il existe (l'application existe déjà), sinon celui du module
   * du pack (l'application y sera créée). L'IP du PANNEAU n'est jamais cible.
   */
  private pickServer(order: CustomDomainOrder): {
    server: CustomDomainServer | null;
    source: 'deployment' | 'pack_module' | 'none';
  } {
    const fromDeployment = order.deployments?.[0]?.server ?? null;
    if (fromDeployment) return { server: fromDeployment, source: 'deployment' };
    const fromPack = order.product?.pack?.deploymentModule?.server ?? null;
    if (fromPack) return { server: fromPack, source: 'pack_module' };
    return { server: null, source: 'none' };
  }

  /**
   * IPV4 PUBLIQUE attendue pour l'enregistrement A du client.
   *
   * Sources, par ordre de fiabilité :
   *  1. `GET /servers` (API Coolify) → IP du serveur COOLIFY qui HÉBERGE
   *     réellement l'application (`Server.coolifyServerUuid`) : c'est l'IP du
   *     serveur d'hébergement, vue par le panneau lui-même ;
   *  2. `Server.ipAddress` (saisie admin ou auto-détection DNS du hostname).
   *
   * REFUSÉS : toute IP privée/réservée (un A vers une IP privée ne publie
   * rien) et l'IP du PANNEAU (`apiBaseUrl`) — jamais utilisée. Le serveur
   * Coolify d'identifiant « 0 » est le serveur DU PANNEAU : son IP n'est donc
   * jamais retenue comme cible.
   *
   * Si aucune IP publique fiable n'est disponible, aucune IP n'est inventée :
   * la commande reste « en attente de propagation » et l'activation est
   * refusée (fail-closed).
   */
  async expectedIpv4(order: CustomDomainOrder): Promise<{
    ipv4: string | null;
    source: 'coolify.server.ip' | 'server.ipAddress' | null;
    reason?: 'server_unknown' | 'server_ip_missing' | 'server_ip_not_public';
    accepted: string[];
  }> {
    const { server } = this.pickServer(order);
    if (!server) {
      return { ipv4: null, source: null, reason: 'server_unknown', accepted: [] };
    }
    const accepted: string[] = [];
    const coolifyIp = await this.coolifyServerIp(server);
    if (coolifyIp) accepted.push(coolifyIp);
    const declared = (server.ipAddress ?? '').trim();
    if (isPublicIpv4(declared) && !accepted.includes(declared)) {
      accepted.push(declared);
    }
    if (accepted.length === 0) {
      return {
        ipv4: null,
        source: null,
        reason: declared ? 'server_ip_not_public' : 'server_ip_missing',
        accepted: [],
      };
    }
    return {
      ipv4: accepted[0]!,
      source: accepted[0] === coolifyIp ? 'coolify.server.ip' : 'server.ipAddress',
      accepted,
    };
  }

  /**
   * IP du serveur COOLIFY d'hébergement (`GET /servers`). Jamais l'IP du
   * panneau : le serveur d'identifiant « 0 » est le serveur DU PANNEAU et
   * son IP est écartée. Best-effort : un panneau injoignable ⇒ repli sur
   * `Server.ipAddress`.
   */
  private async coolifyServerIp(server: CustomDomainServer): Promise<string | null> {
    const uuid = (server.coolifyServerUuid ?? '').trim();
    if (!uuid || uuid === '0') return null; // serveur du panneau ⇒ exclu
    if (!server.apiBaseUrl || !server.apiTokenEnc) return null;
    try {
      const target = this.buildTarget(server);
      const servers = await this.panelFactory.create(target.provider).listServers(target);
      const found = servers.find((s) => s.uuid === uuid);
      const ip = (found?.ip ?? '').trim();
      return isPublicIpv4(ip) ? ip : null;
    } catch (err) {
      this.log.warn(
        `custom-domain: IP du serveur d'hébergement ${uuid} indisponible (${
          err instanceof Error ? err.message : String(err)
        })`,
      );
      return null;
    }
  }

  /**
   * PREUVE DE RÉSOLUTION (A) : le domaine résout-il vers l'IP attendue ?
   * Lecture seule (résolution DNS). Le statut du provider (Coolify ACTIVE)
   * n'est JAMAIS une preuve : seul compte l'enregistrement A du client.
   *
   * `expected` accepte une ou plusieurs IP publiques de NOS serveurs
   * d'hébergement : le domaine doit pointer vers l'une d'elles.
   */
  async verifyDns(
    fqdn: string,
    expected: string | string[] | null,
  ): Promise<{ resolved: string[]; ok: boolean; reason?: string }> {
    const list = (Array.isArray(expected) ? expected : expected ? [expected] : [])
      .map((ip) => ip.trim())
      .filter((ip) => isPublicIpv4(ip));
    if (list.length === 0) {
      return { resolved: [], ok: false, reason: 'expected_ipv4_unknown' };
    }
    let records: string[];
    try {
      records = await dns.resolve4(fqdn);
    } catch {
      return { resolved: [], ok: false, reason: 'dns_not_found' };
    }
    const resolved = records.map((r) => r.trim()).filter(Boolean);
    if (!list.some((ip) => resolved.includes(ip))) {
      return { resolved, ok: false, reason: 'dns_mismatch' };
    }
    return { resolved, ok: true };
  }

  // ── Preuves ────────────────────────────────────────────────────────────────

  // ── Instructions DNS (A) ───────────────────────────────────────────────────

  /**
   * INSTRUCTIONS DNS destinées au CLIENT : FQDN enregistré, type d'enregistrement
   * attendu (A), IPv4 publique du serveur d'hébergement, état de résolution et
   * de publication, instructions pas-à-pas. Lecture seule — l'API n'écrit
   * JAMAIS dans la zone du client.
   */
  async instructions(orderId: string): Promise<CustomDomainInstructions> {
    const order = await this.loadOrder(orderId);
    if (!order) throw new BadRequestException('Commande introuvable.');
    const fqdn = order.domainValue;
    if (!fqdn) {
      throw new BadRequestException('Aucun domaine personnalisé sur cette commande.');
    }
    const proofs = await this.collectProofs(order, fqdn);
    return this.buildInstructions(order, fqdn, proofs);
  }

  /** Collecte les DEUX preuves (résolution A + publication HTTP/HTTPS). */
  private async collectProofs(order: CustomDomainOrder, fqdn: string) {
    const expected = await this.expectedIpv4(order);
    const dns = await this.verifyDns(fqdn, expected.accepted);
    const publication = await this.verifyPublic(fqdn);
    return { expected, dns, publication };
  }

  /** Assemble le contrat « instructions » (public + privé). */
  private buildInstructions(
    order: CustomDomainOrder,
    fqdn: string,
    proofs: {
      expected: {
        ipv4: string | null;
        source: 'coolify.server.ip' | 'server.ipAddress' | null;
        reason?: string;
        accepted: string[];
      };
      dns: { resolved: string[]; ok: boolean; reason?: string };
      publication: {
        served: boolean;
        status: number | null;
        scheme: 'https' | 'http' | null;
        reason?: string;
      };
    },
  ): CustomDomainInstructions {
    const deployment = order.deployments?.[0] ?? null;
    const activeFqdn = deployment?.fqdn ?? null;
    const pending = !!activeFqdn && activeFqdn.toLowerCase() !== fqdn.toLowerCase();
    return {
      orderId: order.id,
      fqdn,
      activeFqdn,
      domainType: order.domainType,
      domainStatus: order.domainStatus,
      record: {
        type: 'A',
        host: fqdn,
        value: proofs.expected.ipv4,
        ttl: CUSTOM_DOMAIN_A_TTL,
      },
      expectedIpv4: proofs.expected.ipv4,
      ipv4Source: proofs.expected.source,
      ipv4Reason: proofs.expected.reason ?? null,
      dns: {
        resolved: proofs.dns.resolved,
        ok: proofs.dns.ok,
        reason: proofs.dns.reason ?? null,
      },
      publication: {
        served: proofs.publication.served,
        status: proofs.publication.status,
        scheme: proofs.publication.scheme,
        reason: proofs.publication.reason ?? null,
      },
      transition: { pending, from: pending ? activeFqdn : null, to: fqdn },
      notes: this.notes(fqdn, proofs.expected.ipv4, pending, activeFqdn),
    };
  }

  /** Instructions client (lisibles, actionnables). */
  private notes(
    fqdn: string,
    ipv4: string | null,
    pending: boolean,
    activeFqdn: string | null,
  ): string[] {
    const notes: string[] = ipv4
      ? [
          `1. Créez un enregistrement A « ${fqdn} » pointant vers ${ipv4} (TTL ${CUSTOM_DOMAIN_A_TTL}).`,
        ]
      : [
          `1. L'adresse IP publique du serveur d'hébergement n'est pas encore disponible : contactez le support pour obtenir la cible de l'enregistrement A « ${fqdn} ».`,
        ];
    notes.push(
      "2. Ne supprimez AUCUN enregistrement existant (MX, SPF, DKIM…) : seule l'application est concernée.",
    );
    notes.push(
      "3. Le domaine n'est activé qu'après vérification de la résolution (A) ET de la publication HTTP/HTTPS.",
    );
    if (pending && activeFqdn) {
      notes.push(
        `4. Votre domaine actuel « ${activeFqdn} » reste actif tant que le nouveau n'est pas vérifié.`,
      );
    }
    return notes;
  }

  /**
   * PREUVE PUBLIQUE : le domaine répond-il publiquement avec un contenu non
   * vide ? HTTPS d'abord ; repli HTTP (certificat absent pour un nom client),
   * TOUJOURS combiné à la preuve de contrôle par l'appelant.
   */
  async verifyPublic(fqdn: string): Promise<{
    served: boolean;
    status: number | null;
    bytes: number;
    scheme: 'https' | 'http' | null;
    reason?: string;
  }> {
    const secure = await this.http.probe(fqdn, 'https');
    if (secure.ok) {
      return { served: true, status: secure.status, bytes: secure.bytes, scheme: 'https' };
    }
    const plain = await this.http.probe(fqdn, 'http');
    if (plain.ok) {
      return { served: true, status: plain.status, bytes: plain.bytes, scheme: 'http' };
    }
    return {
      served: false,
      status: plain.status ?? secure.status,
      bytes: 0,
      scheme: null,
      reason: 'not_public',
    };
  }

  /**
   * Preuve COMPLÈTE d'un domaine personnalisé (résolution A + publication) et
   * mise à jour du statut de la commande :
   *  - `READY` uniquement si les DEUX preuves sont obtenues ET que le domaine
   *    est bien celui attaché à l'application ;
   *  - sinon `AWAITING_NS_PROPAGATION` est CONSERVÉ (jamais de READY sans
   *    preuve, jamais de NONE sur un domaine personnalisé).
   *
   * TRANSITION (changement de domaine par le client) : si le domaine cible
   * n'est pas encore celui attaché à l'application —
   *   ① résolution prouvée + publication absente ⇒ le nouveau domaine est
   *      attaché à l'APPLICATION EXISTANTE en conservant l'ancien (transition
   *      sûre : aucune nouvelle application, aucune perte de données) ;
   *   ② résolution + publication prouvées ⇒ l'ancien domaine est détaché et
   *      le nouveau devient le domaine actif de la MÊME application.
   * L'ancien domaine n'est JAMAIS détaché avant la preuve de publication.
   *
   * L'écriture ne touche QU'AU statut du domaine (jamais au statut de la
   * commande) : la disponibilité technique et la disponibilité publique du
   * domaine restent deux faits distincts (P5).
   */
  async proveAndUpdate(orderId: string): Promise<{
    orderId: string;
    fqdn: string;
    activeFqdn: string | null;
    dnsResolved: boolean;
    dnsRecords: string[];
    publicServed: boolean;
    publicStatus: number | null;
    domainStatus: string;
    transition: { pending: boolean; from: string | null; to: string };
    switched: boolean;
  }> {
    const order = await this.loadOrder(orderId);
    if (!order) throw new BadRequestException('Commande introuvable.');
    if (order.domainType !== 'EXISTING_DOMAIN' || !order.domainValue) {
      throw new BadRequestException(
        'Cette commande ne porte pas de domaine personnalisé à vérifier.',
      );
    }
    const fqdn = order.domainValue;
    const deployment = order.deployments?.[0] ?? null;
    const attached = deployment?.fqdn ?? null;
    const pending = !!attached && attached.toLowerCase() !== fqdn.toLowerCase();

    const expected = await this.expectedIpv4(order);
    const dnsState = await this.verifyDns(fqdn, expected.accepted);
    let publicProof = await this.verifyPublic(fqdn);

    // ① Transition : le nouveau domaine est résolu mais pas encore publié ⇒ on
    //    l'attache à l'application EXISTANTE (l'ancien est conservé).
    if (pending && dnsState.ok && !publicProof.served && deployment?.coolifyUuid) {
      const attach = await this.attachPendingDomain(order, fqdn, attached!);
      if (attach.ok) {
        publicProof = await this.verifyPublic(fqdn);
      }
    }

    // ② Bascule : les DEUX preuves sont obtenues ⇒ l'ancien domaine est
    //    détaché et le nouveau devient le domaine actif (même application).
    const proven = dnsState.ok && publicProof.served;
    let switched = false;
    if (proven && pending && deployment?.coolifyUuid) {
      switched = await this.finalizeDomainSwitch(order, fqdn, attached!);
    }

    const domainStatus =
      proven && (!pending || switched) ? 'READY' : 'AWAITING_NS_PROPAGATION';
    if (order.domainStatus !== domainStatus) {
      await this.prisma.order.update({
        where: { id: order.id },
        data: { domainStatus },
      });
    }
    this.log.log(
      `custom-domain prove order=${order.id} dns=${dnsState.ok} public=${publicProof.served} pending=${pending} switched=${switched} status=${domainStatus}`,
    );
    return {
      orderId: order.id,
      fqdn,
      activeFqdn: switched ? fqdn : attached,
      dnsResolved: dnsState.ok,
      dnsRecords: dnsState.resolved,
      publicServed: publicProof.served,
      publicStatus: publicProof.status,
      domainStatus,
      transition: {
        pending: pending && !switched,
        from: pending ? attached : null,
        to: fqdn,
      },
      switched,
    };
  }

  /**
   * Garde d'ACTIVATION (P5) : une commande « domaine personnalisé » ne peut
   * JAMAIS passer ACTIVE sur le seul statut du provider. Renvoie un motif de
   * refus (ou `null` si tout est prouvé). Utilisée par le point de couture
   * d'activation — commun au provisioning, au réconciliateur et à la reprise
   * administrative.
   */
  async activationBlocker(
    orderId: string,
  ): Promise<{ reason: string; detail?: string } | null> {
    const order = await this.loadOrder(orderId);
    if (!order) return { reason: 'custom_domain_order_absent' };
    if (order.domainType !== 'EXISTING_DOMAIN') return null; // hors périmètre

    const fqdn = order.domainValue;
    if (!fqdn) return { reason: 'custom_domain_missing' };
    const deployment = order.deployments?.[0];
    if (!deployment) return { reason: 'custom_domain_deployment_missing' };
    if (!deployment.coolifyUuid) return { reason: 'custom_domain_app_missing' };
    // Le FQDN posé sur l'app DOIT être exactement celui choisi par le client.
    if (!deployment.fqdn || deployment.fqdn.toLowerCase() !== fqdn.toLowerCase()) {
      return { reason: 'custom_domain_not_configured' };
    }

    const expected = await this.expectedIpv4(order);
    const dnsState = await this.verifyDns(fqdn, expected.accepted);
    if (!dnsState.ok) {
      return { reason: 'custom_domain_dns_unverified', detail: dnsState.reason };
    }
    const publicProof = await this.verifyPublic(fqdn);
    if (!publicProof.served) {
      return { reason: 'custom_domain_not_public', detail: publicProof.reason };
    }
    // Preuve complète → le statut du domaine peut basculer en READY.
    if (order.domainStatus !== 'READY') {
      await this.prisma.order.update({
        where: { id: order.id },
        data: { domainStatus: 'READY' },
      });
    }
    return null;
  }

  /** Erreur standardisée pour un domaine déjà réservé. */
  conflict(fqdn: string): ConflictException {
    return new ConflictException(
      `Le domaine « ${fqdn} » est déjà réservé — choisissez un autre domaine.`,
    );
  }

  // ── Transition de domaine (client propriétaire de la commande) ──────────────

  /**
   * CHANGEMENT DE DOMAINE par le client (propriétaire de la commande).
   *
   * Contrôles : FQDN strictement valide, domaine non « plateau », unicité
   * (réservé par une autre commande, un déploiement ou un sous-domaine), et
   * domaine cible différent du domaine déjà attaché à l'application.
   *
   * Effet : le nouveau devient le domaine CIBLE de la commande
   * (`Order.domainValue`), le statut repasse à `AWAITING_NS_PROPAGATION`, et
   * l'ancien domaine reste attaché à l'application (transition sûre). Les
   * nouvelles instructions DNS A sont retournées ; la bascule effective a
   * lieu lors de la vérification (`proveAndUpdate`).
   *
   * AUCUNE association immédiate d'un domaine non vérifié à une application
   * active : l'ancien domaine sert tant que le nouveau n'est pas prouvé.
   */
  async changeDomain(
    orderId: string,
    raw: string | null | undefined,
    actor?: { id?: string | null; email?: string | null },
  ): Promise<CustomDomainInstructions & { changed: boolean }> {
    const order = await this.loadOrder(orderId);
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.domainType !== 'EXISTING_DOMAIN') {
      throw new BadRequestException(
        'Cette commande ne porte pas de domaine personnalisé.',
      );
    }
    const fqdn = this.requireValidFqdn(raw);
    const deployment = order.deployments?.[0] ?? null;
    const attached = deployment?.fqdn ?? null;

    // Idempotence : le domaine demandé est déjà celui de la commande.
    if (order.domainValue && order.domainValue.toLowerCase() === fqdn.toLowerCase()) {
      const proofs = await this.collectProofs(order, fqdn);
      return { ...this.buildInstructions(order, fqdn, proofs), changed: false };
    }
    if (attached && attached.toLowerCase() === fqdn.toLowerCase()) {
      // Le domaine est DÉJÀ attaché à l'application : on l'adopte comme
      // domaine de commande (faute de frappe corrigée sans transition).
      await this.prisma.order.update({
        where: { id: order.id },
        data: { domainValue: fqdn, domainStatus: 'AWAITING_NS_PROPAGATION' },
      });
      await this.audit.record({
        actorId: actor?.id ?? null,
        actorEmail: actor?.email ?? null,
        action: 'custom_domain.change.adopted',
        resourceType: 'order',
        resourceId: order.id,
        details: { from: order.domainValue, to: fqdn },
      });
      const refreshed = await this.loadOrder(order.id);
      const target = refreshed ?? order;
      const proofs = await this.collectProofs(target, fqdn);
      return { ...this.buildInstructions(target, fqdn, proofs), changed: true };
    }

    if (await this.isPlatformOwned(fqdn)) {
      throw new BadRequestException(this.messageFor('platform_owned'));
    }
    if (await this.isAlreadyReserved(fqdn)) {
      throw this.conflict(fqdn);
    }

    await this.prisma.order.update({
      where: { id: order.id },
      data: { domainValue: fqdn, domainStatus: 'AWAITING_NS_PROPAGATION' },
    });
    await this.audit.record({
      actorId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      action: 'custom_domain.change.requested',
      resourceType: 'order',
      resourceId: order.id,
      details: {
        from: order.domainValue,
        to: fqdn,
        appId: deployment?.coolifyUuid ?? null,
      },
    });
    this.log.log(`custom-domain change order=${order.id} -> ${fqdn}`);
    const refreshed = await this.loadOrder(order.id);
    const target = refreshed ?? order;
    const proofs = await this.collectProofs(target, fqdn);
    return { ...this.buildInstructions(target, fqdn, proofs), changed: true };
  }

  /**
   * ① TRANSITION — attache le nouveau domaine à l'APPLICATION EXISTANTE en
   * conservant l'ancien (aucune nouvelle application, aucune perte de
   * données). Best-effort : un échec est journalisé/audité, jamais fatal.
   */
  private async attachPendingDomain(
    order: CustomDomainOrder,
    newFqdn: string,
    oldFqdn: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const deployment = order.deployments?.[0];
    const server = deployment?.server ?? null;
    if (!deployment?.coolifyUuid || !server) {
      return { ok: false, error: 'server_unknown' };
    }
    try {
      const target = this.buildTarget(server);
      const transport = this.panelFactory.create(target.provider);
      await transport.setAppDomains(target, deployment.coolifyUuid, [oldFqdn, newFqdn]);
      await transport.deployApp(target, deployment.coolifyUuid);
      await this.audit.record({
        action: 'custom_domain.transition.attach',
        resourceType: 'order',
        resourceId: order.id,
        details: { from: oldFqdn, to: newFqdn, appId: deployment.coolifyUuid },
      });
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log.warn(
        `custom-domain transition attach order=${order.id} failed: ${message}`,
      );
      await this.audit.record({
        action: 'custom_domain.transition.attach.failed',
        resourceType: 'order',
        resourceId: order.id,
        details: { from: oldFqdn, to: newFqdn, error: message },
      });
      return { ok: false, error: message };
    }
  }

  /**
   * ② BASCULE — les deux preuves sont obtenues : l'ancien domaine est
   * détaché, le nouveau devient le domaine actif de la MÊME application
   * (aucune deuxième application, aucune perte de données).
   */
  private async finalizeDomainSwitch(
    order: CustomDomainOrder,
    newFqdn: string,
    oldFqdn: string,
  ): Promise<boolean> {
    const deployment = order.deployments?.[0];
    const server = deployment?.server ?? null;
    if (!deployment?.coolifyUuid || !server) return false;
    try {
      const target = this.buildTarget(server);
      const transport = this.panelFactory.create(target.provider);
      await transport.setAppDomains(target, deployment.coolifyUuid, [newFqdn]);
      await transport.deployApp(target, deployment.coolifyUuid);
      await this.prisma.deployment.update({
        where: { id: deployment.id },
        data: { fqdn: newFqdn },
      });
      await this.audit.record({
        action: 'custom_domain.transition.switch',
        resourceType: 'order',
        resourceId: order.id,
        details: { from: oldFqdn, to: newFqdn, appId: deployment.coolifyUuid },
      });
      this.log.log(`custom-domain switch order=${order.id} ${oldFqdn} -> ${newFqdn}`);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log.warn(`custom-domain switch order=${order.id} failed: ${message}`);
      await this.audit.record({
        action: 'custom_domain.transition.switch.failed',
        resourceType: 'order',
        resourceId: order.id,
        details: { from: oldFqdn, to: newFqdn, error: message },
      });
      return false;
    }
  }

  /** Cible du transport panneau (jeton API déchiffré à la volée). */
  private buildTarget(server: CustomDomainServer): PanelTarget {
    let token: string;
    try {
      token = this.crypto.decrypt(server.apiTokenEnc!);
    } catch {
      throw new Error(
        'Impossible de déchiffrer le jeton API du panneau (ENCRYPTION_KEY ?).',
      );
    }
    return {
      provider: server.panelProvider as PanelKind,
      baseUrl: server.apiBaseUrl!,
      token,
      user: null,
      strictTls: server.strictTls,
    };
  }
}

/** Contrat public des instructions / de l'état du domaine d'une commande. */
type CustomDomainInstructions = {
  orderId: string;
  fqdn: string;
  activeFqdn: string | null;
  domainType: string;
  domainStatus: string;
  record: { type: 'A'; host: string; value: string | null; ttl: number };
  expectedIpv4: string | null;
  ipv4Source: 'coolify.server.ip' | 'server.ipAddress' | null;
  ipv4Reason: string | null;
  dns: { resolved: string[]; ok: boolean; reason: string | null };
  publication: {
    served: boolean;
    status: number | null;
    scheme: 'https' | 'http' | null;
    reason: string | null;
  };
  transition: { pending: boolean; from: string | null; to: string };
  notes: string[];
};
