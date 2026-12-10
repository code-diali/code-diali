import { PaymentMethodType } from '@prisma/client';
import {
  adminAvailabilityLabel,
  hasTransferCoordinates,
  isUnconfiguredMarker,
  isUsablePaymentMethod,
  pickTransferMethod,
  publicPaymentMethodView,
} from './payment-method-availability';

/**
 * Disponibilité RÉELLE des moyens de paiement (Chantier C).
 *
 * Ces tests verrouillent la cause racine du message « Aucun moyen de
 * paiement n'est actuellement actif » : un moyen ACTIVÉ côté admin mais
 * SANS coordonnées bancaires (virement) ou SANS prestataire (carte) n'est
 * PAS réellement utilisable — il ne doit donc jamais être proposé au
 * client, sous peine de lui faire commander sans pouvoir régler.
 */
describe('payment-method-availability (disponibilité réelle)', () => {
  // ── Coordonnées bancaires ───────────────────────────────────────────────
  describe('hasTransferCoordinates', () => {
    it('un IBAN seul suffit', () => {
      expect(hasTransferCoordinates({ iban: 'FR00 0000 0000' })).toBe(true);
    });

    it('bénéficiaire + banque suffisent (sans IBAN)', () => {
      expect(
        hasTransferCoordinates({ beneficiary: 'CODE DIALI', bankName: 'Banque' }),
      ).toBe(true);
    });

    it('ni IBAN ni bénéficiaire+banque → coordonnées insuffisantes', () => {
      expect(hasTransferCoordinates({})).toBe(false);
      expect(hasTransferCoordinates({ beneficiary: 'CODE DIALI' })).toBe(false);
      expect(hasTransferCoordinates({ bankName: 'Banque' })).toBe(false);
      expect(hasTransferCoordinates(null)).toBe(false);
    });

    it('le marqueur configurationRequired du seed invalide tout', () => {
      expect(
        hasTransferCoordinates({
          configurationRequired: true,
          note: 'MOYEN NON CONFIGURÉ',
        }),
      ).toBe(false);
      expect(
        hasTransferCoordinates({
          configurationRequired: true,
          iban: 'FR00 0000 0000',
        }),
      ).toBe(false);
      expect(isUnconfiguredMarker({ configurationRequired: true })).toBe(true);
      expect(isUnconfiguredMarker({ iban: 'FR00' })).toBe(false);
    });

    it('les clés vides ou non textuelles ne comptent pas', () => {
      expect(hasTransferCoordinates({ iban: '   ' })).toBe(false);
      expect(hasTransferCoordinates({ iban: 42 })).toBe(false);
      expect(hasTransferCoordinates({ iban: ['FR00'] })).toBe(false);
    });
  });

  // ── Utilisabilité client ────────────────────────────────────────────────
  describe('isUsablePaymentMethod', () => {
    it('virement actif AVEC coordonnées → utilisable', () => {
      expect(
        isUsablePaymentMethod(
          {
            type: PaymentMethodType.BANK_TRANSFER,
            isActive: true,
            config: { iban: 'FR00 0000' },
          },
          false,
        ),
      ).toBe(true);
    });

    it('virement actif SANS coordonnées → NON utilisable (cause du blocage)', () => {
      expect(
        isUsablePaymentMethod(
          {
            type: PaymentMethodType.BANK_TRANSFER,
            isActive: true,
            config: { configurationRequired: true },
          },
          false,
        ),
      ).toBe(false);
    });

    it('virement désactivé → NON utilisable même avec coordonnées', () => {
      expect(
        isUsablePaymentMethod(
          {
            type: PaymentMethodType.BANK_TRANSFER,
            isActive: false,
            config: { iban: 'FR00 0000' },
          },
          false,
        ),
      ).toBe(false);
    });

    it('carte : jamais utilisable sans prestataire réel', () => {
      const card = {
        type: PaymentMethodType.CARD,
        isActive: true,
        config: {},
      };
      expect(isUsablePaymentMethod(card, false)).toBe(false);
      expect(isUsablePaymentMethod(card, true)).toBe(true);
    });

    it('transfert manuel (MANUAL_TRANSFER) suit la même règle que le virement', () => {
      expect(
        isUsablePaymentMethod(
          {
            type: PaymentMethodType.MANUAL_TRANSFER,
            isActive: true,
            config: { instructions: 'envoyez par virement' },
          },
          false,
        ),
      ).toBe(false);
      expect(
        isUsablePaymentMethod(
          {
            type: PaymentMethodType.MANUAL_TRANSFER,
            isActive: true,
            config: { beneficiary: 'CODE DIALI', bankName: 'Banque' },
          },
          false,
        ),
      ).toBe(true);
    });
  });

  // ── Verdict admin ───────────────────────────────────────────────────────
  describe('adminAvailabilityLabel', () => {
    it('virement activé sans coordonnées → « en attente de configuration »', () => {
      const view = adminAvailabilityLabel(
        {
          type: PaymentMethodType.BANK_TRANSFER,
          isActive: true,
          config: { configurationRequired: true },
        },
        false,
      );
      expect(view.usable).toBe(false);
      expect(view.reason).toContain('En attente de configuration');
    });

    it('carte sans prestataire → « en attente de configuration »', () => {
      const view = adminAvailabilityLabel(
        { type: PaymentMethodType.CARD, isActive: true, config: {} },
        false,
      );
      expect(view.usable).toBe(false);
      expect(view.reason).toContain('En attente de configuration');
      expect(view.reason).toContain('fournisseur');
    });

    it('moyen désactivé → « désactivé »', () => {
      const view = adminAvailabilityLabel(
        {
          type: PaymentMethodType.BANK_TRANSFER,
          isActive: false,
          config: { iban: 'FR00' },
        },
        false,
      );
      expect(view.usable).toBe(false);
      expect(view.reason).toContain('Désactivé');
    });

    it('virement complet → utilisable, sans raison', () => {
      const view = adminAvailabilityLabel(
        {
          type: PaymentMethodType.BANK_TRANSFER,
          isActive: true,
          config: { iban: 'FR00' },
        },
        false,
      );
      expect(view.usable).toBe(true);
      expect(view.reason).toBeNull();
    });

    it('la raison admin ne divulgue JAMAIS l’IBAN complet', () => {
      const view = adminAvailabilityLabel(
        {
          type: PaymentMethodType.BANK_TRANSFER,
          isActive: true,
          config: { configurationRequired: true, iban: 'FR76 3000 4000 0500 0100 0000 0000 123' },
        },
        false,
      );
      expect(view.reason).not.toContain('FR76');
    });
  });

  // ── Vue PUBLIQUE du tunnel (carte « en attente de configuration ») ───────
  describe('publicPaymentMethodView', () => {
    const card = {
      id: 'card-1',
      name: 'Carte bancaire',
      type: PaymentMethodType.CARD,
      isActive: true,
      config: {},
      feeType: 'NONE' as const,
      feePercent: null,
      feeFixedCents: null,
    };

    it('carte SANS prestataire → visible mais « en attente de configuration »', () => {
      const view = publicPaymentMethodView(card, {
        usable: false,
        providerAvailable: false,
      });
      expect(view).not.toBeNull();
      expect(view!.pending).toBe(true);
      expect(view!.pendingReason).toContain('fournisseur');
      // Aucun secret, aucune configuration exposée pour un moyen en attente.
      expect(view!.config).toBeNull();
    });

    it('carte configurée mais parcours commandes désactivé → « en attente » (raison parcours)', () => {
      const view = publicPaymentMethodView(card, {
        usable: false,
        providerAvailable: true,
      });
      expect(view!.pending).toBe(true);
      expect(view!.pendingReason).toContain('parcours');
    });

    it('carte OPÉRATIONNELLE → proposée normalement (sélectionnable)', () => {
      const view = publicPaymentMethodView(card, {
        usable: true,
        providerAvailable: true,
      });
      expect(view!.pending).toBe(false);
      expect(view!.pendingReason).toBeNull();
      expect(view!.name).toBe('Carte bancaire');
    });

    it('virement SANS coordonnées → MASQUÉ (jamais proposé)', () => {
      const view = publicPaymentMethodView(
        {
          id: 'vir-1',
          name: 'Virement',
          type: PaymentMethodType.BANK_TRANSFER,
          isActive: true,
          config: { configurationRequired: true },
        },
        { usable: false, providerAvailable: false },
      );
      expect(view).toBeNull();
    });

    it('virement AVEC coordonnées → proposé normalement (config publique conservée)', () => {
      const view = publicPaymentMethodView(
        {
          id: 'vir-2',
          name: 'Virement bancaire',
          type: PaymentMethodType.BANK_TRANSFER,
          isActive: true,
          config: { beneficiary: 'CODE DIALI', bankName: 'Banque' },
        },
        { usable: false, providerAvailable: false },
      );
      expect(view!.pending).toBe(false);
      expect(view!.config).toEqual({ beneficiary: 'CODE DIALI', bankName: 'Banque' });
    });

    it('la carte en attente ne bloque JAMAIS le virement (deux vues indépendantes)', () => {
      const cardView = publicPaymentMethodView(card, {
        usable: false,
        providerAvailable: false,
      });
      const transferView = publicPaymentMethodView(
        {
          id: 'vir-3',
          name: 'Virement bancaire',
          type: PaymentMethodType.BANK_TRANSFER,
          isActive: true,
          config: { iban: 'FR00 0000 0000' },
        },
        { usable: false, providerAvailable: false },
      );
      expect(cardView!.pending).toBe(true);
      expect(transferView!.pending).toBe(false);
    });
  });

  // ── MOYEN DE VIREMENT AFFICHABLE (coordonnées réellement exploitables) ────
  // Source UNIQUE des coordonnées bancaires affichées au client (checkout ET
  // recharge du portefeuille) : on ne propose JAMAIS un virement sans
  // destination réelle (IBAN, ou bénéficiaire + banque).
  describe('pickTransferMethod', () => {
    const vir = (over: Record<string, unknown> = {}) => ({
      id: 'vir-1',
      name: 'Virement bancaire',
      type: PaymentMethodType.BANK_TRANSFER,
      isActive: true,
      config: { beneficiary: 'CODE DIALI', bankName: 'Banque', iban: 'FR00 0000' },
      ...over,
    });

    it('retourne le PREMIER virement actif avec coordonnées réelles', () => {
      const view = pickTransferMethod([
        vir({ id: 'vir-1' }),
        vir({ id: 'vir-2' }),
      ]);
      expect(view).not.toBeNull();
      expect(view!.id).toBe('vir-1');
      expect(view!.type).toBe(PaymentMethodType.BANK_TRANSFER);
      expect(view!.config).toEqual({
        beneficiary: 'CODE DIALI',
        bankName: 'Banque',
        iban: 'FR00 0000',
      });
    });

    it('ignore les virements INACTIFS', () => {
      const view = pickTransferMethod([
        vir({ id: 'vir-off', isActive: false }),
        vir({ id: 'vir-on' }),
      ]);
      expect(view!.id).toBe('vir-on');
    });

    it('ignore un virement SANS coordonnées réelles (marqueur « non configuré »)', () => {
      const view = pickTransferMethod([
        vir({ id: 'vir-vide', config: { configurationRequired: true } }),
        vir({ id: 'vir-partiel', config: { beneficiary: 'CODE DIALI' } }),
        vir({ id: 'vir-ok' }),
      ]);
      expect(view!.id).toBe('vir-ok');
    });

    it('ignore les cartes et les autres types (jamais un moyen de virement)', () => {
      const view = pickTransferMethod([
        {
          id: 'card-1',
          name: 'Carte',
          type: PaymentMethodType.CARD,
          isActive: true,
          config: { iban: 'FR00 0000' },
        },
      ]);
      expect(view).toBeNull();
    });

    it('aucun virement exploitable → null (le client ne peut pas déposer)', () => {
      expect(pickTransferMethod([])).toBeNull();
      expect(
        pickTransferMethod([
          vir({ isActive: false }),
          vir({ config: { configurationRequired: true } }),
        ]),
      ).toBeNull();
    });
  });
});
