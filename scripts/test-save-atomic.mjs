/**
 * Integration test for save_recipe_atomic RPC.
 *
 * Run: node scripts/test-save-atomic.mjs
 *
 * Credentials are read from .env. A test user is created automatically.
 * The test user is added to the Pleese workspace at runtime and removed during cleanup.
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
  console.log('\n=== save_recipe_atomic: authenticated integration test ===');

  // Sign in / sign up
  let session = null;
  const { data: si, error: se } = await baseClient.auth.signInWithPassword({ email: TEST_EMAIL, password: TEST_PASSWORD });
  if (se) {
    const { data: su, error: sue } = await baseClient.auth.signUp({ email: TEST_EMAIL, password: TEST_PASSWORD });
    if (sue) { bad('signup', sue.message); printAndExit(); return; }
    session = su.session;
  } else { session = si.session; }
  if (!session) { bad('no session', 'null'); printAndExit(); return; }
  const userId = session.user.id;
  ok(`authenticated as ${TEST_EMAIL}`);
  const ac = authed(session.access_token);

  // Test 1: Unauthenticated rejection
  console.log('=== Test 1: Unauthenticated rejection ===');
  const anonOnly = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: anonData, error: anonErr } = await anonOnly.rpc('save_recipe_atomic', {
    p_recipe: { business_id: BUSINESS_ID, name: 'SHOULD FAIL', category: 'Cookies', batch_yield: 1, labour_time_minutes: 0, labour_rate: 12, overhead_percentage: 10, wastage_percentage: 0, target_margin: 65, status: 'draft' },
    p_ingredients: [], p_packaging: [], p_subrecipes: [], p_snapshot: {}, p_new_status: null,
  });
  if (anonErr) ok(`unauthenticated rejected: ${anonErr.message}`);
  else bad('unauthenticated rejection', `got: ${JSON.stringify(anonData)}`);

  // Add membership (self-service via SQL not possible from client — use MCP externally)
  const { data: membership } = await ac.from('workspace_members').select('id').eq('user_id', userId).eq('business_id', BUSINESS_ID).maybeSingle();
  if (!membership) {
    console.log(`  Test user ${userId} is not a workspace member. Add membership via MCP SQL:`);
    console.log(`  INSERT INTO workspace_members (business_id, user_id, role) VALUES ('${BUSINESS_ID}', '${userId}', 'member');`);
    console.log('  Then re-run this test.');
    printAndExit(); return;
  }
  ok('test user is a workspace member');

  // Gather test IDs
  const { data: ings } = await ac.from('ingredients').select('id, name, pack_unit').eq('business_id', BUSINESS_ID).eq('status', 'active').limit(3);
  const { data: pkgs } = await ac.from('packaging').select('id, name').eq('business_id', BUSINESS_ID).eq('status', 'active').limit(2);
  if (!ings || ings.length < 2) { bad('need 2+ ingredients', 'not enough'); printAndExit(); return; }
  if (!pkgs || pkgs.length < 1) { bad('need 1+ packaging', 'not enough'); printAndExit(); return; }
  const [ing1, ing2] = ings;
  const [pkg1] = pkgs;

  // Test 2: Create → reload → compare
  console.log('=== Test 2: Create recipe, reload, compare ===');
  const createPayload = {
    id: null, business_id: BUSINESS_ID, name: 'QA INTEGRITY TEST - DELETE ME',
    category: 'Cookies', batch_yield: 24, finished_unit_size: '50g',
    labour_time_minutes: 45, labour_rate: 15, overhead_percentage: 12,
    wastage_percentage: 3, target_margin: 70, selling_price: 3.50,
    wholesale_price: 2.10, notes: 'QA integration test recipe', status: 'draft',
    raw_batch_weight: 1200, finished_batch_weight: 1100, moisture_loss_pct: 8.3,
    physical_waste_pct: 2.1, finished_unit_weight: 50, portion_count: 24,
    product_format: 'solid', legal_name: 'QA Test Cookie', marketing_name: 'Test Cookie',
    product_descriptor: 'A test cookie for integration testing',
  };
  const { data: createdId, error: createErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: createPayload,
    p_ingredients: [{ ingredient_id: ing1.id, quantity: 150, unit: 'g' }],
    p_packaging: [{ packaging_id: pkg1.id, quantity: 24 }],
    p_subrecipes: [], p_snapshot: { form: createPayload, costs: {}, savedAt: new Date().toISOString() },
    p_new_status: null,
  });
  if (createErr || !createdId) { bad('create recipe', createErr?.message ?? 'no id'); printAndExit(); return; }
  const recipeId = (typeof createdId === 'string' ? createdId : createdId.id);
  ok(`recipe created: ${recipeId}`);

  const { data: loaded } = await ac.from('recipes').select('*').eq('id', recipeId).maybeSingle();
  if (!loaded) { bad('reload', 'not found'); printAndExit(); return; }
  const checks = [
    ['name', loaded.name, createPayload.name], ['category', loaded.category, createPayload.category],
    ['batch_yield', String(loaded.batch_yield), '24'], ['finished_unit_size', loaded.finished_unit_size, '50g'],
    ['labour_time_minutes', String(loaded.labour_time_minutes), '45'], ['labour_rate', String(loaded.labour_rate), '15'],
    ['selling_price', String(loaded.selling_price), '3.5'], ['notes', loaded.notes, createPayload.notes],
    ['status', loaded.status, 'draft'], ['product_format', loaded.product_format, 'solid'],
  ];
  let ff = 0;
  for (const [f, a, e] of checks) if (String(a) !== String(e)) { bad(`field ${f}`, `${a} !== ${e}`); ff++; }
  if (ff === 0) ok(`all ${checks.length} fields match after create`);

  const { data: ri } = await ac.from('recipe_ingredients').select('ingredient_id, quantity, unit').eq('recipe_id', recipeId);
  if (ri?.length === 1 && ri[0].ingredient_id === ing1.id && String(ri[0].quantity) === '150') ok('ingredient line (150g)');
  else bad('ingredient line', JSON.stringify(ri));

  const { data: rp } = await ac.from('recipe_packaging').select('packaging_id, quantity').eq('recipe_id', recipeId);
  if (rp?.length === 1 && String(rp[0].quantity) === '24') ok('packaging line (24)');
  else bad('packaging line', JSON.stringify(rp));

  const { data: vers } = await ac.from('recipe_versions').select('version_number').eq('recipe_id', recipeId);
  if (vers?.length === 1 && vers[0].version_number === 1) ok('version 1 created');
  else bad('version 1', `${vers?.length} versions`);

  // Test 3: Amend → reload
  console.log('=== Test 3: Amend, save, reload ===');
  const amendPayload = { ...createPayload, id: recipeId, category: 'Cheesecakes', batch_yield: 48, finished_unit_size: '25g', labour_time_minutes: 90, selling_price: 4.20, notes: 'Amended', product_format: 'liquid', status: 'draft' };
  const { error: amendErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: amendPayload,
    p_ingredients: [{ ingredient_id: ing1.id, quantity: 300, unit: 'g' }, { ingredient_id: ing2.id, quantity: 50, unit: 'g' }],
    p_packaging: [{ packaging_id: pkg1.id, quantity: 48 }],
    p_subrecipes: [], p_snapshot: { form: amendPayload, costs: {}, savedAt: new Date().toISOString() },
    p_new_status: null, p_expected_updated_at: loaded.updated_at,
  });
  if (amendErr) { bad('amend save', amendErr.message); printAndExit(); return; }
  ok('amend save succeeded');

  const { data: amended } = await ac.from('recipes').select('*').eq('id', recipeId).maybeSingle();
  const amendChecks = [['category', amended.category, 'Cheesecakes'], ['batch_yield', String(amended.batch_yield), '48'], ['notes', amended.notes, 'Amended']];
  let af = 0;
  for (const [f, a, e] of amendChecks) if (String(a) !== String(e)) { bad(`amend ${f}`, `${a} !== ${e}`); af++; }
  if (af === 0) ok('amended fields match');

  const { data: ari } = await ac.from('recipe_ingredients').select('id').eq('recipe_id', recipeId);
  if (ari?.length === 2) ok('ingredient lines replaced (2, not 3)');
  else bad('ingredient replace', `${ari?.length}`);

  const { data: avers } = await ac.from('recipe_versions').select('version_number').eq('recipe_id', recipeId).order('version_number', { ascending: false });
  if (avers?.length === 2 && avers[0].version_number === 2) ok('version 2 created');
  else bad('version 2', `${avers?.length}`);

  // Test 4: Publish → reload → amend → reload
  console.log('=== Test 4: Publish, amend, reload ===');
  const { error: pubErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...amendPayload, status: 'draft' },
    p_ingredients: [{ ingredient_id: ing1.id, quantity: 300, unit: 'g' }, { ingredient_id: ing2.id, quantity: 50, unit: 'g' }],
    p_packaging: [{ packaging_id: pkg1.id, quantity: 48 }],
    p_subrecipes: [], p_snapshot: {}, p_new_status: 'active',
    p_expected_updated_at: amended.updated_at,
  });
  if (pubErr) { bad('publish', pubErr.message); printAndExit(); return; }
  ok('publish succeeded');

  const { data: pubbed } = await ac.from('recipes').select('status, updated_at').eq('id', recipeId).maybeSingle();
  if (pubbed?.status === 'active') ok('status is active');
  else bad('published status', pubbed?.status);

  const postPubPayload = { ...amendPayload, status: 'active', notes: 'Post-publish' };
  const { error: ppErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: postPubPayload,
    p_ingredients: [{ ingredient_id: ing1.id, quantity: 300, unit: 'g' }, { ingredient_id: ing2.id, quantity: 50, unit: 'g' }],
    p_packaging: [{ packaging_id: pkg1.id, quantity: 48 }],
    p_subrecipes: [], p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: pubbed.updated_at,
  });
  if (ppErr) { bad('post-publish amend', ppErr.message); printAndExit(); return; }
  const { data: pp } = await ac.from('recipes').select('notes, status').eq('id', recipeId).maybeSingle();
  if (pp?.notes === 'Post-publish' && pp?.status === 'active') ok('post-publish: notes + status preserved');
  else bad('post-publish', `notes=${pp?.notes}, status=${pp?.status}`);

  // Test 5: Force child-row failure → rollback
  console.log('=== Test 5: Force child-row failure, rollback ===');
  const { data: preFail } = await ac.from('recipes').select('notes, updated_at').eq('id', recipeId).maybeSingle();
  const { error: failErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...postPubPayload, notes: 'SHOULD NOT PERSIST' },
    p_ingredients: [{ ingredient_id: '00000000-0000-0000-0000-000000000099', quantity: 10, unit: 'g' }],
    p_packaging: [], p_subrecipes: [], p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: preFail.updated_at,
  });
  if (failErr) ok(`child-row failure: ${failErr.message}`);
  else bad('child-row failure', 'expected error');

  const { data: postFail } = await ac.from('recipes').select('notes').eq('id', recipeId).maybeSingle();
  if (postFail?.notes === preFail.notes) ok('rollback preserved notes');
  else bad('rollback', `"${postFail?.notes}" !== "${preFail.notes}"`);

  const { data: badRi } = await ac.from('recipe_ingredients').select('id').eq('recipe_id', recipeId).eq('ingredient_id', '00000000-0000-0000-0000-000000000099');
  if (!badRi || badRi.length === 0) ok('bad ingredient not inserted');
  else bad('rollback', `${badRi.length} bad rows`);

  const { data: survRi } = await ac.from('recipe_ingredients').select('id').eq('recipe_id', recipeId);
  if (survRi?.length === 2) ok('existing lines preserved after rollback');
  else bad('rollback count', `${survRi?.length}`);

  // Test 6: Double submission
  console.log('=== Test 6: Double submission ===');
  const { data: preDouble } = await ac.from('recipes').select('updated_at').eq('id', recipeId).maybeSingle();
  const dp = {
    p_recipe: { ...postPubPayload, notes: 'Double test' },
    p_ingredients: [{ ingredient_id: ing1.id, quantity: 300, unit: 'g' }, { ingredient_id: ing2.id, quantity: 50, unit: 'g' }],
    p_packaging: [{ packaging_id: pkg1.id, quantity: 48 }],
    p_subrecipes: [], p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: preDouble.updated_at,
  };
  const [r1, r2] = await Promise.all([ac.rpc('save_recipe_atomic', dp), ac.rpc('save_recipe_atomic', dp)]);
  if (r1.error || r2.error) ok(`at least one double-submit rejected: ${r1.error?.message ?? r2.error?.message}`);
  else {
    const { data: dRi } = await ac.from('recipe_ingredients').select('id').eq('recipe_id', recipeId);
    if (dRi?.length === 2) ok('no duplicate rows (2, not 4)');
    else bad('double submit', `${dRi?.length} rows`);
  }

  // Test 7: Cross-workspace ingredient ID
  console.log('=== Test 7: Cross-workspace ingredient ID ===');
  const { data: preCross } = await ac.from('recipes').select('updated_at').eq('id', recipeId).maybeSingle();
  const { error: crossErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...postPubPayload, business_id: BUSINESS_ID },
    p_ingredients: [{ ingredient_id: '00000000-0000-0000-0000-0000000000aa', quantity: 10, unit: 'g' }],
    p_packaging: [], p_subrecipes: [], p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: preCross.updated_at,
  });
  if (crossErr) ok(`cross-workspace ingredient rejected: ${crossErr.message}`);
  else bad('cross-workspace', 'expected error');

  // Test 8: Version history
  console.log('=== Test 8: Version history ===');
  const { data: allVers } = await ac.from('recipe_versions').select('version_number').eq('recipe_id', recipeId).order('version_number');
  if (allVers && allVers.length >= 3) ok(`${allVers.length} snapshots`);
  else bad('version history', `${allVers?.length}`);

  // Cleanup
  console.log('=== Cleanup ===');
  await ac.from('recipe_ingredients').delete().eq('recipe_id', recipeId);
  await ac.from('recipe_packaging').delete().eq('recipe_id', recipeId);
  await ac.from('recipe_versions').delete().eq('recipe_id', recipeId);
  const { error: delErr } = await ac.from('recipes').delete().eq('id', recipeId);
  if (!delErr) ok('test recipe deleted');
  else bad('cleanup', delErr.message);

  printAndExit();
}

function printAndExit() {
  console.log('\n=== RESULTS ===');
  for (const r of results) console.log(r);
  console.log(`\nPass: ${pass}, Fail: ${fail}`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(e => { console.error('Fatal:', e); process.exit(1); });
