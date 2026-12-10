/*
# Create second QA workspace for cross-workspace isolation testing

## Purpose
Creates a second business with its own ingredient, packaging, and recipe so integration
tests can verify that save_recipe_atomic and import_recipes_atomic reject cross-workspace
references using REAL existing records (not nonexistent IDs that just trigger FK errors).

## Records created
- businesses: QA Workspace B (id: 00000000-0000-0000-0000-000000000002)
- ingredients: QA-B Flour (in workspace B)
- packaging: QA-B Box (in workspace B)
- recipes: QA-B Test Recipe (in workspace B)
*/

INSERT INTO businesses (id, name, slug, currency) VALUES ('00000000-0000-0000-0000-000000000002', 'QA Workspace B', 'qa-workspace-b', 'GBP')
ON CONFLICT (id) DO NOTHING;

INSERT INTO ingredients (id, business_id, name, pack_unit, pack_size, pack_price, price_per_base_unit, base_unit, status, category)
VALUES (
  '00000000-0000-0000-0000-0000000000aa',
  '00000000-0000-0000-0000-000000000002',
  'QA-B Flour',
  'g', 1000, 5.00, 0.005, 'g', 'active', 'Test'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO packaging (id, business_id, name, pack_quantity, pack_price, cost_per_item, status, category)
VALUES (
  '00000000-0000-0000-0000-0000000000bb',
  '00000000-0000-0000-0000-000000000002',
  'QA-B Box',
  100, 10.00, 0.10, 'active', 'Test'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO recipes (id, business_id, name, category, batch_yield, labour_time_minutes, labour_rate, overhead_percentage, wastage_percentage, target_margin, status)
VALUES (
  '00000000-0000-0000-0000-0000000000cc',
  '00000000-0000-0000-0000-000000000002',
  'QA-B Test Recipe',
  'Test', 1, 0, 12, 10, 0, 65, 'draft'
)
ON CONFLICT (id) DO NOTHING;
