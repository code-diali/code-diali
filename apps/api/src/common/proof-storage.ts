import { BadRequestException } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';

/**
 * STOCKAGE DES JUSTIFICATIFS (virement) — utilitaire PARTAGÉ.
 *
 * POURQUOI CE MODULE EXISTE : deux parcours déposent un justificatif de
 * virement (recharge du portefeuille + règlement d'une commande). La règle
 * de confiance est IDENTIQUE pour les deux : c'est la SIGNATURE BINAIRE du
 * fichier (magic bytes) qui fait foi, jamais le MIME déclaré par le client.
 * Un seul implémentateur évite deux copies divergentes de cette règle.
 *
 * INVARIANTS :
 *  - le fichier est écrit HORS de tout répertoire public (jamais servi par le
 *    web) ;
 *  - le nom de fichier est aléatoire (`proof-<hex>.<ext>`) : le nom d'origine
 *    du client n'est JAMAIS réutilisé (pas de traversée de chemin) ;
 *  - le type retenu est celui DÉTECTÉ, pas celui déclaré ;
 *  - un MIME déclaré incohérent avec le contenu est REFUSÉ (400).
 */

/** Justificatif persisté (chemin = nom de fichier relatif au dossier de stockage). */
export interface StoredProof {
  /** Nom de fichier sur le disque (aléatoire, extension déduite du contenu). */
  fileName: string;
  /** Identifiant de stockage (nom de fichier) — jamais un chemin absolu. */
  path: string;
  /** Type réellement détecté dans le contenu. */
  mime: string;
}

/** Extension associée au type détecté. */
const PROOF_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

/** Signatures binaires acceptées (le MIME déclaré n'est jamais cru). */
const PROOF_MAGIC: { mime: string; sniff: (b: Buffer) => boolean }[] = [
  {
    mime: 'image/png',
    sniff: (b) =>
      b.length >= 8 &&
      b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  { mime: 'image/jpeg', sniff: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/webp',
    sniff: (b) =>
      b.length >= 12 &&
      b.toString('latin1', 0, 4) === 'RIFF' &&
      b.toString('latin1', 8, 12) === 'WEBP',
  },
  { mime: 'application/pdf', sniff: (b) => b.length >= 5 && b.toString('latin1', 0, 5) === '%PDF-' },
];

/** Options de construction d'un magasin de justificatifs. */
export interface ProofStoreOptions {
  /** Dossier de stockage (hors répertoire public). */
  directory: string;
  /**
   * Dossiers de REPLI en lecture seule (historique) : consultés si le
   * fichier n'existe pas dans le dossier principal. Jamais écrits.
   */
  legacyDirectories?: string[];
}

/** Magasin de justificatifs (écriture / suppression / résolution de chemin). */
export interface ProofStore {
  /** Écrit le justificatif et renvoie son identifiant de stockage. */
  persist(file: {
    originalname: string;
    mimetype: string;
    buffer?: Buffer;
  }): StoredProof;
  /** Supprime le justificatif (fichier absent = aucun-op). */
  remove(proofPath: string | null | undefined): void;
  /** Chemin ABSOLU de lecture d'un justificatif (jamais exposé au client). */
  absolutePath(proofPath: string): string;
}

/**
 * Crée un magasin de justificatifs.
 *
 * @param options dossier principal + dossiers de repli (lecture seule)
 */
export function createProofStore(options: ProofStoreOptions): ProofStore {
  const mainDir = path.resolve(options.directory);
  const legacyDirs = (options.legacyDirectories ?? []).map((d) => path.resolve(d));

  return {
    persist(file): StoredProof {
      if (!file.buffer) {
        throw new BadRequestException('Justificatif illisible.');
      }
      const detected = PROOF_MAGIC.find((m) => m.sniff(file.buffer!));
      if (!detected) {
        throw new BadRequestException(
          'Contenu du justificatif non reconnu (signature PNG, JPEG, WebP ou PDF attendue).',
        );
      }
      if (detected.mime !== file.mimetype) {
        throw new BadRequestException(
          `Contenu du justificatif incohérent avec le type déclaré (${file.mimetype} déclaré, ${detected.mime} détecté).`,
        );
      }
      const ext = PROOF_EXT[detected.mime];
      const fileName = `proof-${randomBytes(8).toString('hex')}${ext}`;
      fs.mkdirSync(mainDir, { recursive: true });
      fs.writeFileSync(path.join(mainDir, fileName), file.buffer);
      return { fileName, path: fileName, mime: detected.mime };
    },

    remove(proofPath: string | null | undefined): void {
      if (!proofPath) return;
      for (const dir of [mainDir, ...legacyDirs]) {
        const abs = path.join(dir, path.basename(proofPath));
        if (fs.existsSync(abs)) {
          try {
            fs.unlinkSync(abs);
          } catch {
            // Fichier déjà absent : rien à nettoyer.
          }
          return;
        }
      }
    },

    absolutePath(proofPath: string): string {
      const abs = path.join(mainDir, path.basename(proofPath));
      if (fs.existsSync(abs)) return abs;
      // Repli LECTURE seule pour les justificatifs déposés dans l'ancien
      // emplacement (jamais d'écriture dans ces dossiers).
      for (const dir of legacyDirs) {
        const legacy = path.join(dir, path.basename(proofPath));
        if (fs.existsSync(legacy)) return legacy;
      }
      return abs;
    },
  };
}
