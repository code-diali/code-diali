#!/usr/bin/env node
/**
 * TESTS — « Recharge du portefeuille par virement » (coordonnées bancaires +
 * référence client).
 *
 * MÊME PATRON que `payment-methods-tests.mjs` : aucune infrastructure de test
 * web (pas de vitest/jest) → on transpile en mémoire le module PUR
 * `src/lib/transfer-config.ts` avec le compilateur TypeScript déjà installé,
 * puis on exécute les assertions via `node:assert`.
 *
 * POURQUOI CE TEST EXISTE : le client doit voir les coordonnées bancaires
 * RÉELLEMENT configurées par l'administration (jamais un IBAN inventé), le
 * dépôt doit être impossible si elles manquent (fail-closed), et la référence
 * de virement saisie par le client doit respecter le MÊME contrat de longueur
 * que le serveur (3 à 64 caractères après trim).
 *
 * Usage :  node scripts/wallet-topup-tests.mjs
 */
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const ts = require('typescript');

const logicPath = join(__dirname, '..', 'src', 'lib', 'transfer-config.ts');
const source = readFileSync(logicPath, 'utf8');

const out = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
});

const tmpFile = join(tmpdir(), `wallet-topup-${Date.now()}.cjs`);
writeFileSync(tmpFile, out.outputText + '\n');
let mod;
try {
  mod = require(tmpFile);
} finally {
  unlinkSync(tmpFile);
}

const { topupBankLines, topupUnavailableMessage, topupClientRefError } = mod;

let passed = 0;
function run(title, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${title}`);
  } catch (e) {
    console.error(`  ✗ ${title}`);
    console.error(`    ${e.message}`);
    process.exitCode = 1;
  }
}

const CONFIGURED = {
  enabled: true,
  configured: true,
  method: {
    id: 'vir-1',
    name: 'Virement bancaire',
    type: 'BANK_TRANSFER',
    config: {
      beneficiary: 'CODE DIALI',
      bankName: 'Banque de test',
      iban: 'FR00 0000 0000 0000 0000 0000 000',
    },
  },
  reason: null,
};

// ── TEST 1 : les coordonnées ADMIN sont affichées au client ─────────────────
run('TEST 1 — les coordonnées configurées par l’admin sont affichées telles quelles', () => {
  const lines = topupBankLines(CONFIGURED);
  assert.equal(lines.length, 3);
  assert.ok(lines.some((l) => l.includes('IBAN : FR00 0000 0000 0000 0000 0000 000')));
  assert.ok(lines.some((l) => l.includes('Bénéficiaire : CODE DIALI')));
  assert.ok(lines.some((l) => l.includes('Banque : Banque de test')));
});

// ── TEST 2 : rien à afficher si ce n'est pas configuré ─────────────────────
run('TEST 2 — sans configuration (ou lecture impossible) → AUCUNE ligne affichée', () => {
  assert.deepEqual(topupBankLines(null), []);
  assert.deepEqual(topupBankLines(undefined), []);
  assert.deepEqual(topupBankLines({ ...CONFIGURED, configured: false }), []);
  assert.deepEqual(topupBankLines({ ...CONFIGURED, method: null }), []);
  // Une config vide ne produit aucune ligne (rien d'inventé).
  assert.deepEqual(
    topupBankLines({ ...CONFIGURED, method: { ...CONFIGURED.method, config: {} } }),
    [],
  );
});

// ── TEST 3 : fail-closed — dépôt impossible = message explicite ────────────
run('TEST 3 — fail-closed : un message explique pourquoi le dépôt est impossible', () => {
  const lecture = topupUnavailableMessage(null);
  assert.ok(lecture && lecture.includes('Impossible de vérifier'));

  const desactive = topupUnavailableMessage({
    ...CONFIGURED,
    enabled: false,
    reason: 'La recharge par virement est momentanément désactivée.',
  });
  assert.equal(desactive, 'La recharge par virement est momentanément désactivée.');

  const nonConfigure = topupUnavailableMessage({
    ...CONFIGURED,
    configured: false,
    method: null,
    reason: 'Les coordonnées bancaires ne sont pas encore configurées.',
  });
  assert.ok(nonConfigure && nonConfigure.includes('coordonnées bancaires'));

  // Activé ET configuré → aucun message (le dépôt peut être proposé).
  assert.equal(topupUnavailableMessage(CONFIGURED), null);
});

// ── TEST 4 : référence client — contrat de longueur (3 à 64) ───────────────
run('TEST 4 — la référence client respecte le contrat serveur (3 à 64 caractères)', () => {
  assert.equal(topupClientRefError(''), null); // facultative
  assert.equal(topupClientRefError('   '), null); // espaces = vide
  assert.ok(topupClientRefError('AB')); // < 3
  assert.equal(topupClientRefError('ABC'), null);
  assert.equal(topupClientRefError('A'.repeat(64)), null);
  assert.ok(topupClientRefError('A'.repeat(65))); // > 64
});

// ── TEST 5 : la référence client est MESURÉE après trim ─────────────────────
run('TEST 5 — la longueur est mesurée après trim (jamais de faux positif)', () => {
  assert.equal(topupClientRefError('  ABC  '), null);
  assert.ok(topupClientRefError('  AB  '));
  assert.equal(topupClientRefError(`  ${'A'.repeat(64)}  `), null);
});

console.log(`\n${passed}/5 wallet-topup tests passés.`);
if (process.exitCode) process.exit(process.exitCode);
