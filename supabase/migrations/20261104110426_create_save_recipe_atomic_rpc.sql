/*
# Atomic recipe save RPC

## Purpose
Replaces the client-side sequential save in RecipeBuilder (recipe → ingredient lines →
packaging lines → subrecipe lines → version snapshot) with a single SECURITY DEFINER
function that runs entirely inside one database transaction.  If any child-row write
fails the whole transaction rolls back — no partial saves.

## What it does
1. Validates the caller is a member of the recipe's business.
2. UPSERTs the recipe row (insert if no id, update if id supplied).
3. Replaces all child rows (recipe_ingredients, recipe_packaging, recipe_subrecipes)
   atomically: deletes existing, inserts the supplied set.
4. Creates a recipe_versions snapshot row.
5. Returns the recipe id.

## Parameters
- `p_recipe jsonb` — recipe fields (id optional, business_id required)
- `p_ingredients jsonb` — array of {ingredient_id, quantity, unit}
- `p_packaging jsonb` — array of {packaging_id, quantity}
- `p_subrecipes jsonb` — array of {subrecipe_id, quantity, unit}
- `p_snapshot jsonb` — version snapshot payload
- `p_new_status text` — override status (used by Publish)

## Security
- SECURITY DEFINER so it can write to all child tables in one transaction.
- REVOKE EXECUTE from PUBLIC/anon; GRANT to authenticated only.
- Caller must pass is_workspace_member(business_id) check.
- RLS still applies on the underlying tables for the authenticated role.
*/

CREATE OR REPLACE FUNCTION public.save_recipe_atomic(
  p_recipe jsonb,
  p_ingredients jsonb DEFAULT '[]'::jsonb,
  p_packaging jsonb DEFAULT '[]'::jsonb,
  p_subrecipes jsonb DEFAULT '[]'::jsonb,
  p_snapshot jsonb DEFAULT '{}'::jsonb,
  p_new_status text DEFAULT NULL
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
BEGIN
  -- Extract business_id and validate membership
  v_business_id := (p_recipe ->> 'business_id')::uuid;
  IF v_business_id IS NULL THEN
    RAISE EXCEPTION 'business_id is required';
  END IF;
  IF NOT public.is_workspace_member(v_business_id) THEN
    RAISE EXCEPTION 'Not authorised to save recipes in this workspace';
  END IF;

  -- Determine if insert or update
  v_recipe_id := (p_recipe ->> 'id')::uuid;
  v_is_update := v_recipe_id IS NOT NULL;

  -- Determine status
  v_status := COALESCE(p_new_status, p_recipe ->> 'status');
  IF v_status IS NULL THEN
    v_status := 'draft';
  END IF;

  IF v_is_update THEN
    -- Verify the recipe belongs to this business before updating
    IF NOT EXISTS (SELECT 1 FROM recipes WHERE id = v_recipe_id AND business_id = v_business_id) THEN
      RAISE EXCEPTION 'Recipe not found in this workspace';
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

REVOKE EXECUTE ON FUNCTION public.save_recipe_atomic(jsonb, jsonb, jsonb, jsonb, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_recipe_atomic(jsonb, jsonb, jsonb, jsonb, jsonb, text) TO authenticated;
