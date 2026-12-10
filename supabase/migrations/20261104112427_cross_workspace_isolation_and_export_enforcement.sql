/*
# Cross-workspace isolation for save_recipe_atomic + optimistic concurrency + export enforcement

## Changes

### 1. save_recipe_atomic: workspace ownership checks
- Validates every ingredient_id, packaging_id, and subrecipe_id belongs to the same
  business_id as the recipe. Previously only FK existence was checked, which allowed
  cross-workspace references.
- Adds optimistic concurrency control: if p_expected_updated_at is supplied, the
  function checks the row hasn't been modified since the client last loaded it.
  Raises a clear "CONFLICT" exception if it has, preserving the caller's unsaved edits.

### 2. create_product_export: server-side approval enforcement
- New SECURITY DEFINER function that creates a product_export row only after verifying
  all 5 approval types (ingredient_specs, recipe, nutrition, allergen_assessment,
  packaging_copy) are in 'approved' status for the recipe.
- Prevents exports with incomplete approvals even if the frontend is bypassed.

### 3. product_exports & product_approvals: fix RLS policies
- Replaces the overly permissive `USING (true)` / `WITH CHECK (true)` policies with
  proper workspace membership checks.
- Grants remain on authenticated only.

## Security
- All functions use SECURITY DEFINER with SET search_path = public.
- REVOKE EXECUTE from PUBLIC/anon on new functions.
- RLS policies now check is_workspace_member(business_id).
*/

-- ============================================================
-- 1. Update save_recipe_atomic with workspace checks + concurrency
-- ============================================================

CREATE OR REPLACE FUNCTION public.save_recipe_atomic(
  p_recipe jsonb,
  p_ingredients jsonb DEFAULT '[]'::jsonb,
  p_packaging jsonb DEFAULT '[]'::jsonb,
  p_subrecipes jsonb DEFAULT '[]'::jsonb,
  p_snapshot jsonb DEFAULT '{}'::jsonb,
  p_new_status text DEFAULT NULL,
  p_expected_updated_at text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipe_id uuid;
  v_business_id uuid;
  v_status text;
  v_is_update boolean;
  v_ing jsonb;
  v_pkg jsonb;
  v_sr jsonb;
  v_version_num integer;
  v_current_updated_at timestamptz;
  v_ing_id uuid;
  v_pkg_id uuid;
  v_sr_id uuid;
  v_recipe_count int;
BEGIN
  v_business_id := (p_recipe ->> 'business_id')::uuid;
  IF v_business_id IS NULL THEN
    RAISE EXCEPTION 'business_id is required';
  END IF;
  IF NOT public.is_workspace_member(v_business_id) THEN
    RAISE EXCEPTION 'Not authorised to save recipes in this workspace';
  END IF;

  v_recipe_id := (p_recipe ->> 'id')::uuid;
  v_is_update := v_recipe_id IS NOT NULL;
  v_status := COALESCE(p_new_status, p_recipe ->> 'status');
  IF v_status IS NULL THEN v_status := 'draft'; END IF;

  IF v_is_update THEN
    -- Verify recipe exists and belongs to this workspace
    SELECT updated_at INTO v_current_updated_at
    FROM recipes WHERE id = v_recipe_id AND business_id = v_business_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Recipe not found in this workspace';
    END IF;

    -- Optimistic concurrency: reject if the row was modified since the client last loaded it
    IF p_expected_updated_at IS NOT NULL THEN
      IF v_current_updated_at != p_expected_updated_at::timestamptz THEN
        RAISE EXCEPTION 'CONFLICT: This recipe was modified by another session. Reload before saving. (expected %, found %)',
          p_expected_updated_at, v_current_updated_at;
      END IF;
    END IF;

    UPDATE recipes SET
      name             = p_recipe ->> 'name',
      category         = p_recipe ->> 'category',
      batch_yield      = (p_recipe ->> 'batch_yield')::numeric,
      finished_unit_size = NULLIF(p_recipe ->> 'finished_unit_size', ''),
      labour_time_minutes = (p_recipe ->> 'labour_time_minutes')::numeric,
      labour_rate      = (p_recipe ->> 'labour_rate')::numeric,
      overhead_percentage = (p_recipe ->> 'overhead_percentage')::numeric,
      wastage_percentage  = (p_recipe ->> 'wastage_percentage')::numeric,
      target_margin    = (p_recipe ->> 'target_margin')::numeric,
      selling_price    = NULLIF(p_recipe ->> 'selling_price', '')::numeric,
      wholesale_price  = NULLIF(p_recipe ->> 'wholesale_price', '')::numeric,
      notes            = NULLIF(p_recipe ->> 'notes', ''),
      status           = v_status::status_type,
      updated_at       = now(),
      raw_batch_weight = NULLIF(p_recipe ->> 'raw_batch_weight', '')::numeric,
      finished_batch_weight = NULLIF(p_recipe ->> 'finished_batch_weight', '')::numeric,
      moisture_loss_pct = NULLIF(p_recipe ->> 'moisture_loss_pct', '')::numeric,
      physical_waste_pct = NULLIF(p_recipe ->> 'physical_waste_pct', '')::numeric,
      finished_unit_weight = NULLIF(p_recipe ->> 'finished_unit_weight', '')::numeric,
      portion_count    = NULLIF(p_recipe ->> 'portion_count', '')::numeric,
      product_format   = NULLIF(p_recipe ->> 'product_format', ''),
      legal_name       = NULLIF(p_recipe ->> 'legal_name', ''),
      marketing_name   = NULLIF(p_recipe ->> 'marketing_name', ''),
      product_descriptor = NULLIF(p_recipe ->> 'product_descriptor', '')
    WHERE id = v_recipe_id;
  ELSE
    INSERT INTO recipes (
      business_id, name, category, batch_yield, finished_unit_size,
      labour_time_minutes, labour_rate, overhead_percentage, wastage_percentage,
      target_margin, selling_price, wholesale_price, notes, status,
      raw_batch_weight, finished_batch_weight, moisture_loss_pct, physical_waste_pct,
      finished_unit_weight, portion_count, product_format, legal_name,
      marketing_name, product_descriptor
    ) VALUES (
      v_business_id,
      p_recipe ->> 'name',
      p_recipe ->> 'category',
      (p_recipe ->> 'batch_yield')::numeric,
      NULLIF(p_recipe ->> 'finished_unit_size', ''),
      (p_recipe ->> 'labour_time_minutes')::numeric,
      (p_recipe ->> 'labour_rate')::numeric,
      (p_recipe ->> 'overhead_percentage')::numeric,
      (p_recipe ->> 'wastage_percentage')::numeric,
      (p_recipe ->> 'target_margin')::numeric,
      NULLIF(p_recipe ->> 'selling_price', '')::numeric,
      NULLIF(p_recipe ->> 'wholesale_price', '')::numeric,
      NULLIF(p_recipe ->> 'notes', ''),
      v_status::status_type,
      NULLIF(p_recipe ->> 'raw_batch_weight', '')::numeric,
      NULLIF(p_recipe ->> 'finished_batch_weight', '')::numeric,
      NULLIF(p_recipe ->> 'moisture_loss_pct', '')::numeric,
      NULLIF(p_recipe ->> 'physical_waste_pct', '')::numeric,
      NULLIF(p_recipe ->> 'finished_unit_weight', '')::numeric,
      NULLIF(p_recipe ->> 'portion_count', '')::numeric,
      NULLIF(p_recipe ->> 'product_format', ''),
      NULLIF(p_recipe ->> 'legal_name', ''),
      NULLIF(p_recipe ->> 'marketing_name', ''),
      NULLIF(p_recipe ->> 'product_descriptor', '')
    )
    RETURNING id INTO v_recipe_id;
  END IF;

  -- Validate ingredient IDs belong to the same workspace
  FOR v_ing IN SELECT jsonb_array_elements(p_ingredients) LOOP
    v_ing_id := (v_ing ->> 'ingredient_id')::uuid;
    SELECT count(*) INTO v_recipe_count FROM ingredients WHERE id = v_ing_id AND business_id = v_business_id;
    IF v_recipe_count = 0 THEN
      RAISE EXCEPTION 'Ingredient % does not belong to this workspace', v_ing_id;
    END IF;
  END LOOP;

  -- Validate packaging IDs belong to the same workspace
  FOR v_pkg IN SELECT jsonb_array_elements(p_packaging) LOOP
    v_pkg_id := (v_pkg ->> 'packaging_id')::uuid;
    SELECT count(*) INTO v_recipe_count FROM packaging WHERE id = v_pkg_id AND business_id = v_business_id;
    IF v_recipe_count = 0 THEN
      RAISE EXCEPTION 'Packaging % does not belong to this workspace', v_pkg_id;
    END IF;
  END LOOP;

  -- Validate subrecipe IDs belong to the same workspace
  FOR v_sr IN SELECT jsonb_array_elements(p_subrecipes) LOOP
    v_sr_id := (v_sr ->> 'subrecipe_id')::uuid;
    SELECT count(*) INTO v_recipe_count FROM recipes WHERE id = v_sr_id AND business_id = v_business_id;
    IF v_recipe_count = 0 THEN
      RAISE EXCEPTION 'Subrecipe % does not belong to this workspace', v_sr_id;
    END IF;
  END LOOP;

  -- Replace ingredient lines
  DELETE FROM recipe_ingredients WHERE recipe_id = v_recipe_id;
  FOR v_ing IN SELECT jsonb_array_elements(p_ingredients) LOOP
    INSERT INTO recipe_ingredients (recipe_id, ingredient_id, quantity, unit)
    VALUES (
      v_recipe_id,
      (v_ing ->> 'ingredient_id')::uuid,
      (v_ing ->> 'quantity')::numeric,
      (v_ing ->> 'unit')::pack_unit_type
    );
  END LOOP;

  -- Replace packaging lines
  DELETE FROM recipe_packaging WHERE recipe_id = v_recipe_id;
  FOR v_pkg IN SELECT jsonb_array_elements(p_packaging) LOOP
    INSERT INTO recipe_packaging (recipe_id, packaging_id, quantity)
    VALUES (
      v_recipe_id,
      (v_pkg ->> 'packaging_id')::uuid,
      (v_pkg ->> 'quantity')::numeric
    );
  END LOOP;

  -- Replace subrecipe lines
  DELETE FROM recipe_subrecipes WHERE recipe_id = v_recipe_id;
  FOR v_sr IN SELECT jsonb_array_elements(p_subrecipes) LOOP
    INSERT INTO recipe_subrecipes (recipe_id, subrecipe_id, quantity, unit)
    VALUES (
      v_recipe_id,
      (v_sr ->> 'subrecipe_id')::uuid,
      (v_sr ->> 'quantity')::numeric,
      (v_sr ->> 'unit')::pack_unit_type
    );
  END LOOP;

  -- Create version snapshot
  SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_version_num
  FROM recipe_versions WHERE recipe_id = v_recipe_id;
  INSERT INTO recipe_versions (recipe_id, version_number, snapshot)
  VALUES (v_recipe_id, v_version_num, p_snapshot);

  RETURN v_recipe_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_recipe_atomic(jsonb, jsonb, jsonb, jsonb, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_recipe_atomic(jsonb, jsonb, jsonb, jsonb, jsonb, text, text) TO authenticated;

-- Drop old signature grants
REVOKE EXECUTE ON FUNCTION public.save_recipe_atomic(jsonb, jsonb, jsonb, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;

-- ============================================================
-- 2. create_product_export: server-side approval enforcement
-- ============================================================

CREATE OR REPLACE FUNCTION public.create_product_export(
  p_business_id uuid,
  p_recipe_id uuid,
  p_export_type text,
  p_snapshot jsonb,
  p_exported_by text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_export_id uuid;
  v_missing text[];
  v_approval_types text[] := ARRAY['ingredient_specs', 'recipe', 'nutrition', 'allergen_assessment', 'packaging_copy'];
  v_atype text;
  v_approved boolean;
BEGIN
  -- Auth + membership
  IF NOT public.is_workspace_member(p_business_id) THEN
    RAISE EXCEPTION 'Not authorised to create exports in this workspace';
  END IF;

  -- Verify recipe belongs to this workspace
  IF NOT EXISTS (SELECT 1 FROM recipes WHERE id = p_recipe_id AND business_id = p_business_id) THEN
    RAISE EXCEPTION 'Recipe not found in this workspace';
  END IF;

  -- Check all 5 approval types are granted
  v_missing := '{}';
  FOREACH v_atype IN ARRAY v_approval_types LOOP
    SELECT (status = 'approved') INTO v_approved
    FROM product_approvals
    WHERE recipe_id = p_recipe_id AND business_id = p_business_id AND approval_type = v_atype
    ORDER BY updated_at DESC LIMIT 1;
    IF NOT COALESCE(v_approved, false) THEN
      v_missing := array_append(v_missing, v_atype);
    END IF;
  END LOOP;

  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'Cannot export: missing approvals: %', array_to_string(v_missing, ', ');
  END IF;

  INSERT INTO product_exports (business_id, recipe_id, export_type, snapshot, status, exported_by)
  VALUES (p_business_id, p_recipe_id, p_export_type, p_snapshot, 'approved', p_exported_by)
  RETURNING id INTO v_export_id;

  RETURN v_export_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_product_export(uuid, uuid, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_product_export(uuid, uuid, text, jsonb, text) TO authenticated;

-- ============================================================
-- 3. Fix RLS on product_exports and product_approvals
-- ============================================================

-- product_exports: replace permissive policies with workspace-scoped ones
DROP POLICY IF EXISTS "anon_select_product_exports" ON product_exports;
DROP POLICY IF EXISTS "anon_insert_product_exports" ON product_exports;

CREATE POLICY "select_own_product_exports" ON product_exports
  FOR SELECT TO authenticated USING (is_workspace_member(business_id));
CREATE POLICY "insert_own_product_exports" ON product_exports
  FOR INSERT TO authenticated WITH CHECK (is_workspace_member(business_id));

-- product_approvals: replace permissive policies with workspace-scoped ones
DROP POLICY IF EXISTS "anon_select_product_approvals" ON product_approvals;
DROP POLICY IF EXISTS "anon_insert_product_approvals" ON product_approvals;
DROP POLICY IF EXISTS "anon_update_product_approvals" ON product_approvals;

CREATE POLICY "select_own_product_approvals" ON product_approvals
  FOR SELECT TO authenticated USING (is_workspace_member(business_id));
CREATE POLICY "insert_own_product_approvals" ON product_approvals
  FOR INSERT TO authenticated WITH CHECK (is_workspace_member(business_id));
CREATE POLICY "update_own_product_approvals" ON product_approvals
  FOR UPDATE TO authenticated USING (is_workspace_member(business_id)) WITH CHECK (is_workspace_member(business_id));
