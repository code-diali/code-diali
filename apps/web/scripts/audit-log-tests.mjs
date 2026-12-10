#!/usr/bin/env node
/**
 * TESTS — Journal d'audit : chargement initial + absence de boucle (Chantier A).
 *
 * MÊME PATRON que `readiness-tests.mjs` / `pack-form-tests.mjs` : aucune
 * infrastructure de test web (pas de vitest/jest) → on transpile en mémoire le
 * module PUR `src/lib/audit-log-loader.ts` avec le compilateur TypeScript déjà
 * installé, puis on exécute les assertions via `node:assert`.
 *
 * POURQUOI CE TEST EXISTE : le journal d'audit s'affichait VIDE à l'ouverture.
 * La page déclenchait son chargement dans un effet dépendant de
 * `[resourceType, action]` alors que le corps de l'effet testait
 * `phase === 'ready'` : au montage `phase` vaut `'loading'` (session admin
 * asynchrone) → l'appel API n'était JAMAIS émis, et les événements
 * n'apparaissaient qu'après une modification du type de ressource.
 *
 * Ces tests verrouillent :
 *  - le chargement initial EXACTEMENT une fois, sans interaction ;
 *  - aucun appel avant que la session soit prête / sans jeton (fail-closed) ;
 *  - aucune requête REDONDANTE (mêmes filtres + même page) ;
 *  - les filtres (type de ressource / action) déclenchent bien un rechargement ;
 *  - la pagination et le rafraîchissement manuel restent fonctionnels.
 *
 * Usage :  node scripts/audit-log-tests.mjs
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

const logicPath = join(__dirname, '..', 'src', 'lib', 'audit-log-loader.ts');
const source = readFileSync(logicPath, 'utf8');

const out = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
});

const tmpFile = join(tmpdir(), `audit-log-loader-${Date.now()}.cjs`);
writeFileSync(tmpFile, out.outputText + '\n');
let mod;
try {
  mod = require(tmpFile);
} finally {
  unlinkSync(tmpFile);
}

const {
  DEFAULT_AUDIT_FILTERS,
  auditRequestKey,
  initialAuditPlanState,
  planAuditLoad,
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

const READY = { phase: 'ready', token: 'tok-1', perPage: 50 };
const FILTERS = { resourceType: '', action: '' };

// ── TEST 1 : ouverture → UN chargement initial, sans interaction ─────────
run('TEST 1 — ouverture : le chargement initial est effectué (une seule fois)', () => {
  let state = initialAuditPlanState();

  // 1er rendu : la session admin est encore en cours ('loading').
  const during = planAuditLoad(state, { ...READY, phase: 'loading', filters: FILTERS, page: 1 });
  assert.equal(during.request, null, 'aucun appel tant que la session charge');
  state = during.state;

  // 2e rendu : la session est prête → le journal DOIT se charger.
  const ready = planAuditLoad(state, { ...READY, filters: FILTERS, page: 1 });
  assert.ok(ready.request, 'le chargement initial doit être déclenché à l’ouverture');
  assert.equal(ready.request.page, 1);
  assert.equal(ready.request.perPage, 50);
  assert.equal(ready.request.resourceType, undefined, 'aucun filtre par défaut');
  assert.equal(ready.request.action, undefined, 'aucun filtre par défaut');
  state = ready.state;

  // 3e rendu (re-render sans changement) : AUCUN nouvel appel.
  const again = planAuditLoad(state, { ...READY, filters: FILTERS, page: 1 });
  assert.equal(again.request, null, 'pas de requête redondante après le chargement initial');
});

// ── TEST 2 : fail-closed — pas de jeton / session refusée ────────────────
run('TEST 2 — session refusée ou jeton vide : AUCUN appel (fail-closed)', () => {
  const state = initialAuditPlanState();
  const denied = planAuditLoad(state, {
    ...READY,
    phase: 'denied',
    filters: FILTERS,
    page: 1,
  });
  assert.equal(denied.request, null, 'session refusée → aucun appel');
  const noToken = planAuditLoad(state, {
    ...READY,
    token: '',
    filters: FILTERS,
    page: 1,
  });
  assert.equal(noToken.request, null, 'jeton vide → aucun appel');
});

// ── TEST 3 : les filtres déclenchent un rechargement, et un seul ─────────
run('TEST 3 — changer un filtre recharge une fois, avec le filtre transmis', () => {
  let state = initialAuditPlanState();
  const first = planAuditLoad(state, { ...READY, filters: FILTERS, page: 1 });
  assert.ok(first.request);
  state = first.state;

  const byType = planAuditLoad(state, {
    ...READY,
    filters: { resourceType: 'user', action: '' },
    page: 1,
  });
  assert.ok(byType.request, 'un nouveau filtre doit recharger le journal');
  assert.equal(byType.request.resourceType, 'user');
  assert.equal(byType.request.action, undefined);
  state = byType.state;

  const byAction = planAuditLoad(state, {
    ...READY,
    filters: { resourceType: 'user', action: 'user.promote' },
    page: 1,
  });
  assert.ok(byAction.request, 'un nouveau filtre doit recharger le journal');
  assert.equal(byAction.request.action, 'user.promote');
  state = byAction.state;

  const same = planAuditLoad(state, {
    ...READY,
    filters: { resourceType: 'user', action: 'user.promote' },
    page: 1,
  });
  assert.equal(same.request, null, 'mêmes filtres → aucune requête redondante');
});

// ── TEST 4 : la pagination recharge la bonne page ─────────────────────────
run('TEST 4 — pagination : la page demandée est rechargée', () => {
  let state = initialAuditPlanState();
  const p1 = planAuditLoad(state, { ...READY, filters: FILTERS, page: 1 });
  assert.ok(p1.request);
  state = p1.state;

  const p2 = planAuditLoad(state, { ...READY, filters: FILTERS, page: 2 });
  assert.ok(p2.request, 'la page 2 doit être chargée');
  assert.equal(p2.request.page, 2);
  state = p2.state;

  const backToP1 = planAuditLoad(state, { ...READY, filters: FILTERS, page: 1 });
  assert.ok(backToP1.request, 'un retour à la page 1 recharge la page 1');
  assert.equal(backToP1.request.page, 1);
});

// ── TEST 5 : le rafraîchissement manuel force une requête ────────────────
run('TEST 5 — rafraîchissement manuel : une requête est ré-émise', () => {
  let state = initialAuditPlanState();
  const first = planAuditLoad(state, { ...READY, filters: FILTERS, page: 1 });
  state = first.state;
  const forced = planAuditLoad(state, {
    ...READY,
    filters: FILTERS,
    page: 1,
    force: true,
  });
  assert.ok(forced.request, 'le rafraîchissement manuel doit ré-émettre la requête');
  assert.equal(forced.request.page, 1);
});

// ── TEST 6 : la clé d'identité distingue bien page / filtres / taille ─────
run('TEST 6 — la clé de requête distingue filtres, page et taille de page', () => {
  const base = auditRequestKey(FILTERS, 1, 50);
  assert.notEqual(base, auditRequestKey({ ...FILTERS, resourceType: 'user' }, 1, 50));
  assert.notEqual(base, auditRequestKey({ ...FILTERS, action: 'user.promote' }, 1, 50));
  assert.notEqual(base, auditRequestKey(FILTERS, 2, 50));
  assert.notEqual(base, auditRequestKey(FILTERS, 1, 200));
  assert.equal(base, auditRequestKey(FILTERS, 1, 50));
});

// ── TEST 7 : les filtres par défaut sont bien « aucun filtre » ───────────
run('TEST 7 — les filtres par défaut ne filtrent rien', () => {
  assert.equal(DEFAULT_AUDIT_FILTERS.resourceType, '');
  assert.equal(DEFAULT_AUDIT_FILTERS.action, '');
});

console.log(`\n${passed}/7 audit-log tests passés.`);
if (process.exitCode) process.exit(process.exitCode);
