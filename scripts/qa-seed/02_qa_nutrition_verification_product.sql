/*
# QA Nutrition Verification Product

Creates an isolated QA product in Workspace B with:
- 3 ingredients (flour, sugar, butter) with complete specs, allergens, and nutrition
- 1 recipe (QA Verification Cake) with explicit quantities and batch weights
- All data is deterministic for independent nutrition verification

Ingredient nutrition per 100g (explicitly set):
- QA-V Flour:   energy_kj=1450, energy_kcal=340, fat=1.5, saturates=0.3, carbs=72, sugars=1.2, fibre=2.5, protein=10, salt=0.005, sodium=0.002
- QA-V Sugar:   energy_kcal=400, fat=0, saturates=0, carbs=100, sugars=100, fibre=0, protein=0, salt=0.01, sodium=0.004
- QA-V Butter:  energy_kj=3000, energy_kcal=720, fat=82, saturates=54, carbs=0.5, sugars=0.5, fibre=0, protein=0.5, salt=0.8, sodium=0.315

Recipe: 200g flour + 100g sugar + 50g butter = 350g raw, 300g finished (14.3% loss), 50g portion, 6 portions
*/

-- Ingredients (use fixed UUIDs for deterministic tests)
INSERT INTO ingredients (id, business_id, name, category, pack_size, pack_unit, base_unit, price_per_base_unit, status)
VALUES
  ('00000000-0000-0000-0001-000000000001', '00000000-0000-0000-0000-000000000002', 'QA-V Flour', 'Dry Goods', 1, 'kg', 'g', 0.005, 'active'),
  ('00000000-0000-0000-0001-000000000002', '00000000-0000-0000-0000-000000000002', 'QA-V Sugar', 'Dry Goods', 1, 'kg', 'g', 0.008, 'active'),
  ('00000000-0000-0000-0001-000000000003', '00000000-0000-0000-0000-000000000002', 'QA-V Butter', 'Dairy', 1, 'kg', 'g', 0.012, 'active')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;

-- Specs for each ingredient
INSERT INTO ingredient_specs (id, ingredient_id, spec_version, verification_status, supplier_product_name)
VALUES
  ('00000000-0000-0000-0002-000000000001', '00000000-0000-0000-0001-000000000001', '1', 'verified', 'QA-V Flour Spec'),
  ('00000000-0000-0000-0002-000000000002', '00000000-0000-0000-0001-000000000002', '1', 'verified', 'QA-V Sugar Spec'),
  ('00000000-0000-0000-0002-000000000003', '00000000-0000-0000-0001-000000000003', '1', 'verified', 'QA-V Butter Spec')
ON CONFLICT (id) DO UPDATE SET verification_status = 'verified';

-- Allergens per ingredient
INSERT INTO ingredient_allergens (id, spec_id, allergen, status, specific_source)
VALUES
  -- Flour: cereals containing gluten (wheat)
  ('00000000-0000-0000-0003-000000000001', '00000000-0000-0000-0002-000000000001', 'cereals', 'present', 'wheat'),
  ('00000000-0000-0000-0003-000000000002', '00000000-0000-0000-0002-000000000002', 'cereals', 'reviewed_absent', null),
  ('00000000-0000-0000-0003-000000000003', '00000000-0000-0000-0002-000000000002', 'milk', 'reviewed_absent', null),
  ('00000000-0000-0000-0003-000000000004', '00000000-0000-0000-0002-000000000002', 'eggs', 'reviewed_absent', null),
  -- Butter: milk
  ('00000000-0000-0000-0003-000000000005', '00000000-0000-0000-0002-000000000003', 'milk', 'present', 'milk'),
  ('00000000-0000-0000-0003-000000000006', '00000000-0000-0000-0002-000000000003', 'cereals', 'reviewed_absent', null),
  ('00000000-0000-0000-0003-000000000007', '00000000-0000-0000-0002-000000000003', 'eggs', 'reviewed_absent', null),
  -- Flour: milk/eggs reviewed absent
  ('00000000-0000-0000-0003-000000000008', '00000000-0000-0000-0002-000000000001', 'milk', 'reviewed_absent', null),
  ('00000000-0000-0000-0003-000000000009', '00000000-0000-0000-0002-000000000001', 'eggs', 'reviewed_absent', null)
ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status;

-- Nutrition per 100g for each ingredient
INSERT INTO ingredient_nutrition (id, spec_id, basis, energy_kj, energy_kcal, fat, saturates, carbohydrate, sugars, fibre, protein, salt, sodium, source)
VALUES
  ('00000000-0000-0000-0004-000000000001', '00000000-0000-0000-0002-000000000001', 'as_sold', 1450, 340, 1.5, 0.3, 72, 1.2, 2.5, 10, 0.005, 0.002, 'supplier_spec'),
  ('00000000-0000-0000-0004-000000000002', '00000000-0000-0000-0002-000000000002', 'as_sold', 1700, 400, 0, 0, 100, 100, 0, 0, 0.01, 0.004, 'supplier_spec'),
  ('00000000-0000-0000-0004-000000000003', '00000000-0000-0000-0002-000000000003', 'as_sold', 3000, 720, 82, 54, 0.5, 0.5, 0, 0.5, 0.8, 0.315, 'supplier_spec')
ON CONFLICT (id) DO UPDATE SET
  energy_kj = EXCLUDED.energy_kj, energy_kcal = EXCLUDED.energy_kcal,
  fat = EXCLUDED.fat, saturates = EXCLUDED.saturates,
  carbohydrate = EXCLUDED.carbohydrate, sugars = EXCLUDED.sugars,
  fibre = EXCLUDED.fibre, protein = EXCLUDED.protein,
  salt = EXCLUDED.salt, sodium = EXCLUDED.sodium;

-- Recipe with explicit production data
INSERT INTO recipes (id, business_id, name, category, batch_yield, labour_time_minutes, labour_rate, overhead_percentage, wastage_percentage, target_margin, selling_price, notes, status, raw_batch_weight, finished_batch_weight, finished_unit_weight, portion_count, product_format, legal_name)
VALUES (
  '00000000-0000-0000-0005-000000000001',
  '00000000-0000-0000-0000-000000000002',
  'QA Verification Cake',
  'Cakes',
  6,
  60, 12, 10, 0, 65, 3.50,
  'QA verification product — not for commercial use',
  'draft',
  350, 300, 50, 6,
  'ambient',
  'QA Verification Cake'
)
ON CONFLICT (id) DO UPDATE SET
  raw_batch_weight = EXCLUDED.raw_batch_weight,
  finished_batch_weight = EXCLUDED.finished_batch_weight,
  finished_unit_weight = EXCLUDED.finished_unit_weight,
  portion_count = EXCLUDED.portion_count,
  selling_price = EXCLUDED.selling_price;

-- Recipe ingredients
INSERT INTO recipe_ingredients (id, recipe_id, ingredient_id, quantity, unit)
VALUES
  ('00000000-0000-0000-0006-000000000001', '00000000-0000-0000-0005-000000000001', '00000000-0000-0000-0001-000000000001', 200, 'g'),
  ('00000000-0000-0000-0006-000000000002', '00000000-0000-0000-0005-000000000001', '00000000-0000-0000-0001-000000000002', 100, 'g'),
  ('00000000-0000-0000-0006-000000000003', '00000000-0000-0000-0005-000000000001', '00000000-0000-0000-0001-000000000003', 50, 'g')
ON CONFLICT (id) DO UPDATE SET quantity = EXCLUDED.quantity, unit = EXCLUDED.unit;

-- Ensure workspace membership for test user
INSERT INTO workspace_members (business_id, user_id, role)
VALUES ('00000000-0000-0000-0000-000000000002', 'a30ef701-7c5e-4b1f-b2d9-73dc025aaf7f', 'owner')
ON CONFLICT (business_id, user_id) DO NOTHING;
