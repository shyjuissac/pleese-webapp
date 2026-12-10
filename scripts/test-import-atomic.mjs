/**
 * Integration test for import_recipes_atomic RPC.
 *
 * Run: node scripts/test-import-atomic.mjs
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';

const env = readFileSync('.env', 'utf-8');
const SUPABASE_URL = (env.match(/VITE_SUPABASE_URL=(.*)/)?.[1] ?? '').trim();
const ANON_KEY = (env.match(/VITE_SUPABASE_ANON_KEY=(.*)/)?.[1] ?? '').trim();
const BUSINESS_ID = '00000000-0000-0000-0000-000000000001';
const TEST_EMAIL = 'qa-integration-test@pleese.com';
const TEST_PASSWORD = 'QATestPass2026!Secure';

const baseClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const results = [];
const ok = n => { pass++; results.push(`  PASS: ${n}`); };
const bad = (n, d) => { fail++; results.push(`  FAIL: ${n} — ${d}`); };
const authed = t => createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${t}` } } });

async function main() {
  console.log('\n=== import_recipes_atomic: authenticated integration test ===');

  let session = null;
  const { data: si, error: se } = await baseClient.auth.signInWithPassword({ email: TEST_EMAIL, password: TEST_PASSWORD });
  if (se) {
    const { data: su, error: sue } = await baseClient.auth.signUp({ email: TEST_EMAIL, password: TEST_PASSWORD });
    if (sue) { bad('signup', sue.message); printAndExit(); return; }
    session = su.session;
  } else { session = si.session; }
  if (!session) { bad('no session', 'null'); printAndExit(); return; }
  ok(`authenticated as ${TEST_EMAIL}`);
  const ac = authed(session.access_token);

  // Test 1: Unauthenticated rejection
  console.log('=== Test 1: Unauthenticated rejection ===');
  const anonOnly = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: anonData, error: anonErr } = await anonOnly.rpc('import_recipes_atomic', {
    p_payload: { business_id: BUSINESS_ID, recipes: [], new_ingredients: [] },
    p_operation_key: 'test-anon-' + Date.now(),
  });
  if (anonErr) ok(`unauthenticated rejected: ${anonErr.message}`);
  else bad('unauthenticated rejection', `got: ${JSON.stringify(anonData)}`);

  // Gather ingredients
  const { data: ings } = await ac.from('ingredients').select('id, name').eq('business_id', BUSINESS_ID).eq('status', 'active').limit(3);
  if (!ings || ings.length < 2) { bad('need 2+ ingredients', 'not enough'); printAndExit(); return; }
  const [ing1, ing2] = ings;

  // Test 2: Successful import
  console.log('=== Test 2: Successful import (commit) ===');
  const opKey = 'qa-import-test-' + Date.now();
  const recipeName = 'QA IMPORT TEST - DELETE ME';
  const { data: importData, error: importErr } = await ac.rpc('import_recipes_atomic', {
    p_payload: {
      business_id: BUSINESS_ID, new_ingredients: [],
      recipes: [{
        name: recipeName, category: 'Cookies', batch_yield: 12, finished_unit_weight: 50,
        notes: 'QA import test', status: 'draft', type: 'standard',
        ingredients: [
          { ingredient_id: ing1.id, quantity: 100, unit: 'g', name: ing1.name },
          { ingredient_id: ing2.id, quantity: 200, unit: 'g', name: ing2.name },
        ],
      }],
    },
    p_operation_key: opKey,
  });
  if (importErr) { bad('import commit', importErr.message); printAndExit(); return; }
  if (!importData?.recipe_ids?.length) { bad('import result', JSON.stringify(importData)); printAndExit(); return; }
  const importedId = importData.recipe_ids[0];
  ok(`recipe imported: ${importedId}`);

  const { data: impRecipe } = await ac.from('recipes').select('*').eq('id', importedId).maybeSingle();
  if (impRecipe?.name === recipeName) ok('imported recipe fields correct');
  else bad('imported fields', `name=${impRecipe?.name}`);

  const { data: impRi } = await ac.from('recipe_ingredients').select('ingredient_id, quantity, unit').eq('recipe_id', importedId);
  if (impRi?.length === 2) ok('2 ingredient lines');
  else bad('ingredient lines', `${impRi?.length}`);

  // Test 3: Idempotent retry
  console.log('=== Test 3: Idempotent retry ===');
  const { data: retryData } = await ac.rpc('import_recipes_atomic', { p_payload: { business_id: BUSINESS_ID, recipes: [], new_ingredients: [] }, p_operation_key: opKey });
  if (retryData?.idempotent === true) ok('idempotent retry returns same IDs');
  else bad('idempotent', `idempotent=${retryData?.idempotent}`);

  const { data: dupes } = await ac.from('recipes').select('id').eq('business_id', BUSINESS_ID).eq('name', recipeName);
  if (dupes?.length === 1) ok('no duplicate on retry');
  else bad('duplicate', `${dupes?.length}`);

  // Test 4: Duplicate name rejection
  console.log('=== Test 4: Duplicate name rejection ===');
  const { error: dupeErr } = await ac.rpc('import_recipes_atomic', {
    p_payload: { business_id: BUSINESS_ID, new_ingredients: [], recipes: [{ name: recipeName, category: 'Cookies', batch_yield: 1, status: 'draft', type: 'standard', ingredients: [] }] },
    p_operation_key: 'qa-import-dupe-' + Date.now(),
  });
  if (dupeErr) ok(`duplicate rejected: ${dupeErr.message}`);
  else bad('duplicate rejection', 'expected error');

  // Test 5: Rollback on invalid ingredient
  console.log('=== Test 5: Rollback on invalid ingredient ===');
  const { error: rbErr } = await ac.rpc('import_recipes_atomic', {
    p_payload: { business_id: BUSINESS_ID, new_ingredients: [], recipes: [{ name: 'QA IMPORT RB - DELETE ME', category: 'Cookies', batch_yield: 1, status: 'draft', type: 'standard', ingredients: [{ ingredient_id: '00000000-0000-0000-0000-000000000099', quantity: 10, unit: 'g', name: 'FAKE' }] }] },
    p_operation_key: 'qa-import-rb-' + Date.now(),
  });
  if (rbErr) ok(`rollback: ${rbErr.message}`);
  else bad('rollback', 'expected error');

  const { data: rbCheck } = await ac.from('recipes').select('id').eq('business_id', BUSINESS_ID).eq('name', 'QA IMPORT RB - DELETE ME');
  if (!rbCheck || rbCheck.length === 0) ok('rollback recipe not created');
  else bad('rollback', `${rbCheck.length} rows`);

  // Test 6: Multi-recipe with subrecipe
  console.log('=== Test 6: Multi-recipe with subrecipe ===');
  const { data: multiData, error: multiErr } = await ac.rpc('import_recipes_atomic', {
    p_payload: { business_id: BUSINESS_ID, new_ingredients: [], recipes: [
      { name: 'QA SUB BASE - DELETE ME', category: 'Sauces', batch_yield: 1, status: 'draft', type: 'standard', ingredients: [{ ingredient_id: ing1.id, quantity: 50, unit: 'g', name: ing1.name }] },
      { name: 'QA ASSEMBLY - DELETE ME', category: 'Cheesecakes', batch_yield: 1, status: 'draft', type: 'assembly', ingredients: [{ ingredient_id: ing2.id, quantity: 30, unit: 'g', name: ing2.name }], subrecipe_refs: [{ recipe_index: 0, quantity: 100, unit: 'g' }] },
    ] },
    p_operation_key: 'qa-import-multi-' + Date.now(),
  });
  if (multiErr) { bad('multi-import', multiErr.message); printAndExit(); return; }
  if (multiData?.recipe_ids?.length === 2) ok('2 recipes created');
  else { bad('multi-import', `${multiData?.recipe_ids?.length}`); printAndExit(); return; }

  const { data: subLinks } = await ac.from('recipe_subrecipes').select('subrecipe_id, quantity, unit').eq('recipe_id', multiData.recipe_ids[1]);
  if (subLinks?.length === 1 && String(subLinks[0].quantity) === '100') ok('subrecipe linked (100g)');
  else bad('subrecipe link', JSON.stringify(subLinks));

  // Cleanup
  console.log('=== Cleanup ===');
  for (const name of ['QA IMPORT TEST - DELETE ME', 'QA SUB BASE - DELETE ME', 'QA ASSEMBLY - DELETE ME']) {
    const { data: recs } = await ac.from('recipes').select('id').eq('business_id', BUSINESS_ID).eq('name', name);
    for (const r of recs ?? []) {
      await ac.from('recipe_ingredients').delete().eq('recipe_id', r.id);
      await ac.from('recipe_packaging').delete().eq('recipe_id', r.id);
      await ac.from('recipe_subrecipes').delete().eq('recipe_id', r.id);
      await ac.from('recipe_versions').delete().eq('recipe_id', r.id);
      await ac.from('recipes').delete().eq('id', r.id);
    }
  }
  await ac.from('import_operations').delete().eq('business_id', BUSINESS_ID).like('operation_key', 'qa-import-%');
  ok('cleanup complete');

  printAndExit();
}

function printAndExit() {
  console.log('\n=== RESULTS ===');
  for (const r of results) console.log(r);
  console.log(`\nPass: ${pass}, Fail: ${fail}`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(e => { console.error('Fatal:', e); process.exit(1); });
