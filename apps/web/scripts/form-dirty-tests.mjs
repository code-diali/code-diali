#!/usr/bin/env node
/**
 * TESTS — « Modifications non enregistrées » (Chantier B).
 *
 * MÊME PATRON que `readiness-tests.mjs` / `pack-form-tests.mjs` : aucune
 * infrastructure de test web (pas de vitest/jest) → on transpile en mémoire le
 * module PUR `src/lib/form-dirty.ts` avec le compilateur TypeScript déjà
 * installé, puis on exécute les assertions via `node:assert`.
 *
 * POURQUOI CE TEST EXISTE : l'avertissement « Modifications non enregistrées »
 * s'affichait SANS aucune modification de l'utilisateur. Les onglets de
 * l'éditeur produit comparaient l'état du formulaire à la prop `product`
 * (rechargée par le parent) et non aux valeurs INITIALES chargées, et
 * certaines comparaisons mélangeaient deux représentations de la même valeur
 * (chaîne `'0'` vs chaîne vide pour un prix nul) — d'où un écart imaginaire
 * dès l'ouverture.
 *
 * Ces tests verrouillent les 7 comportements exigés :
 *  1. ouverture sans modification → aucun avertissement ;
 *  2. chargement asynchrone → aucun faux avertissement ;
 *  3. modification d'un champ → avertissement ;
 *  4. modification puis retour à la valeur initiale → aucun avertissement ;
 *  5. enregistrement réussi → aucun avertissement ;
 *  6. échec de sauvegarde → modifications toujours signalées ;
 *  7. plusieurs onglets → état indépendant et correct par onglet.
 *
 * Usage :  node scripts/form-dirty-tests.mjs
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

const logicPath = join(__dirname, '..', 'src', 'lib', 'form-dirty.ts');
const source = readFileSync(logicPath, 'utf8');

const out = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
});

const tmpFile = join(tmpdir(), `form-dirty-${Date.now()}.cjs`);
writeFileSync(tmpFile, out.outputText + '\n');
let mod;
try {
  mod = require(tmpFile);
} finally {
  unlinkSync(tmpFile);
}

const { createDirtyModel, createDirtyRegistry, deepEqual } = mod;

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

// ── deepEqual : structures imbriquées, listes, null ───────────────────────
run('deepEqual — objets imbriqués, listes et valeurs nulles', () => {
  assert.equal(deepEqual({ a: 1, b: { c: [1, 2, null] } }, { a: 1, b: { c: [1, 2, null] } }), true);
  assert.equal(deepEqual({ a: 1 }, { a: 2 }), false);
  assert.equal(deepEqual({ a: [1, 2] }, { a: [2, 1] }), false);
  assert.equal(deepEqual({ a: [1, 2] }, { a: [1, 2, 3] }), false);
  // null ≠ undefined : une valeur effacée est une MODIFICATION.
  assert.equal(deepEqual({ a: null }, { a: undefined }), false);
  assert.equal(deepEqual({ a: null }, { a: null }), true);
  // Clés différentes → valeurs différentes.
  assert.equal(deepEqual({ a: 1 }, { b: 1 }), false);
});

// ── TEST 1 : ouverture sans modification → aucun avertissement ────────────
run('TEST 1 — ouverture sans modification : aucun avertissement', () => {
  const loaded = { name: 'Hébergement', price: null, tags: ['a'], meta: { x: 1 } };
  const model = createDirtyModel(loaded);
  assert.equal(model.isDirty(), false, 'l’ouverture ne doit rien signaler');
  // Un re-render sans saisie ne change rien.
  model.setCurrent({ ...loaded });
  assert.equal(model.isDirty(), false);
});

// ── TEST 2 : chargement asynchrone → aucun faux avertissement ────────────
run('TEST 2 — chargement asynchrone : aucun faux avertissement', () => {
  // Le formulaire est monté AVANT que les données n'arrivent (état initial vide).
  const model = createDirtyModel({ name: '', price: null });
  assert.equal(model.isDirty(), false, 'l’état initial vide n’est pas une modification');
  // Les données arrivent : la RÉFÉRENCE devient la valeur chargée.
  const loaded = { name: 'Hébergement', price: null };
  model.setBaseline(loaded);
  model.setCurrent(loaded);
  assert.equal(model.isDirty(), false, 'l’hydratation ne doit pas signaler de modification');
});

// ── TEST 3 : modification d'un champ → avertissement ─────────────────────
run('TEST 3 — modification d’un champ : avertissement', () => {
  const model = createDirtyModel({ name: 'Hébergement' });
  model.setCurrent({ name: 'Hébergement Pro' });
  assert.equal(model.isDirty(), true, 'une valeur modifiée doit être signalée');
  // Une liste modifiée est aussi une modification.
  const list = createDirtyModel({ items: ['a', 'b'] });
  list.setCurrent({ items: ['a', 'b', 'c'] });
  assert.equal(list.isDirty(), true, 'une liste modifiée doit être signalée');
  // Un objet imbriqué modifié aussi.
  const nested = createDirtyModel({ cfg: { a: 1, b: { c: 2 } } });
  nested.setCurrent({ cfg: { a: 1, b: { c: 3 } } });
  assert.equal(nested.isDirty(), true, 'un champ imbriqué modifié doit être signalé');
});

// ── TEST 4 : retour à la valeur initiale → aucun avertissement ───────────
run('TEST 4 — modification puis retour à la valeur initiale : aucun avertissement', () => {
  const model = createDirtyModel({ name: 'Hébergement', price: null });
  model.setCurrent({ name: 'Autre', price: null });
  assert.equal(model.isDirty(), true);
  model.setCurrent({ name: 'Hébergement', price: null });
  assert.equal(model.isDirty(), false, 'le retour à la valeur initiale annule l’avertissement');
});

// ── TEST 5 : enregistrement réussi → aucun avertissement ─────────────────
run('TEST 5 — enregistrement réussi : aucun avertissement', () => {
  const model = createDirtyModel({ name: 'Hébergement' });
  model.setCurrent({ name: 'Hébergement Pro' });
  assert.equal(model.isDirty(), true);
  model.markSaved();
  assert.equal(model.isDirty(), false, 'après un enregistrement réussi, l’onglet est propre');
  // Une nouvelle saisie est à nouveau signalée (le suivi continue).
  model.setCurrent({ name: 'Hébergement Premium' });
  assert.equal(model.isDirty(), true);
});

// ── TEST 6 : échec de sauvegarde → modifications toujours signalées ───────
run('TEST 6 — échec de sauvegarde : les modifications restent signalées', () => {
  const model = createDirtyModel({ name: 'Hébergement' });
  model.setCurrent({ name: 'Hébergement Pro' });
  model.markFailed();
  assert.equal(model.isDirty(), true, 'un échec ne doit PAS effacer les modifications');
  // Un nouvel essai réussi nettoie alors l’état.
  model.markSaved();
  assert.equal(model.isDirty(), false);
});

// ── TEST 7 : plusieurs onglets → état indépendant par onglet ──────────────
run('TEST 7 — plusieurs onglets : état indépendant et correct par onglet', () => {
  const registry = createDirtyRegistry();
  registry.set('general', false);
  assert.equal(registry.hasDirty(), false, 'aucun onglet sale au départ');
  assert.equal(registry.get('general'), false);

  registry.set('general', true);
  assert.equal(registry.get('general'), true, 'l’onglet general est sale');
  assert.equal(registry.get('vitrine'), false, 'l’onglet vitrine reste propre');
  assert.equal(registry.hasDirty(), true);

  // Un autre onglet devient sale : les deux le restent, indépendamment.
  registry.set('vitrine', true);
  assert.deepEqual(registry.dirtyKeys().sort(), ['general', 'vitrine']);

  // L'un repasse propre : l'autre reste sale.
  registry.set('general', false);
  assert.equal(registry.get('general'), false);
  assert.equal(registry.get('vitrine'), true, 'l’onglet vitrine reste sale');
  assert.deepEqual(registry.dirtyKeys(), ['vitrine']);

  // Un onglet DÉMONTÉ est oublié : son drapeau ne bloque plus la navigation.
  registry.forget('vitrine');
  assert.equal(registry.hasDirty(), false, 'un onglet démonté ne bloque plus la navigation');
});

console.log(`\n${passed}/8 form-dirty tests passés.`);
if (process.exitCode) process.exit(process.exitCode);
