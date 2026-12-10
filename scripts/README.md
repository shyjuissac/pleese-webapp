# Integration Tests

These scripts test the database RPCs (`save_recipe_atomic`, `import_recipes_atomic`,
`create_product_export`) with a real authenticated Supabase session. They do NOT
bypass auth — they create a test user, exercise the RPCs, and clean up all test data.

## Prerequisites

1. The Supabase project must be provisioned (`.env` populated).
2. QA Workspace B must exist. Run `scripts/qa-seed/01_create_qa_workspace_b.sql` in the SQL Editor of a **test** project (not your live one). `02_qa_nutrition_verification_product.sql` contains a hard-coded test user ID: edit it to your test user's ID first.
3. Create the test user and add them to both workspaces. Run this SQL via the
   Supabase MCP `execute_sql` tool (not from the app — RLS prevents self-service):

```sql
-- Create the test user (skip if already exists — the sign-up happens automatically
-- on first test run, but you need to add them to the workspaces manually):

-- Add to Workspace A (Pleese):
INSERT INTO workspace_members (business_id, user_id, role)
SELECT '00000000-0000-0000-0000-000000000001', id, 'member'
FROM auth.users WHERE email = 'qa-integration-test@pleese.com'
ON CONFLICT DO NOTHING;

-- Add to Workspace B (QA Workspace B):
INSERT INTO workspace_members (business_id, user_id, role)
SELECT '00000000-0000-0000-0000-000000000002', id, 'member'
FROM auth.users WHERE email = 'qa-integration-test@pleese.com'
ON CONFLICT DO NOTHING;
```

4. The test user `qa-integration-test@pleese.com` is created automatically on first
   run via Supabase sign-up. The password `QATestPass2026!Secure` is hardcoded in
   the scripts — it is NOT a production credential.

## Running

```bash
# From the project root:
node scripts/test-save-atomic.mjs
node scripts/test-import-atomic.mjs
node scripts/test-cross-workspace.mjs
```

Credentials are read from `.env` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).

## What they test

### test-save-atomic.mjs (23 tests)
- Unauthenticated rejection (anon key)
- Create → reload → compare every field
- Amend (ingredients, packaging, yield, production, notes, prices) → reload → compare
- Publish → reload → amend → save → reload
- Force child-row failure → rollback confirmed (notes preserved, bad row not inserted, existing rows survive)
- Double submission (concurrent) → no duplicate rows or versions
- Cross-workspace ingredient ID rejected with explicit "does not belong to this workspace"
- Version history preserved across all saves

### test-import-atomic.mjs (13 tests)
- Unauthenticated rejection
- Successful import (commit) with ingredient lines
- Idempotent retry (same operation_key returns same IDs)
- Duplicate name rejection
- Rollback on invalid ingredient (recipe not created)
- Multi-recipe with subrecipe reference (100g link)

### test-cross-workspace.mjs (11 tests)
- Cross-workspace ingredient ID rejected (WS-B ingredient → WS-A recipe)
- Cross-workspace packaging ID rejected (WS-B packaging → WS-A recipe)
- Cross-workspace subrecipe ID rejected (WS-B recipe → WS-A recipe)
- Can save to WS-B recipe when member of both workspaces
- Import with cross-workspace ingredient ID rejected
- Optimistic concurrency: stale `updated_at` → CONFLICT error, edits preserved
- `create_product_export` rejects when approvals missing (all 5 types checked)

## Cleanup

Each script cleans up its own test recipes, ingredient lines, packaging lines,
subrecipe links, version snapshots, and import operation records. The test user
and their workspace memberships remain for future runs.

To remove the test user entirely:
```sql
DELETE FROM workspace_members WHERE user_id = (SELECT id FROM auth.users WHERE email = 'qa-integration-test@pleese.com');
DELETE FROM auth.users WHERE email = 'qa-integration-test@pleese.com';
```
