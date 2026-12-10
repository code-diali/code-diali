#!/usr/bin/env node
/**
 * TESTS — « Moyens de paiement en attente de configuration » (Chantier C).
 *
 * MÊME PATRON que `form-dirty-tests.mjs` / `audit-log-tests.mjs` : aucune
 * infrastructure de test web (pas de vitest/jest) → on transpile en mémoire le
 * module PUR `src/lib/payment-methods.ts` avec le compilateur TypeScript déjà
 * installé, puis on exécute les assertions via `node:assert`.
 *
 * POURQUOI CE TEST EXISTE : la carte bancaire (sans prestataire intégré) doit
 * être VISIBLE au client comme « en attente de configuration » — et non
 * masquée silencieusement — tout en restant JAMAIS sélectionnable et sans
 * JAMAIS bloquer le virement bancaire ni le solde du portefeuille.
 *
 * Ces tests verrouillent les 6 comportements exigés :
 *  1. séparation utilisables / en attente ;
 *  2. un moyen en attente n'est JAMAIS présélectionné ;
 *  3. le choix courant utilisable est conservé ;
 *  4. sans moyen utilisable → aucun moyen présélectionné ('') ;
 *  5. la carte en attente ne bloque JAMAIS le virement ;
 *  6. le libellé public contient « En attente de configuration ».
 *
 * Usage :  node scripts/payment-methods-tests.mjs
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

const logicPath = join(__dirname, '..', 'src', 'lib', 'payment-methods.ts');
const source = readFileSync(logicPath, 'utf8');

const out = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
});

const tmpFile = join(tmpdir(), `payment-methods-${Date.now()}.cjs`);
writeFileSync(tmpFile, out.outputText + '\n');
let mod;
try {
  mod = require(tmpFile);
} finally {
  unlinkSync(tmpFile);
}

const {
  defaultPaymentMethodId,
  isSelectablePaymentMethod,
  pendingPaymentLabel,
  splitPaymentMethods,
} = mod;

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

const CARD_PENDING = {
  id: 'card-1',
  name: 'Carte bancaire',
  type: 'CARD',
  pending: true,
  pendingReason: 'aucun fournisseur de carte n’est intégré',
};
const TRANSFER = {
  id: 'vir-1',
  name: 'Virement bancaire',
  type: 'BANK_TRANSFER',
  config: { iban: 'FR00 0000 0000' },
};

// ── TEST 1 : séparation utilisables / en attente ───────────────────────────
run('TEST 1 — séparation : les moyens en attente ne sont PAS des moyens utilisables', () => {
  const { usable, pending } = splitPaymentMethods([CARD_PENDING, TRANSFER]);
  assert.deepEqual(usable.map((m) => m.id), ['vir-1']);
  assert.deepEqual(pending.map((m) => m.id), ['card-1']);
  assert.equal(isSelectablePaymentMethod(CARD_PENDING), false);
  assert.equal(isSelectablePaymentMethod(TRANSFER), true);
  // Liste vide / absente : aucune erreur, aucun moyen.
  assert.deepEqual(splitPaymentMethods(null), { usable: [], pending: [] });
  assert.deepEqual(splitPaymentMethods(undefined), { usable: [], pending: [] });
});

// ── TEST 2 : jamais de présélection d'un moyen en attente ──────────────────
run('TEST 2 — un moyen « en attente de configuration » n’est JAMAIS présélectionné', () => {
  // La carte arrive en PREMIER : elle ne doit pas devenir le choix par défaut.
  assert.equal(defaultPaymentMethodId([CARD_PENDING, TRANSFER]), 'vir-1');
  assert.equal(defaultPaymentMethodId([CARD_PENDING]), '');
  // Un choix courant « en attente » est remplacé par un moyen utilisable.
  assert.equal(defaultPaymentMethodId([CARD_PENDING, TRANSFER], 'card-1'), 'vir-1');
});

// ── TEST 3 : le choix courant utilisable est conservé ─────────────────────
run('TEST 3 — le choix courant utilisable est conservé', () => {
  assert.equal(defaultPaymentMethodId([TRANSFER, CARD_PENDING], 'vir-1'), 'vir-1');
  assert.equal(defaultPaymentMethodId([TRANSFER], 'vir-1'), 'vir-1');
});

// ── TEST 4 : aucun moyen utilisable → aucune présélection ─────────────────
run('TEST 4 — sans moyen utilisable, aucun moyen n’est présélectionné', () => {
  assert.equal(defaultPaymentMethodId([]), '');
  assert.equal(defaultPaymentMethodId(null, 'vir-1'), '');
  assert.equal(defaultPaymentMethodId([CARD_PENDING], 'card-1'), '');
});

// ── TEST 5 : la carte en attente ne bloque JAMAIS le virement ──────────────
run('TEST 5 — la carte en attente ne bloque JAMAIS le virement (ni le solde)', () => {
  const { usable } = splitPaymentMethods([CARD_PENDING, TRANSFER]);
  assert.equal(usable.length, 1);
  assert.equal(usable[0].id, 'vir-1');
  assert.equal(defaultPaymentMethodId([CARD_PENDING, TRANSFER]), 'vir-1');
});

// ── TEST 6 : libellé public « En attente de configuration » ────────────────
run('TEST 6 — le libellé public contient « En attente de configuration »', () => {
  const label = pendingPaymentLabel(CARD_PENDING);
  assert.ok(label.includes('En attente de configuration'));
  assert.ok(label.includes('aucun fournisseur de carte'));
  // Sans raison : le libellé reste explicite.
  assert.equal(
    pendingPaymentLabel({ id: 'x', name: 'Carte', type: 'CARD', pending: true }),
    'En attente de configuration',
  );
});

console.log(`\n${passed}/6 payment-methods tests passés.`);
if (process.exitCode) process.exit(process.exitCode);
