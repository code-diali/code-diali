#!/usr/bin/env node
/**
 * TESTS du formulaire « pack ↔ module de déploiement » (non-régression).
 *
 * MÊME PATRON que `readiness-tests.mjs` : aucune infrastructure de test côté
 * web (pas de vitest/jest) ⇒ on transpile en mémoire le module PUR
 * `src/components/admin/pack-form-state.ts` avec le compilateur TypeScript
 * déjà installé, puis on exécute les assertions via `node:assert`.
 *
 * POURQUOI CE TEST EXISTE : le formulaire d'administration des packs n'a
 * JAMAIS transmis `deploymentModuleId` (capacité API présente depuis
 * `734d60d`, mais champ absent du formulaire ⇒ un pack créé depuis le
 * Manager restait sans module ⇒ Roadmap en alerte réelle et provisioning
 * impossible). Ces tests verrouillent :
 *   - la PRÉ-SÉLECTION du module proposé par l'API (auto-sélection) ;
 *   - la CONSERVATION du module déjà lié (édition) ;
 *   - l'absence de choix ARBITRAIRE quand l'API ne tranche pas ;
 *   - la DISPONIBILITÉ affichée de chaque module (inactif / sans serveur).
 *
 * Usage :  node scripts/pack-form-tests.mjs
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

const logicPath = join(__dirname, '..', 'src', 'components', 'admin', 'pack-form-state.ts');
const source = readFileSync(logicPath, 'utf8');

const out = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
});

const tmpFile = join(tmpdir(), `pack-form-state-${Date.now()}.cjs`);
writeFileSync(tmpFile, out.outputText + '\n');
let mod;
try {
  mod = require(tmpFile);
} finally {
  unlinkSync(tmpFile);
}

const {
  buildPackModuleOptions,
  describeModuleSelection,
  isModuleUsableLocally,
  moduleKindLabel,
  resolveInitialModuleId,
} = mod;

// ── Helpers ──────────────────────────────────────────────────────────────
const serverOk = {
  id: 'srv-1',
  name: 'Coolify FR',
  hostname: 'coolify.example.test',
  panelProvider: 'COOLIFY',
};

function module(over = {}) {
  return {
    id: 'mod-a',
    name: 'Module A',
    code: 'A',
    kind: 'SHARED_PROJECT',
    isActive: true,
    server: serverOk,
    ...over,
  };
}

function selection(over = {}) {
  return {
    moduleId: null,
    auto: false,
    modules: [],
    reason: 'motif',
    ...over,
  };
}

let passed = 0;
// Compteur de tests exécutés (node:assert → exception au premier échec).
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  OK  ${name}`);
}

console.log('TESTS — formulaire pack ↔ module de déploiement');

test('options : le module ACTUELLEMENT lié reste sélectionnable (relation conservée)', () => {
  const opts = buildPackModuleOptions(
    [module({ id: 'mod-z', code: 'Z', isActive: false })],
    selection({
      modules: [
        {
          id: 'mod-z',
          code: 'Z',
          name: 'Module Z',
          kind: 'SHARED_PROJECT',
          associable: false,
          operational: false,
          unavailableReason: 'Module désactivé.',
        },
      ],
    }),
    'mod-z',
  );
  assert.equal(opts[0].selectable, true);
  assert.match(opts[0].hint, /Association actuelle/);
});

test('options : repli local quand l’API n’a pas répondu (module actif + Coolify)', () => {
  const opts = buildPackModuleOptions([module()], null);
  assert.equal(opts[0].selectable, true);
});

test('options : repli local marque un module sans serveur Coolify comme indisponible', () => {
  const opts = buildPackModuleOptions([module({ server: null })], null);
  assert.equal(opts[0].selectable, false);
  assert.match(opts[0].hint, /Coolify/);
});

// ── isModuleUsableLocally / moduleKindLabel / describeModuleSelection ───
test('règle locale : actif + Coolify ⇒ utilisable', () => {
  assert.equal(isModuleUsableLocally(module()), true);
  assert.equal(isModuleUsableLocally(module({ isActive: false })), false);
  assert.equal(isModuleUsableLocally(module({ server: null })), false);
});

test('libellé du type : A = projet partagé, B = projet client dédié', () => {
  assert.match(moduleKindLabel('SHARED_PROJECT'), /projet partagé/);
  assert.match(moduleKindLabel('PER_CLIENT_PROJECT'), /projet client/);
});

test('message : le verdict auto-sélectionné est explicité', () => {
  const msg = describeModuleSelection(
    selection({ moduleId: 'mod-a', auto: true, reason: 'Module A sélectionné automatiquement.' }),
  );
  assert.match(msg, /automatiquement/);
  assert.match(msg, /Vous pouvez choisir un autre module/);
});

test('message : sans auto-sélection, le motif du serveur est restitué tel quel', () => {
  const msg = describeModuleSelection(
    selection({
      moduleId: null,
      auto: false,
      reason: '2 modules opérationnels : choisissez explicitement.',
    }),
  );
  assert.match(msg, /choisissez explicitement/);
  assert.doesNotMatch(msg, /Vous pouvez choisir un autre module/);
});

// (le résumé est affiché en fin de script)


// ── resolveInitialModuleId ───────────────────────────────────────────────
test('création : le module proposé par l’API est PRÉ-SÉLECTIONNÉ', () => {
  const id = resolveInitialModuleId('', selection({ moduleId: 'mod-a', auto: true }), [module()]);
  assert.equal(id, 'mod-a');
});

test('édition : le module DÉJÀ lié est CONSERVÉ (jamais écrasé par le défaut)', () => {
  const id = resolveInitialModuleId('mod-b', selection({ moduleId: 'mod-a', auto: true }), [
    module({ id: 'mod-a' }),
    module({ id: 'mod-b' }),
  ]);
  assert.equal(id, 'mod-b');
});

test('aucun verdict exploitable ⇒ AUCUN module imposé (pas de choix arbitraire)', () => {
  const id = resolveInitialModuleId('', selection({ moduleId: null }), [module()]);
  assert.equal(id, '');
});

test('verdict API pointant un module INCONNU ⇒ aucun module (pas de valeur fantaisiste)', () => {
  const id = resolveInitialModuleId('', selection({ moduleId: 'mod-x', auto: true }), [module()]);
  assert.equal(id, '');
});

// ── buildPackModuleOptions ───────────────────────────────────────────────
test('options : un module actif + serveur Coolify est sélectionnable', () => {
  const opts = buildPackModuleOptions(
    [module()],
    selection({
      modules: [
        {
          id: 'mod-a',
          code: 'A',
          name: 'Module A',
          kind: 'SHARED_PROJECT',
          associable: true,
          operational: true,
          unavailableReason: '',
        },
      ],
    }),
  );
  assert.equal(opts.length, 1);
  assert.equal(opts[0].selectable, true);
  assert.match(opts[0].label, /Module A/);
});

test('options : un module désactivé est NON sélectionnable et son motif est affiché', () => {
  const opts = buildPackModuleOptions(
    [module({ id: 'mod-z', code: 'Z', isActive: false })],
    selection({
      modules: [
        {
          id: 'mod-z',
          code: 'Z',
          name: 'Module Z',
          kind: 'SHARED_PROJECT',
          associable: false,
          operational: false,
          unavailableReason: 'Module désactivé.',
        },
      ],
    }),
  );
  assert.equal(opts[0].selectable, false);
  assert.equal(opts[0].hint, 'Module désactivé.');
});

console.log(`\n${passed} test(s) OK — formulaire pack ↔ module de déploiement`);
