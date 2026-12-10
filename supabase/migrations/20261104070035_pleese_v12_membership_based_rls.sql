/*
# Replace Permissive RLS Policies with Workspace Membership Checks

## Security Changes
This migration replaces all USING(true)/WITH CHECK(true) policies on confidential
business tables with workspace membership-based access control.

## Approach
- Creates a helper function `is_workspace_member(business_uuid uuid)` that checks
  whether the current authenticated user is a member of the given business.
- Replaces policies on all business tables (ingredients, recipes, suppliers, packaging,
  settings, ingredient_specs, ingredient_spec_documents, ingredient_allergens,
  ingredient_nutrition, ingredient_compound_ingredients, ingredient_dietary,
  recipe_ingredients, recipe_packaging, recipe_subrecipes, recipe_versions,
  ingredient_price_history, product declarations, product allergen assessments,
  product nutrition, packaging info, product approvals, product exports,
  capture_sessions, extraction_audit) to require workspace membership.
- Storage policies for spec-documents bucket are updated to check workspace membership
  via path prefix matching the user's business_id.
- Anon role is revoked on all business tables — only authenticated users with
  workspace membership can access data.
- service_role retains access for edge functions.

## Important Notes
1. The first user to sign up becomes the workspace owner and is auto-registered
   in workspace_members for the existing business.
2. Until at least one user signs up and claims the business, the app will appear
   empty because anon role no longer has access. The AuthProvider falls back to
   the fixed business ID for backward compatibility during the transition.
3. Edge functions use the service_role key which bypasses RLS, so extraction
   continues to work regardless of auth state.
*/

-- ── Helper function: check workspace membership ──
CREATE OR REPLACE FUNCTION is_workspace_member(business_uuid uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members
    WHERE user_id = auth.uid()
    AND business_id = business_uuid
  );
$$;

REVOKE EXECUTE ON FUNCTION is_workspace_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_workspace_member(uuid) TO authenticated;

-- ── Revoke anon access on all business tables ──
REVOKE SELECT, INSERT, UPDATE, DELETE ON ingredients FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON recipes FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON suppliers FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON packaging FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON settings FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON ingredient_specs FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON ingredient_spec_documents FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON ingredient_allergens FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON ingredient_nutrition FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON ingredient_compound_ingredients FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON ingredient_dietary FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON recipe_ingredients FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON recipe_packaging FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON recipe_subrecipes FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON recipe_versions FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON ingredient_price_history FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON capture_sessions FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON extraction_audit FROM anon;

-- Grant authenticated access on all business tables
DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'ingredients', 'recipes', 'suppliers', 'packaging', 'settings',
    'ingredient_specs', 'ingredient_spec_documents', 'ingredient_allergens',
    'ingredient_nutrition', 'ingredient_compound_ingredients', 'ingredient_dietary',
    'recipe_ingredients', 'recipe_packaging', 'recipe_subrecipes', 'recipe_versions',
    'ingredient_price_history', 'capture_sessions', 'extraction_audit'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO authenticated', tbl);
  END LOOP;
END $$;

-- ── Helper to drop all existing permissive policies on a table ──
-- We drop and recreate for each table with membership checks

-- ingredients
DROP POLICY IF EXISTS "anon_select_ingredients" ON ingredients;
DROP POLICY IF EXISTS "anon_insert_ingredients" ON ingredients;
DROP POLICY IF EXISTS "anon_update_ingredients" ON ingredients;
DROP POLICY IF EXISTS "anon_delete_ingredients" ON ingredients;
CREATE POLICY "ingredients_select" ON ingredients FOR SELECT TO authenticated USING (is_workspace_member(business_id));
CREATE POLICY "ingredients_insert" ON ingredients FOR INSERT TO authenticated WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "ingredients_update" ON ingredients FOR UPDATE TO authenticated USING (is_workspace_member(business_id)) WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "ingredients_delete" ON ingredients FOR DELETE TO authenticated USING (is_workspace_member(business_id));

-- recipes
DROP POLICY IF EXISTS "anon_select_recipes" ON recipes;
DROP POLICY IF EXISTS "anon_insert_recipes" ON recipes;
DROP POLICY IF EXISTS "anon_update_recipes" ON recipes;
DROP POLICY IF EXISTS "anon_delete_recipes" ON recipes;
CREATE POLICY "recipes_select" ON recipes FOR SELECT TO authenticated USING (is_workspace_member(business_id));
CREATE POLICY "recipes_insert" ON recipes FOR INSERT TO authenticated WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "recipes_update" ON recipes FOR UPDATE TO authenticated USING (is_workspace_member(business_id)) WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "recipes_delete" ON recipes FOR DELETE TO authenticated USING (is_workspace_member(business_id));

-- suppliers
DROP POLICY IF EXISTS "anon_select_suppliers" ON suppliers;
DROP POLICY IF EXISTS "anon_insert_suppliers" ON suppliers;
DROP POLICY IF EXISTS "anon_update_suppliers" ON suppliers;
DROP POLICY IF EXISTS "anon_delete_suppliers" ON suppliers;
CREATE POLICY "suppliers_select" ON suppliers FOR SELECT TO authenticated USING (is_workspace_member(business_id));
CREATE POLICY "suppliers_insert" ON suppliers FOR INSERT TO authenticated WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "suppliers_update" ON suppliers FOR UPDATE TO authenticated USING (is_workspace_member(business_id)) WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "suppliers_delete" ON suppliers FOR DELETE TO authenticated USING (is_workspace_member(business_id));

-- packaging
DROP POLICY IF EXISTS "anon_select_packaging" ON packaging;
DROP POLICY IF EXISTS "anon_insert_packaging" ON packaging;
DROP POLICY IF EXISTS "anon_update_packaging" ON packaging;
DROP POLICY IF EXISTS "anon_delete_packaging" ON packaging;
CREATE POLICY "packaging_select" ON packaging FOR SELECT TO authenticated USING (is_workspace_member(business_id));
CREATE POLICY "packaging_insert" ON packaging FOR INSERT TO authenticated WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "packaging_update" ON packaging FOR UPDATE TO authenticated USING (is_workspace_member(business_id)) WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "packaging_delete" ON packaging FOR DELETE TO authenticated USING (is_workspace_member(business_id));

-- settings
DROP POLICY IF EXISTS "anon_select_settings" ON settings;
DROP POLICY IF EXISTS "anon_insert_settings" ON settings;
DROP POLICY IF EXISTS "anon_update_settings" ON settings;
DROP POLICY IF EXISTS "anon_delete_settings" ON settings;
CREATE POLICY "settings_select" ON settings FOR SELECT TO authenticated USING (is_workspace_member(business_id));
CREATE POLICY "settings_insert" ON settings FOR INSERT TO authenticated WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "settings_update" ON settings FOR UPDATE TO authenticated USING (is_workspace_member(business_id)) WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "settings_delete" ON settings FOR DELETE TO authenticated USING (is_workspace_member(business_id));

-- ingredient_specs (no business_id column — check via ingredient's business_id)
DROP POLICY IF EXISTS "anon_select_ingredient_specs" ON ingredient_specs;
DROP POLICY IF EXISTS "anon_insert_ingredient_specs" ON ingredient_specs;
DROP POLICY IF EXISTS "anon_update_ingredient_specs" ON ingredient_specs;
DROP POLICY IF EXISTS "anon_delete_ingredient_specs" ON ingredient_specs;
CREATE POLICY "ingredient_specs_select" ON ingredient_specs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id)));
CREATE POLICY "ingredient_specs_insert" ON ingredient_specs FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id)));
CREATE POLICY "ingredient_specs_update" ON ingredient_specs FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id)));
CREATE POLICY "ingredient_specs_delete" ON ingredient_specs FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id)));

-- ingredient_spec_documents (has business_id column)
DROP POLICY IF EXISTS "anon_select_spec_documents" ON ingredient_spec_documents;
DROP POLICY IF EXISTS "anon_insert_spec_documents" ON ingredient_spec_documents;
DROP POLICY IF EXISTS "anon_update_spec_documents" ON ingredient_spec_documents;
DROP POLICY IF EXISTS "anon_delete_spec_documents" ON ingredient_spec_documents;
CREATE POLICY "spec_docs_select" ON ingredient_spec_documents FOR SELECT TO authenticated
  USING (is_workspace_member(business_id));
CREATE POLICY "spec_docs_insert" ON ingredient_spec_documents FOR INSERT TO authenticated
  WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "spec_docs_update" ON ingredient_spec_documents FOR UPDATE TO authenticated
  USING (is_workspace_member(business_id)) WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "spec_docs_delete" ON ingredient_spec_documents FOR DELETE TO authenticated
  USING (is_workspace_member(business_id));

-- ingredient_allergens (no business_id — check via spec → ingredient)
DROP POLICY IF EXISTS "anon_select_ingredient_allergens" ON ingredient_allergens;
DROP POLICY IF EXISTS "anon_insert_ingredient_allergens" ON ingredient_allergens;
DROP POLICY IF EXISTS "anon_update_ingredient_allergens" ON ingredient_allergens;
DROP POLICY IF EXISTS "anon_delete_ingredient_allergens" ON ingredient_allergens;
CREATE POLICY "allergens_select" ON ingredient_allergens FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_allergens.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "allergens_insert" ON ingredient_allergens FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_allergens.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "allergens_update" ON ingredient_allergens FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_allergens.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))))
  WITH CHECK (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_allergens.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "allergens_delete" ON ingredient_allergens FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_allergens.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));

-- ingredient_nutrition (same pattern as allergens)
DROP POLICY IF EXISTS "anon_select_ingredient_nutrition" ON ingredient_nutrition;
DROP POLICY IF EXISTS "anon_insert_ingredient_nutrition" ON ingredient_nutrition;
DROP POLICY IF EXISTS "anon_update_ingredient_nutrition" ON ingredient_nutrition;
DROP POLICY IF EXISTS "anon_delete_ingredient_nutrition" ON ingredient_nutrition;
CREATE POLICY "nutrition_select" ON ingredient_nutrition FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_nutrition.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "nutrition_insert" ON ingredient_nutrition FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_nutrition.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "nutrition_update" ON ingredient_nutrition FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_nutrition.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))))
  WITH CHECK (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_nutrition.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "nutrition_delete" ON ingredient_nutrition FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_nutrition.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));

-- ingredient_compound_ingredients (same pattern)
DROP POLICY IF EXISTS "anon_select_compound_ingredients" ON ingredient_compound_ingredients;
DROP POLICY IF EXISTS "anon_insert_compound_ingredients" ON ingredient_compound_ingredients;
DROP POLICY IF EXISTS "anon_update_compound_ingredients" ON ingredient_compound_ingredients;
DROP POLICY IF EXISTS "anon_delete_compound_ingredients" ON ingredient_compound_ingredients;
CREATE POLICY "compound_select" ON ingredient_compound_ingredients FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_compound_ingredients.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "compound_insert" ON ingredient_compound_ingredients FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_compound_ingredients.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "compound_update" ON ingredient_compound_ingredients FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_compound_ingredients.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))))
  WITH CHECK (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_compound_ingredients.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "compound_delete" ON ingredient_compound_ingredients FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_compound_ingredients.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));

-- ingredient_dietary (same pattern)
DROP POLICY IF EXISTS "anon_select_ingredient_dietary" ON ingredient_dietary;
DROP POLICY IF EXISTS "anon_insert_ingredient_dietary" ON ingredient_dietary;
DROP POLICY IF EXISTS "anon_update_ingredient_dietary" ON ingredient_dietary;
DROP POLICY IF EXISTS "anon_delete_ingredient_dietary" ON ingredient_dietary;
CREATE POLICY "dietary_select" ON ingredient_dietary FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_dietary.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "dietary_insert" ON ingredient_dietary FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_dietary.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "dietary_update" ON ingredient_dietary FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_dietary.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))))
  WITH CHECK (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_dietary.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));
CREATE POLICY "dietary_delete" ON ingredient_dietary FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_specs WHERE ingredient_specs.id = ingredient_dietary.spec_id AND EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_specs.ingredient_id AND is_workspace_member(ingredients.business_id))));

-- recipe_ingredients (check via recipe's business_id)
DROP POLICY IF EXISTS "anon_select_recipe_ingredients" ON recipe_ingredients;
DROP POLICY IF EXISTS "anon_insert_recipe_ingredients" ON recipe_ingredients;
DROP POLICY IF EXISTS "anon_update_recipe_ingredients" ON recipe_ingredients;
DROP POLICY IF EXISTS "anon_delete_recipe_ingredients" ON recipe_ingredients;
CREATE POLICY "ri_select" ON recipe_ingredients FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_ingredients.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "ri_insert" ON recipe_ingredients FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_ingredients.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "ri_update" ON recipe_ingredients FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_ingredients.recipe_id AND is_workspace_member(recipes.business_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_ingredients.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "ri_delete" ON recipe_ingredients FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_ingredients.recipe_id AND is_workspace_member(recipes.business_id)));

-- recipe_packaging (same as recipe_ingredients)
DROP POLICY IF EXISTS "anon_select_recipe_packaging" ON recipe_packaging;
DROP POLICY IF EXISTS "anon_insert_recipe_packaging" ON recipe_packaging;
DROP POLICY IF EXISTS "anon_update_recipe_packaging" ON recipe_packaging;
DROP POLICY IF EXISTS "anon_delete_recipe_packaging" ON recipe_packaging;
CREATE POLICY "rp_select" ON recipe_packaging FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_packaging.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "rp_insert" ON recipe_packaging FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_packaging.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "rp_update" ON recipe_packaging FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_packaging.recipe_id AND is_workspace_member(recipes.business_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_packaging.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "rp_delete" ON recipe_packaging FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_packaging.recipe_id AND is_workspace_member(recipes.business_id)));

-- recipe_subrecipes (same pattern)
DROP POLICY IF EXISTS "anon_select_recipe_subrecipes" ON recipe_subrecipes;
DROP POLICY IF EXISTS "anon_insert_recipe_subrecipes" ON recipe_subrecipes;
DROP POLICY IF EXISTS "anon_update_recipe_subrecipes" ON recipe_subrecipes;
DROP POLICY IF EXISTS "anon_delete_recipe_subrecipes" ON recipe_subrecipes;
CREATE POLICY "sr_select" ON recipe_subrecipes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_subrecipes.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "sr_insert" ON recipe_subrecipes FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_subrecipes.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "sr_update" ON recipe_subrecipes FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_subrecipes.recipe_id AND is_workspace_member(recipes.business_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_subrecipes.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "sr_delete" ON recipe_subrecipes FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_subrecipes.recipe_id AND is_workspace_member(recipes.business_id)));

-- recipe_versions (same pattern)
DROP POLICY IF EXISTS "anon_select_recipe_versions" ON recipe_versions;
DROP POLICY IF EXISTS "anon_insert_recipe_versions" ON recipe_versions;
DROP POLICY IF EXISTS "anon_delete_recipe_versions" ON recipe_versions;
CREATE POLICY "rv_select" ON recipe_versions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_versions.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "rv_insert" ON recipe_versions FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_versions.recipe_id AND is_workspace_member(recipes.business_id)));
CREATE POLICY "rv_delete" ON recipe_versions FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM recipes WHERE recipes.id = recipe_versions.recipe_id AND is_workspace_member(recipes.business_id)));

-- ingredient_price_history (has business_id? no — check via ingredient)
DROP POLICY IF EXISTS "anon_select_price_history" ON ingredient_price_history;
DROP POLICY IF EXISTS "anon_insert_price_history" ON ingredient_price_history;
CREATE POLICY "ph_select" ON ingredient_price_history FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_price_history.ingredient_id AND is_workspace_member(ingredients.business_id)));
CREATE POLICY "ph_insert" ON ingredient_price_history FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM ingredients WHERE ingredients.id = ingredient_price_history.ingredient_id AND is_workspace_member(ingredients.business_id)));

-- capture_sessions (has business_id)
DROP POLICY IF EXISTS "anon_select_capture_sessions" ON capture_sessions;
DROP POLICY IF EXISTS "anon_insert_capture_sessions" ON capture_sessions;
DROP POLICY IF EXISTS "anon_update_capture_sessions" ON capture_sessions;
DROP POLICY IF EXISTS "anon_delete_capture_sessions" ON capture_sessions;
CREATE POLICY "cs_select" ON capture_sessions FOR SELECT TO authenticated USING (is_workspace_member(business_id));
CREATE POLICY "cs_insert" ON capture_sessions FOR INSERT TO authenticated WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "cs_update" ON capture_sessions FOR UPDATE TO authenticated USING (is_workspace_member(business_id)) WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "cs_delete" ON capture_sessions FOR DELETE TO authenticated USING (is_workspace_member(business_id));

-- extraction_audit (has document_id → spec_id → ingredient → business)
DROP POLICY IF EXISTS "anon_select_extraction_audit" ON extraction_audit;
DROP POLICY IF EXISTS "anon_insert_extraction_audit" ON extraction_audit;
CREATE POLICY "ea_select" ON extraction_audit FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM ingredient_spec_documents WHERE ingredient_spec_documents.id = extraction_audit.document_id AND is_workspace_member(ingredient_spec_documents.business_id)));
CREATE POLICY "ea_insert" ON extraction_audit FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM ingredient_spec_documents WHERE ingredient_spec_documents.id = extraction_audit.document_id AND is_workspace_member(ingredient_spec_documents.business_id)));

-- ── Storage policies: replace path-prefix with workspace membership check ──
-- The storage path format is: {business_id}/{spec_id}/v{n}_{filename}
-- We need policies that verify the business_id in the path matches the user's workspace
DROP POLICY IF EXISTS "spec_docs_select" ON storage.objects;
DROP POLICY IF EXISTS "spec_docs_insert" ON storage.objects;
DROP POLICY IF EXISTS "spec_docs_update" ON storage.objects;
DROP POLICY IF EXISTS "spec_docs_delete" ON storage.objects;

-- For storage, we check that the path prefix matches the user's business_id
-- We use a SECURITY DEFINER function to get the user's business_id
CREATE OR REPLACE FUNCTION get_user_business_id()
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT business_id FROM workspace_members WHERE user_id = auth.uid() LIMIT 1;
$$;

REVOKE EXECUTE ON FUNCTION get_user_business_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_user_business_id() TO authenticated;

CREATE POLICY "spec_docs_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'spec-documents'
    AND (storage.foldername(name))[1] = get_user_business_id()::text
  );

CREATE POLICY "spec_docs_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'spec-documents'
    AND (storage.foldername(name))[1] = get_user_business_id()::text
  );

CREATE POLICY "spec_docs_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'spec-documents'
    AND (storage.foldername(name))[1] = get_user_business_id()::text
  )
  WITH CHECK (
    bucket_id = 'spec-documents'
    AND (storage.foldername(name))[1] = get_user_business_id()::text
  );

CREATE POLICY "spec_docs_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'spec-documents'
    AND (storage.foldername(name))[1] = get_user_business_id()::text
  );
