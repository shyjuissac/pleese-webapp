/*
# Fix import_recipes_atomic: record-to-jsonb assignment crash

## Root Cause
The `import_recipes_atomic` function declared `v_recipe_record record;` and then
assigned a `jsonb` value to it (`v_recipe_record := jsonb_array_element(v_recipes, v_recipe_idx)`).
PL/pgSQL cannot assign jsonb to an anonymous `record` variable — it throws
"input of anonymous composite types is not implemented" and the entire function aborts
before any writes occur. This is why the importer silently returned to review
with no error shown and no recipe persisted.

## Fix
- Change `v_recipe_record` from `record` to `jsonb`.
- Access fields with `->>` directly on the jsonb variable (no change in logic).
- `v_ing_record`, `v_line_record`, and `v_ref_record` remain `record` — they are
  populated by FOR...IN SELECT loops, which correctly populate record variables.

## Security
- No security changes. Function remains SECURITY DEFINER, search_path = public.
- EXECUTE revoked from PUBLIC/anon, granted to authenticated only.
*/

CREATE OR REPLACE FUNCTION import_recipes_atomic(p_payload jsonb, p_operation_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_business_id uuid;
  v_user_id uuid := auth.uid();
  v_existing_ids uuid[];
  v_new_ingredients jsonb;
  v_recipes jsonb;
  v_ing_record record;
  v_new_ing_ids jsonb := '{}'::jsonb;
  v_recipe_record jsonb;
  v_recipe_id uuid;
  v_created_recipe_ids uuid[] := '{}';
  v_line_record record;
  v_ing_id uuid;
  v_ref_record record;
  v_sub_id uuid;
  v_recipe_index_map jsonb := '{}'::jsonb;
  v_recipe_idx int;
  v_category text;
  v_status text;
  v_name text;
BEGIN
  v_business_id := (p_payload->>'business_id')::uuid;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT is_workspace_member(v_business_id) THEN
    RAISE EXCEPTION 'Not authorized for this workspace';
  END IF;

  -- Idempotency: return prior results if same operation_key completed
  SELECT created_recipe_ids INTO v_existing_ids
  FROM import_operations
  WHERE business_id = v_business_id AND operation_key = p_operation_key AND status = 'completed';

  IF v_existing_ids IS NOT NULL THEN
    RETURN jsonb_build_object(
      'idempotent', true,
      'recipe_ids', v_existing_ids,
      'count', array_length(v_existing_ids, 1)
    );
  END IF;

  v_new_ingredients := p_payload->'new_ingredients';
  v_recipes := p_payload->'recipes';

  -- Phase 1: Create new ingredients
  IF v_new_ingredients IS NOT NULL THEN
    FOR v_ing_record IN
      SELECT
        (elem->>'temp_key') AS temp_key,
        (elem->>'name') AS name,
        (elem->>'pack_unit') AS pack_unit,
        (elem->>'category') AS category
      FROM jsonb_array_elements(v_new_ingredients) AS elem
    LOOP
      SELECT id INTO v_ing_id
      FROM ingredients
      WHERE business_id = v_business_id AND lower(trim(name)) = lower(trim(v_ing_record.name))
      LIMIT 1;

      IF v_ing_id IS NULL THEN
        INSERT INTO ingredients (
          business_id, name, category, pack_size, pack_unit, pack_price,
          vat_status, wastage_percentage, price_per_base_unit, base_unit, status, last_updated
        ) VALUES (
          v_business_id, trim(v_ing_record.name), COALESCE(v_ing_record.category, 'General'),
          1000,
          CASE WHEN v_ing_record.pack_unit IN ('g','kg','ml','L','each') THEN v_ing_record.pack_unit::pack_unit_type ELSE 'g'::pack_unit_type END,
          0, 'zero', 0, 0, 'g', 'active', now()
        )
        RETURNING id INTO v_ing_id;
      END IF;

      v_new_ing_ids := v_new_ing_ids || jsonb_build_object(v_ing_record.temp_key, v_ing_id);
    END LOOP;
  END IF;

  -- Phase 2: Validate no duplicate recipe names
  FOR v_recipe_idx IN 0..jsonb_array_length(v_recipes) - 1 LOOP
    v_recipe_record := jsonb_array_element(v_recipes, v_recipe_idx);
    v_name := trim(v_recipe_record->>'name');
    IF v_name = '' THEN
      RAISE EXCEPTION 'Recipe name cannot be empty';
    END IF;

    PERFORM 1
    FROM recipes
    WHERE business_id = v_business_id AND lower(trim(name)) = lower(v_name)
    LIMIT 1;

    IF FOUND THEN
      RAISE EXCEPTION 'Recipe "%" already exists in this workspace', v_name;
    END IF;
  END LOOP;

  -- Phase 3a: Create non-assembly recipes
  FOR v_recipe_idx IN 0..jsonb_array_length(v_recipes) - 1 LOOP
    v_recipe_record := jsonb_array_element(v_recipes, v_recipe_idx);
    IF (v_recipe_record->>'type') = 'assembly' THEN
      CONTINUE;
    END IF;

    v_category := COALESCE(v_recipe_record->>'category', 'Uncategorised');
    v_status := COALESCE(v_recipe_record->>'status', 'draft');

    INSERT INTO recipes (
      business_id, name, category, batch_yield, finished_unit_weight, notes, status
    ) VALUES (
      v_business_id, trim(v_recipe_record->>'name'), v_category,
      COALESCE((v_recipe_record->>'batch_yield')::numeric, 1),
      CASE WHEN v_recipe_record->>'finished_unit_weight' IS NOT NULL
           THEN (v_recipe_record->>'finished_unit_weight')::numeric ELSE NULL END,
      v_recipe_record->>'notes',
      v_status::status_type
    )
    RETURNING id INTO v_recipe_id;

    v_recipe_index_map := v_recipe_index_map || jsonb_build_object(v_recipe_idx::text, v_recipe_id);
    v_created_recipe_ids := array_append(v_created_recipe_ids, v_recipe_id);

    -- Insert ingredient lines
    IF v_recipe_record->'ingredients' IS NOT NULL THEN
      FOR v_line_record IN
        SELECT
          (elem->>'ingredient_id') AS ingredient_id,
          (elem->>'new_ingredient_key') AS new_ingredient_key,
          (elem->>'name') AS name,
          (elem->>'quantity')::numeric AS quantity,
          (elem->>'unit') AS unit,
          (elem->>'wastage_percentage')::numeric AS wastage_percentage
        FROM jsonb_array_elements(v_recipe_record->'ingredients') AS elem
      LOOP
        v_ing_id := NULL;
        IF v_line_record.ingredient_id IS NOT NULL THEN
          v_ing_id := v_line_record.ingredient_id::uuid;
        ELSIF v_line_record.new_ingredient_key IS NOT NULL THEN
          v_ing_id := (v_new_ing_ids ->> v_line_record.new_ingredient_key)::uuid;
        END IF;

        IF v_ing_id IS NULL AND v_line_record.name IS NOT NULL THEN
          SELECT id INTO v_ing_id
          FROM ingredients
          WHERE business_id = v_business_id AND lower(trim(name)) = lower(trim(v_line_record.name))
          LIMIT 1;
        END IF;

        IF v_ing_id IS NOT NULL AND v_line_record.quantity IS NOT NULL AND v_line_record.quantity > 0 THEN
          INSERT INTO recipe_ingredients (recipe_id, ingredient_id, quantity, unit, wastage_percentage)
          VALUES (
            v_recipe_id, v_ing_id, v_line_record.quantity,
            CASE WHEN v_line_record.unit IN ('g','kg','ml','L','each') THEN v_line_record.unit::pack_unit_type ELSE 'g'::pack_unit_type END,
            COALESCE(v_line_record.wastage_percentage, 0)
          );
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  -- Phase 3b: Create assembly recipes (can reference previously created recipes)
  FOR v_recipe_idx IN 0..jsonb_array_length(v_recipes) - 1 LOOP
    v_recipe_record := jsonb_array_element(v_recipes, v_recipe_idx);
    IF (v_recipe_record->>'type') != 'assembly' THEN
      CONTINUE;
    END IF;

    v_category := COALESCE(v_recipe_record->>'category', 'Uncategorised');
    v_status := COALESCE(v_recipe_record->>'status', 'draft');

    INSERT INTO recipes (
      business_id, name, category, batch_yield, finished_unit_weight, notes, status
    ) VALUES (
      v_business_id, trim(v_recipe_record->>'name'), v_category,
      COALESCE((v_recipe_record->>'batch_yield')::numeric, 1),
      CASE WHEN v_recipe_record->>'finished_unit_weight' IS NOT NULL
           THEN (v_recipe_record->>'finished_unit_weight')::numeric ELSE NULL END,
      v_recipe_record->>'notes',
      v_status::status_type
    )
    RETURNING id INTO v_recipe_id;

    v_recipe_index_map := v_recipe_index_map || jsonb_build_object(v_recipe_idx::text, v_recipe_id);
    v_created_recipe_ids := array_append(v_created_recipe_ids, v_recipe_id);

    -- Insert ingredient lines
    IF v_recipe_record->'ingredients' IS NOT NULL THEN
      FOR v_line_record IN
        SELECT
          (elem->>'ingredient_id') AS ingredient_id,
          (elem->>'new_ingredient_key') AS new_ingredient_key,
          (elem->>'name') AS name,
          (elem->>'quantity')::numeric AS quantity,
          (elem->>'unit') AS unit
        FROM jsonb_array_elements(v_recipe_record->'ingredients') AS elem
      LOOP
        v_ing_id := NULL;
        IF v_line_record.ingredient_id IS NOT NULL THEN
          v_ing_id := v_line_record.ingredient_id::uuid;
        ELSIF v_line_record.new_ingredient_key IS NOT NULL THEN
          v_ing_id := (v_new_ing_ids ->> v_line_record.new_ingredient_key)::uuid;
        END IF;

        IF v_ing_id IS NULL AND v_line_record.name IS NOT NULL THEN
          SELECT id INTO v_ing_id
          FROM ingredients
          WHERE business_id = v_business_id AND lower(trim(name)) = lower(trim(v_line_record.name))
          LIMIT 1;
        END IF;

        IF v_ing_id IS NOT NULL AND v_line_record.quantity IS NOT NULL AND v_line_record.quantity > 0 THEN
          INSERT INTO recipe_ingredients (recipe_id, ingredient_id, quantity, unit)
          VALUES (
            v_recipe_id, v_ing_id, v_line_record.quantity,
            CASE WHEN v_line_record.unit IN ('g','kg','ml','L','each') THEN v_line_record.unit::pack_unit_type ELSE 'g'::pack_unit_type END
          );
        END IF;
      END LOOP;
    END IF;

    -- Insert subrecipe references
    IF v_recipe_record->'subrecipe_refs' IS NOT NULL THEN
      FOR v_ref_record IN
        SELECT
          (elem->>'recipe_index')::int AS recipe_index,
          (elem->>'quantity')::numeric AS quantity,
          (elem->>'unit') AS unit
        FROM jsonb_array_elements(v_recipe_record->'subrecipe_refs') AS elem
      LOOP
        v_sub_id := (v_recipe_index_map ->> v_ref_record.recipe_index::text)::uuid;
        IF v_sub_id IS NOT NULL AND v_ref_record.quantity IS NOT NULL AND v_ref_record.quantity > 0 THEN
          INSERT INTO recipe_subrecipes (recipe_id, subrecipe_id, quantity, unit)
          VALUES (
            v_recipe_id, v_sub_id, v_ref_record.quantity,
            CASE WHEN v_ref_record.unit IN ('g','kg','ml','L','each') THEN v_ref_record.unit::pack_unit_type ELSE 'g'::pack_unit_type END
          );
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  -- Phase 4: Record the import operation for idempotency
  INSERT INTO import_operations (business_id, operation_key, created_recipe_ids, status)
  VALUES (v_business_id, p_operation_key, v_created_recipe_ids, 'completed');

  RETURN jsonb_build_object(
    'idempotent', false,
    'recipe_ids', v_created_recipe_ids,
    'count', array_length(v_created_recipe_ids, 1),
    'new_ingredient_ids', v_new_ing_ids
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION import_recipes_atomic(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION import_recipes_atomic(jsonb, text) TO authenticated;
