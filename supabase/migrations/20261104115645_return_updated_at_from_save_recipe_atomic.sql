/*
# Return committed updated_at from save_recipe_atomic

## Purpose
The RPC previously returned only the recipe uuid. The frontend then had to
make a second SELECT to fetch the new updated_at for optimistic concurrency.
That extra round-trip is unnecessary and introduces a race window.

## Changes
- DROPs the existing uuid-returning function first (required by Postgres to change return type)
- Recreates with return type jsonb — returns { "id": uuid, "updated_at": timestamptz }
- Both INSERT and UPDATE paths capture updated_at via RETURNING
- All validation, workspace checks, concurrency, child-row replacement, version snapshot unchanged
- Re-grants EXECUTE to authenticated only

## Security
- SECURITY DEFINER with SET search_path = public preserved
- REVOKE EXECUTE FROM PUBLIC, anon maintained
*/
DROP FUNCTION IF EXISTS public.save_recipe_atomic(jsonb, jsonb, jsonb, jsonb, jsonb, text, text);

CREATE OR REPLACE FUNCTION public.save_recipe_atomic(
  p_recipe jsonb,
  p_ingredients jsonb DEFAULT '[]'::jsonb,
  p_packaging jsonb DEFAULT '[]'::jsonb,
  p_subrecipes jsonb DEFAULT '[]'::jsonb,
  p_snapshot jsonb DEFAULT '{}'::jsonb,
  p_new_status text DEFAULT NULL,
  p_expected_updated_at text DEFAULT NULL
) RETURNS jsonb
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
  v_new_updated_at timestamptz;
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
    SELECT updated_at INTO v_current_updated_at
    FROM recipes WHERE id = v_recipe_id AND business_id = v_business_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Recipe not found in this workspace';
    END IF;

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
    WHERE id = v_recipe_id
    RETURNING updated_at INTO v_new_updated_at;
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
    RETURNING id, updated_at INTO v_recipe_id, v_new_updated_at;
  END IF;

  FOR v_ing IN SELECT jsonb_array_elements(p_ingredients) LOOP
    v_ing_id := (v_ing ->> 'ingredient_id')::uuid;
    SELECT count(*) INTO v_recipe_count FROM ingredients WHERE id = v_ing_id AND business_id = v_business_id;
    IF v_recipe_count = 0 THEN
      RAISE EXCEPTION 'Ingredient % does not belong to this workspace', v_ing_id;
    END IF;
  END LOOP;

  FOR v_pkg IN SELECT jsonb_array_elements(p_packaging) LOOP
    v_pkg_id := (v_pkg ->> 'packaging_id')::uuid;
    SELECT count(*) INTO v_recipe_count FROM packaging WHERE id = v_pkg_id AND business_id = v_business_id;
    IF v_recipe_count = 0 THEN
      RAISE EXCEPTION 'Packaging % does not belong to this workspace', v_pkg_id;
    END IF;
  END LOOP;

  FOR v_sr IN SELECT jsonb_array_elements(p_subrecipes) LOOP
    v_sr_id := (v_sr ->> 'subrecipe_id')::uuid;
    SELECT count(*) INTO v_recipe_count FROM recipes WHERE id = v_sr_id AND business_id = v_business_id;
    IF v_recipe_count = 0 THEN
      RAISE EXCEPTION 'Subrecipe % does not belong to this workspace', v_sr_id;
    END IF;
  END LOOP;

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

  DELETE FROM recipe_packaging WHERE recipe_id = v_recipe_id;
  FOR v_pkg IN SELECT jsonb_array_elements(p_packaging) LOOP
    INSERT INTO recipe_packaging (recipe_id, packaging_id, quantity)
    VALUES (
      v_recipe_id,
      (v_pkg ->> 'packaging_id')::uuid,
      (v_pkg ->> 'quantity')::numeric
    );
  END LOOP;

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

  SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_version_num
  FROM recipe_versions WHERE recipe_id = v_recipe_id;
  INSERT INTO recipe_versions (recipe_id, version_number, snapshot)
  VALUES (v_recipe_id, v_version_num, p_snapshot);

  RETURN jsonb_build_object('id', v_recipe_id, 'updated_at', v_new_updated_at);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_recipe_atomic(jsonb, jsonb, jsonb, jsonb, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_recipe_atomic(jsonb, jsonb, jsonb, jsonb, jsonb, text, text) TO authenticated;
