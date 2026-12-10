/**
 * Integration test for the browser-reported publish/save defects.
 *
 * Tests:
 *  1. Publish an unchanged draft (no field edits) — status must become 'active'
 *  2. Publish an edited draft — status must become 'active' and edits persist
 *  3. Amend an active recipe — status stays 'active', edits persist
 *  4. Consecutive saves without reload — each must succeed (updated_at re-fetched)
 *  5. Publish after a prior save without reload — must not conflict
 *
 * Run: node scripts/test-publish-fixes.mjs
 *
 * Credentials are read from .env. The test user must already be a workspace member.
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

async function fetchUpdatedAt(ac, id) {
  const { data } = await ac.from('recipes').select('updated_at').eq('id', id).maybeSingle();
  return data?.updated_at ?? null;
}

async function main() {
  console.log('\n=== publish/save defect integration test ===');

  const { data: si, error: se } = await baseClient.auth.signInWithPassword({ email: TEST_EMAIL, password: TEST_PASSWORD });
  if (se || !si?.session) {
    bad('signin', se?.message ?? 'no session');
    printAndExit(); return;
  }
  const ac = authed(si.session.access_token);
  ok('authenticated');

  const { data: membership } = await ac.from('workspace_members').select('id').eq('user_id', si.session.user.id).eq('business_id', BUSINESS_ID).maybeSingle();
  if (!membership) {
    console.log('  Test user is not a workspace member. Add via MCP SQL then re-run.');
    printAndExit(); return;
  }
  ok('workspace member');

  const { data: ings } = await ac.from('ingredients').select('id, name').eq('business_id', BUSINESS_ID).eq('status', 'active').limit(2);
  if (!ings || ings.length < 1) { bad('need ingredients', 'none found'); printAndExit(); return; }
  const ing1 = ings[0];

  const baseRecipe = {
    id: null, business_id: BUSINESS_ID, name: 'QA PUBLISH FIX - DELETE ME',
    category: 'Cookies', batch_yield: 12, finished_unit_size: '50g',
    labour_time_minutes: 30, labour_rate: 12, overhead_percentage: 10,
    wastage_percentage: 0, target_margin: 65, selling_price: 3.00,
    wholesale_price: 2.00, notes: 'Initial', status: 'draft',
    raw_batch_weight: null, finished_batch_weight: null, moisture_loss_pct: null,
    physical_waste_pct: null, finished_unit_weight: null, portion_count: null,
    product_format: null, legal_name: null, marketing_name: null, product_descriptor: null,
  };

  const ingredientsArr = [{ ingredient_id: ing1.id, quantity: 100, unit: 'g' }];

  // --- Test 1: Create draft, then publish WITHOUT any edits ---
  console.log('=== Test 1: Publish unchanged draft ===');
  const { data: draftId, error: createErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: baseRecipe,
    p_ingredients: ingredientsArr, p_packaging: [], p_subrecipes: [],
    p_snapshot: {}, p_new_status: null, p_expected_updated_at: null,
  });
  if (createErr || !draftId) { bad('create draft', createErr?.message ?? 'no id'); printAndExit(); return; }
  const draftIdStr = (typeof draftId === 'string' ? draftId : draftId.id);
  ok(`draft created: ${draftIdStr}`);

  let updated_at = await fetchUpdatedAt(ac, draftIdStr);
  if (!updated_at) { bad('fetch updated_at', 'null'); printAndExit(); return; }
  ok(`loaded updated_at after create`);

  // Publish with the SAME form data, only changing status — simulates unchanged publish
  const { error: pubErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...baseRecipe, id: draftIdStr, status: 'draft' },
    p_ingredients: ingredientsArr, p_packaging: [], p_subrecipes: [],
    p_snapshot: {}, p_new_status: 'active',
    p_expected_updated_at: updated_at,
  });
  if (pubErr) { bad('publish unchanged draft', pubErr.message); }
  else ok('publish RPC succeeded');

  const { data: pubbed } = await ac.from('recipes').select('status, notes, updated_at').eq('id', draftIdStr).maybeSingle();
  if (pubbed?.status === 'active') ok('status is active after unchanged publish');
  else bad('status after publish', pubbed?.status ?? 'null');

  updated_at = pubbed?.updated_at ?? updated_at;

  // --- Test 2: Publish an EDITED draft ---
  console.log('=== Test 2: Publish edited draft ===');
  const { data: draft2Id, error: d2Err } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...baseRecipe, name: 'QA PUBLISH FIX 2 - DELETE ME' },
    p_ingredients: ingredientsArr, p_packaging: [], p_subrecipes: [],
    p_snapshot: {}, p_new_status: null,
  });
  if (d2Err || !draft2Id) { bad('create draft 2', d2Err?.message); printAndExit(); return; }
  const draft2IdStr = (typeof draft2Id === 'string' ? draft2Id : draft2Id.id);
  ok(`draft 2 created: ${draft2IdStr}`);

  let ut2 = await fetchUpdatedAt(ac, draft2IdStr);

  // Edit notes then publish in one call (frontend does this as: edit → click Publish → performSave('active'))
  const { error: d2PubErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...baseRecipe, id: draft2IdStr, name: 'QA PUBLISH FIX 2 - DELETE ME', notes: 'Edited before publish', status: 'draft' },
    p_ingredients: ingredientsArr, p_packaging: [], p_subrecipes: [],
    p_snapshot: {}, p_new_status: 'active',
    p_expected_updated_at: ut2,
  });
  if (d2PubErr) { bad('publish edited draft', d2PubErr.message); }
  else ok('publish edited draft succeeded');

  const { data: d2Pub } = await ac.from('recipes').select('status, notes').eq('id', draft2IdStr).maybeSingle();
  if (d2Pub?.status === 'active' && d2Pub?.notes === 'Edited before publish') ok('edited draft: status=active, notes persisted');
  else bad('edited draft publish', `status=${d2Pub?.status}, notes=${d2Pub?.notes}`);

  ut2 = await fetchUpdatedAt(ac, draft2IdStr);

  // --- Test 3: Amend an active recipe ---
  console.log('=== Test 3: Amend active recipe ===');
  const { error: amendErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...baseRecipe, id: draft2IdStr, name: 'QA PUBLISH FIX 2 - DELETE ME', notes: 'Post-active amend', status: 'active' },
    p_ingredients: ingredientsArr, p_packaging: [], p_subrecipes: [],
    p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: ut2,
  });
  if (amendErr) { bad('amend active', amendErr.message); }
  else ok('amend active succeeded');

  const { data: amended } = await ac.from('recipes').select('status, notes').eq('id', draft2IdStr).maybeSingle();
  if (amended?.status === 'active' && amended?.notes === 'Post-active amend') ok('active amendment: status=active, notes persisted');
  else bad('active amend', `status=${amended?.status}, notes=${amended?.notes}`);

  ut2 = await fetchUpdatedAt(ac, draft2IdStr);

  // --- Test 4: Consecutive saves without reload ---
  console.log('=== Test 4: Consecutive saves without reload ===');
  let saveOk = 0;
  for (let i = 0; i < 3; i++) {
    const { error: sErr } = await ac.rpc('save_recipe_atomic', {
      p_recipe: { ...baseRecipe, id: draft2IdStr, name: 'QA PUBLISH FIX 2 - DELETE ME', notes: `Consecutive ${i}`, status: 'active' },
      p_ingredients: ingredientsArr, p_packaging: [], p_subrecipes: [],
      p_snapshot: {}, p_new_status: null,
      p_expected_updated_at: ut2,
    });
    if (sErr) { bad(`consecutive save ${i}`, sErr.message); break; }
    ut2 = await fetchUpdatedAt(ac, draft2IdStr);
    saveOk++;
  }
  if (saveOk === 3) ok('3 consecutive saves all succeeded (updated_at re-fetched each time)');

  const { data: final } = await ac.from('recipes').select('notes, status').eq('id', draft2IdStr).maybeSingle();
  if (final?.notes === 'Consecutive 2' && final?.status === 'active') ok('consecutive: last save wins, status=active');
  else bad('consecutive final', `notes=${final?.notes}, status=${final?.status}`);

  // --- Test 5: Publish after a prior save without reload ---
  console.log('=== Test 5: Save then publish without reload ===');
  const { error: svErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...baseRecipe, id: draft2IdStr, name: 'QA PUBLISH FIX 2 - DELETE ME', notes: 'Saved first', status: 'active' },
    p_ingredients: ingredientsArr, p_packaging: [], p_subrecipes: [],
    p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: ut2,
  });
  if (svErr) { bad('save before publish', svErr.message); }
  else ok('save succeeded');

  ut2 = await fetchUpdatedAt(ac, draft2IdStr);

  const { error: pubAfterErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...baseRecipe, id: draft2IdStr, name: 'QA PUBLISH FIX 2 - DELETE ME', notes: 'Saved first', status: 'active' },
    p_ingredients: ingredientsArr, p_packaging: [], p_subrecipes: [],
    p_snapshot: {}, p_new_status: 'active',
    p_expected_updated_at: ut2,
  });
  if (pubAfterErr) { bad('publish after save', pubAfterErr.message); }
  else ok('publish after save succeeded (no false conflict)');

  // --- Cleanup ---
  console.log('=== Cleanup ===');
  await ac.from('recipe_ingredients').delete().eq('recipe_id', draftIdStr);
  await ac.from('recipe_versions').delete().eq('recipe_id', draftIdStr);
  await ac.from('recipes').delete().eq('id', draftIdStr);
  await ac.from('recipe_ingredients').delete().eq('recipe_id', draft2IdStr);
  await ac.from('recipe_versions').delete().eq('recipe_id', draft2IdStr);
  await ac.from('recipes').delete().eq('id', draft2IdStr);
  ok('cleanup done');

  printAndExit();
}

function printAndExit() {
  console.log('\n=== RESULTS ===');
  for (const r of results) console.log(r);
  console.log(`\nPass: ${pass}, Fail: ${fail}`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(e => { console.error('Fatal:', e); process.exit(1); });
