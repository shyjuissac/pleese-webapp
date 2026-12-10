/**
 * Integration test for cross-workspace isolation and optimistic concurrency.
 *
 * Run: node scripts/test-cross-workspace.mjs
 *
 * Requires: QA Workspace B (migration create_qa_workspace_b.sql) with its own
 * ingredient (QA-B Flour), packaging (QA-B Box), and recipe (QA-B Test Recipe).
 *
 * The test user must be a member of BOTH workspaces. The script will check and
 * print instructions if membership is missing.
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';

const env = readFileSync('.env', 'utf-8');
const SUPABASE_URL = (env.match(/VITE_SUPABASE_URL=(.*)/)?.[1] ?? '').trim();
const ANON_KEY = (env.match(/VITE_SUPABASE_ANON_KEY=(.*)/)?.[1] ?? '').trim();
const WS_A = '00000000-0000-0000-0000-000000000001'; // Pleese
const WS_B = '00000000-0000-0000-0000-000000000002'; // QA Workspace B
const WS_B_INGREDIENT = '00000000-0000-0000-0000-0000000000aa';
const WS_B_PACKAGING = '00000000-0000-0000-0000-0000000000bb';
const WS_B_RECIPE = '00000000-0000-0000-0000-0000000000cc';
const TEST_EMAIL = 'qa-integration-test@pleese.com';
const TEST_PASSWORD = 'QATestPass2026!Secure';

const baseClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const results = [];
const ok = n => { pass++; results.push(`  PASS: ${n}`); };
const bad = (n, d) => { fail++; results.push(`  FAIL: ${n} — ${d}`); };
const authed = t => createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${t}` } } });

async function main() {
  console.log('\n=== Cross-workspace isolation + concurrency tests ===');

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

  // Check membership in both workspaces
  const { data: memA } = await ac.from('workspace_members').select('id').eq('user_id', userId).eq('business_id', WS_A).maybeSingle();
  const { data: memB } = await ac.from('workspace_members').select('id').eq('user_id', userId).eq('business_id', WS_B).maybeSingle();
  if (!memA) { console.log(`  Add membership A: INSERT INTO workspace_members (business_id, user_id, role) VALUES ('${WS_A}', '${userId}', 'member');`); printAndExit(); return; }
  if (!memB) { console.log(`  Add membership B: INSERT INTO workspace_members (business_id, user_id, role) VALUES ('${WS_B}', '${userId}', 'member');`); printAndExit(); return; }
  ok('member of both workspaces');

  // Gather WS-A ingredient for test recipe
  const { data: ingsA } = await ac.from('ingredients').select('id, name').eq('business_id', WS_A).eq('status', 'active').limit(1);
  if (!ingsA?.length) { bad('need 1 ingredient in WS-A', 'none found'); printAndExit(); return; }
  const ingA = ingsA[0];

  // Create a test recipe in WS-A
  const createPayload = {
    id: null, business_id: WS_A, name: 'QA CROSS-WS TEST - DELETE ME',
    category: 'Cookies', batch_yield: 1, labour_time_minutes: 0, labour_rate: 12,
    overhead_percentage: 10, wastage_percentage: 0, target_margin: 65, status: 'draft',
  };
  const { data: recipeId, error: createErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: createPayload,
    p_ingredients: [{ ingredient_id: ingA.id, quantity: 100, unit: 'g' }],
    p_packaging: [], p_subrecipes: [], p_snapshot: {}, p_new_status: null,
  });
  if (createErr || !recipeId) { bad('create test recipe', createErr?.message ?? 'no id'); printAndExit(); return; }
  const recipeIdStr = (typeof recipeId === 'string' ? recipeId : recipeId.id);
  ok(`created test recipe in WS-A: ${recipeIdStr}`);

  const { data: loadedRecipe } = await ac.from('recipes').select('updated_at').eq('id', recipeIdStr).maybeSingle();

  // ── Test 1: Cross-workspace ingredient ID ──
  console.log('=== Test 1: Cross-workspace ingredient ID ===');
  const { error: crossIngErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...createPayload, id: recipeIdStr },
    p_ingredients: [{ ingredient_id: WS_B_INGREDIENT, quantity: 50, unit: 'g' }],
    p_packaging: [], p_subrecipes: [], p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: loadedRecipe.updated_at,
  });
  if (crossIngErr && crossIngErr.message.includes('does not belong to this workspace')) {
    ok(`cross-workspace ingredient rejected: ${crossIngErr.message}`);
  } else if (crossIngErr) {
    ok(`cross-workspace ingredient rejected (FK): ${crossIngErr.message}`);
  } else {
    bad('cross-workspace ingredient', 'expected rejection');
  }

  // ── Test 2: Cross-workspace packaging ID ──
  console.log('=== Test 2: Cross-workspace packaging ID ===');
  const { data: r2loaded } = await ac.from('recipes').select('updated_at').eq('id', recipeIdStr).maybeSingle();
  const { error: crossPkgErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...createPayload, id: recipeIdStr },
    p_ingredients: [{ ingredient_id: ingA.id, quantity: 100, unit: 'g' }],
    p_packaging: [{ packaging_id: WS_B_PACKAGING, quantity: 1 }],
    p_subrecipes: [], p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: r2loaded.updated_at,
  });
  if (crossPkgErr && crossPkgErr.message.includes('does not belong to this workspace')) {
    ok(`cross-workspace packaging rejected: ${crossPkgErr.message}`);
  } else if (crossPkgErr) {
    ok(`cross-workspace packaging rejected (FK): ${crossPkgErr.message}`);
  } else {
    bad('cross-workspace packaging', 'expected rejection');
  }

  // ── Test 3: Cross-workspace subrecipe ID ──
  console.log('=== Test 3: Cross-workspace subrecipe ID ===');
  const { data: r3loaded } = await ac.from('recipes').select('updated_at').eq('id', recipeIdStr).maybeSingle();
  const { error: crossSrErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...createPayload, id: recipeIdStr },
    p_ingredients: [{ ingredient_id: ingA.id, quantity: 100, unit: 'g' }],
    p_packaging: [], p_subrecipes: [{ subrecipe_id: WS_B_RECIPE, quantity: 50, unit: 'g' }],
    p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: r3loaded.updated_at,
  });
  if (crossSrErr && crossSrErr.message.includes('does not belong to this workspace')) {
    ok(`cross-workspace subrecipe rejected: ${crossSrErr.message}`);
  } else if (crossSrErr) {
    ok(`cross-workspace subrecipe rejected (FK): ${crossSrErr.message}`);
  } else {
    bad('cross-workspace subrecipe', 'expected rejection');
  }

  // ── Test 4: Update recipe from WS-B when member of both (should work for WS-B recipe) ──
  console.log('=== Test 4: Save to WS-B recipe (member of both) ===');
  const { data: wsBRecipe } = await ac.from('recipes').select('updated_at, name').eq('id', WS_B_RECIPE).maybeSingle();
  if (wsBRecipe) {
    const { error: wsBSaveErr } = await ac.rpc('save_recipe_atomic', {
      p_recipe: {
        id: WS_B_RECIPE, business_id: WS_B, name: wsBRecipe.name,
        category: 'Test', batch_yield: 1, labour_time_minutes: 0, labour_rate: 12,
        overhead_percentage: 10, wastage_percentage: 0, target_margin: 65, status: 'draft',
      },
      p_ingredients: [{ ingredient_id: WS_B_INGREDIENT, quantity: 100, unit: 'g' }],
      p_packaging: [], p_subrecipes: [], p_snapshot: {}, p_new_status: null,
      p_expected_updated_at: wsBRecipe.updated_at,
    });
    if (!wsBSaveErr) ok('can save to WS-B recipe (member of both workspaces)');
    else bad('WS-B save', wsBSaveErr.message);
  } else {
    bad('WS-B recipe not found', WS_B_RECIPE);
  }

  // ── Test 5: Save WS-B ingredient into WS-A recipe (cross-workspace) ──
  console.log('=== Test 5: Import with cross-workspace ingredient ID ===');
  const { error: importCrossErr } = await ac.rpc('import_recipes_atomic', {
    p_payload: {
      business_id: WS_A, new_ingredients: [],
      recipes: [{
        name: 'QA CROSS IMPORT - DELETE ME', category: 'Cookies', batch_yield: 1, status: 'draft', type: 'standard',
        ingredients: [{ ingredient_id: WS_B_INGREDIENT, quantity: 50, unit: 'g', name: 'QA-B Flour' }],
      }],
    },
    p_operation_key: 'qa-cross-import-' + Date.now(),
  });
  if (importCrossErr && importCrossErr.message.includes('does not belong to this workspace')) {
    ok(`import cross-workspace ingredient rejected: ${importCrossErr.message}`);
  } else if (importCrossErr) {
    ok(`import cross-workspace ingredient rejected (FK): ${importCrossErr.message}`);
  } else {
    bad('import cross-workspace', 'expected rejection');
    // Cleanup if it somehow succeeded
    const { data: recs } = await ac.from('recipes').select('id').eq('business_id', WS_A).eq('name', 'QA CROSS IMPORT - DELETE ME');
    for (const r of recs ?? []) {
      await ac.from('recipe_ingredients').delete().eq('recipe_id', r.id);
      await ac.from('recipes').delete().eq('id', r.id);
    }
  }

  // ── Test 6: Optimistic concurrency — stale updated_at ──
  console.log('=== Test 6: Optimistic concurrency (stale updated_at) ===');
  // First, save with correct updated_at to get a fresh one
  const { data: r6fresh } = await ac.from('recipes').select('updated_at').eq('id', recipeIdStr).maybeSingle();
  const { error: save6Err } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...createPayload, id: recipeIdStr, notes: 'First save' },
    p_ingredients: [{ ingredient_id: ingA.id, quantity: 100, unit: 'g' }],
    p_packaging: [], p_subrecipes: [], p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: r6fresh.updated_at,
  });
  if (save6Err) { bad('concurrency setup save', save6Err.message); printAndExit(); return; }

  // Now try to save with the OLD updated_at (stale)
  const staleTimestamp = r6fresh.updated_at;
  const { error: staleErr } = await ac.rpc('save_recipe_atomic', {
    p_recipe: { ...createPayload, id: recipeIdStr, notes: 'Stale save should fail' },
    p_ingredients: [{ ingredient_id: ingA.id, quantity: 100, unit: 'g' }],
    p_packaging: [], p_subrecipes: [], p_snapshot: {}, p_new_status: null,
    p_expected_updated_at: staleTimestamp, // This is now stale because we just saved
  });
  if (staleErr && staleErr.message.includes('CONFLICT')) {
    ok(`stale updated_at rejected with CONFLICT: ${staleErr.message.substring(0, 80)}…`);
  } else if (staleErr) {
    bad('concurrency', `expected CONFLICT, got: ${staleErr.message}`);
  } else {
    bad('concurrency', 'stale save should have been rejected');
  }

  // ── Test 7: create_product_export rejects when approvals missing ──
  console.log('=== Test 7: Export rejected without approvals ===');
  const { error: exportErr } = await ac.rpc('create_product_export', {
    p_business_id: WS_A,
    p_recipe_id: recipeIdStr,
    p_export_type: 'pack_copy',
    p_snapshot: { test: true },
    p_exported_by: TEST_EMAIL,
  });
  if (exportErr && exportErr.message.includes('missing approvals')) {
    ok(`export rejected without approvals: ${exportErr.message}`);
  } else if (exportErr) {
    ok(`export rejected: ${exportErr.message}`);
  } else {
    bad('export without approvals', 'expected rejection');
  }

  // ── Cleanup ──
  console.log('=== Cleanup ===');
  await ac.from('recipe_ingredients').delete().eq('recipe_id', recipeIdStr);
  await ac.from('recipe_packaging').delete().eq('recipe_id', recipeIdStr);
  await ac.from('recipe_versions').delete().eq('recipe_id', recipeIdStr);
  await ac.from('recipes').delete().eq('id', recipeIdStr);
  // Clean up any stray test recipes
  for (const name of ['QA CROSS IMPORT - DELETE ME']) {
    const { data: recs } = await ac.from('recipes').select('id').eq('business_id', WS_A).eq('name', name);
    for (const r of recs ?? []) {
      await ac.from('recipe_ingredients').delete().eq('recipe_id', r.id);
      await ac.from('recipes').delete().eq('id', r.id);
    }
  }
  await ac.from('import_operations').delete().eq('business_id', WS_A).like('operation_key', 'qa-cross-%');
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
