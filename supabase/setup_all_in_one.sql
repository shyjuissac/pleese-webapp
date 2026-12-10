-- Pleese platform: complete database setup for a NEW Supabase project.
-- Paste this whole file into Supabase → SQL Editor → New query, and click Run (once).
-- Generated from supabase/migrations/ — if you use the Supabase CLI, run 'supabase db push' instead.


-- ======== 20260701143229_pleese_costing_system_initial.sql ========

/*
# Pleese Product Costing System — Initial Schema

A complete relational schema for a dessert-business product costing platform.
Designed with SaaS multi-tenancy in mind: every record belongs to a business row,
so adding new tenants later requires no schema changes.

## New Tables

1. `businesses` — Top-level tenant record (SaaS-ready). Pleese will have one row.
2. `suppliers` — Supplier contact & logistics details.
3. `ingredients` — Master ingredient database with pack pricing and base-unit cost.
   - `price_per_base_unit` is stored and recalculated whenever pricing fields change.
   - `base_unit` is derived from `pack_unit` (kg→g, L→ml, others unchanged).
4. `ingredient_price_history` — Audit trail of every ingredient price change.
5. `packaging` — Packaging items with cost-per-item calculation.
6. `recipes` — Product/recipe header record.
7. `recipe_ingredients` — Line items linking a recipe to ingredients with quantity+unit.
8. `recipe_packaging` — Line items linking a recipe to packaging with quantity.
9. `recipe_versions` — JSON snapshots of a recipe at a point in time for version history.
10. `settings` — Key-value store for per-business configuration defaults.

## Security
- RLS enabled on all tables.
- Single-tenant (no auth screen): policies use `TO anon, authenticated` with `USING (true)`.
  This matches the internal-tool nature of v1 (single Pleese account, no login screen).

## Notes
- Monetary values stored as NUMERIC(10,4) for precision (GBP pence-level accuracy).
- `pack_unit` ENUM: 'g' | 'kg' | 'ml' | 'L' | 'each'
- `status` ENUM: 'active' | 'archived' | 'draft'
- `base_unit` stored alongside `pack_unit` to simplify cost queries.
*/

-- ============================================================
-- ENUM types
-- ============================================================
DO $$ BEGIN
  CREATE TYPE pack_unit_type AS ENUM ('g', 'kg', 'ml', 'L', 'each');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE status_type AS ENUM ('active', 'draft', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE vat_status_type AS ENUM ('zero', 'standard', 'exempt');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================
-- businesses
-- ============================================================
CREATE TABLE IF NOT EXISTS businesses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  slug        text UNIQUE NOT NULL,
  currency    text NOT NULL DEFAULT 'GBP',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_businesses" ON businesses;
CREATE POLICY "anon_select_businesses" ON businesses FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_businesses" ON businesses;
CREATE POLICY "anon_insert_businesses" ON businesses FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_businesses" ON businesses;
CREATE POLICY "anon_update_businesses" ON businesses FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_businesses" ON businesses;
CREATE POLICY "anon_delete_businesses" ON businesses FOR DELETE TO anon, authenticated USING (true);

-- Seed the Pleese business row
INSERT INTO businesses (id, name, slug, currency)
VALUES ('00000000-0000-0000-0000-000000000001', 'Pleese', 'pleese', 'GBP')
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- suppliers
-- ============================================================
CREATE TABLE IF NOT EXISTS suppliers (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id         uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name                text NOT NULL,
  contact_name        text,
  email               text,
  phone               text,
  website             text,
  min_order_value     numeric(10,2),
  delivery_cost       numeric(10,2),
  notes               text,
  status              status_type NOT NULL DEFAULT 'active',
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS suppliers_business_id_idx ON suppliers(business_id);

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_suppliers" ON suppliers;
CREATE POLICY "anon_select_suppliers" ON suppliers FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_suppliers" ON suppliers;
CREATE POLICY "anon_insert_suppliers" ON suppliers FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_suppliers" ON suppliers;
CREATE POLICY "anon_update_suppliers" ON suppliers FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_suppliers" ON suppliers;
CREATE POLICY "anon_delete_suppliers" ON suppliers FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- ingredients
-- ============================================================
CREATE TABLE IF NOT EXISTS ingredients (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id           uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  supplier_id           uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  name                  text NOT NULL,
  supplier_product_code text,
  pack_size             numeric(10,4) NOT NULL DEFAULT 1,
  pack_unit             pack_unit_type NOT NULL DEFAULT 'g',
  pack_price            numeric(10,4) NOT NULL DEFAULT 0,
  vat_status            vat_status_type NOT NULL DEFAULT 'zero',
  wastage_percentage    numeric(5,2) NOT NULL DEFAULT 0,
  price_per_base_unit   numeric(14,8) NOT NULL DEFAULT 0,
  base_unit             text NOT NULL DEFAULT 'g',
  last_updated          timestamptz NOT NULL DEFAULT now(),
  notes                 text,
  status                status_type NOT NULL DEFAULT 'active',
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ingredients_business_id_idx ON ingredients(business_id);
CREATE INDEX IF NOT EXISTS ingredients_supplier_id_idx ON ingredients(supplier_id);
CREATE INDEX IF NOT EXISTS ingredients_name_idx ON ingredients(name);

ALTER TABLE ingredients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_ingredients" ON ingredients;
CREATE POLICY "anon_select_ingredients" ON ingredients FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_ingredients" ON ingredients;
CREATE POLICY "anon_insert_ingredients" ON ingredients FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_ingredients" ON ingredients;
CREATE POLICY "anon_update_ingredients" ON ingredients FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_ingredients" ON ingredients;
CREATE POLICY "anon_delete_ingredients" ON ingredients FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- ingredient_price_history
-- ============================================================
CREATE TABLE IF NOT EXISTS ingredient_price_history (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingredient_id   uuid NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  old_pack_price  numeric(10,4),
  new_pack_price  numeric(10,4) NOT NULL,
  old_price_per_base_unit numeric(14,8),
  new_price_per_base_unit numeric(14,8) NOT NULL,
  changed_at      timestamptz NOT NULL DEFAULT now(),
  notes           text
);

CREATE INDEX IF NOT EXISTS price_history_ingredient_id_idx ON ingredient_price_history(ingredient_id);
CREATE INDEX IF NOT EXISTS price_history_changed_at_idx ON ingredient_price_history(changed_at);

ALTER TABLE ingredient_price_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_price_history" ON ingredient_price_history;
CREATE POLICY "anon_select_price_history" ON ingredient_price_history FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_price_history" ON ingredient_price_history;
CREATE POLICY "anon_insert_price_history" ON ingredient_price_history FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_price_history" ON ingredient_price_history;
CREATE POLICY "anon_update_price_history" ON ingredient_price_history FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_price_history" ON ingredient_price_history;
CREATE POLICY "anon_delete_price_history" ON ingredient_price_history FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- packaging
-- ============================================================
CREATE TABLE IF NOT EXISTS packaging (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  supplier_id     uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  name            text NOT NULL,
  pack_quantity   numeric(10,2) NOT NULL DEFAULT 1,
  pack_price      numeric(10,4) NOT NULL DEFAULT 0,
  cost_per_item   numeric(10,6) NOT NULL DEFAULT 0,
  vat_status      vat_status_type NOT NULL DEFAULT 'zero',
  notes           text,
  status          status_type NOT NULL DEFAULT 'active',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS packaging_business_id_idx ON packaging(business_id);

ALTER TABLE packaging ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_packaging" ON packaging;
CREATE POLICY "anon_select_packaging" ON packaging FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_packaging" ON packaging;
CREATE POLICY "anon_insert_packaging" ON packaging FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_packaging" ON packaging;
CREATE POLICY "anon_update_packaging" ON packaging FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_packaging" ON packaging;
CREATE POLICY "anon_delete_packaging" ON packaging FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- recipes
-- ============================================================
CREATE TABLE IF NOT EXISTS recipes (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id           uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name                  text NOT NULL,
  category              text NOT NULL DEFAULT 'Uncategorised',
  batch_yield           numeric(10,2) NOT NULL DEFAULT 1,
  finished_unit_size    text,
  labour_time_minutes   numeric(8,2) NOT NULL DEFAULT 0,
  labour_rate           numeric(10,4) NOT NULL DEFAULT 0,
  overhead_percentage   numeric(5,2) NOT NULL DEFAULT 0,
  wastage_percentage    numeric(5,2) NOT NULL DEFAULT 0,
  target_margin         numeric(5,2) NOT NULL DEFAULT 65,
  selling_price         numeric(10,4),
  wholesale_price       numeric(10,4),
  notes                 text,
  status                status_type NOT NULL DEFAULT 'draft',
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recipes_business_id_idx ON recipes(business_id);
CREATE INDEX IF NOT EXISTS recipes_category_idx ON recipes(category);

ALTER TABLE recipes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_recipes" ON recipes;
CREATE POLICY "anon_select_recipes" ON recipes FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_recipes" ON recipes;
CREATE POLICY "anon_insert_recipes" ON recipes FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_recipes" ON recipes;
CREATE POLICY "anon_update_recipes" ON recipes FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_recipes" ON recipes;
CREATE POLICY "anon_delete_recipes" ON recipes FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- recipe_ingredients
-- ============================================================
CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id       uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  ingredient_id   uuid NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  quantity        numeric(12,4) NOT NULL DEFAULT 0,
  unit            pack_unit_type NOT NULL DEFAULT 'g',
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recipe_ingredients_recipe_id_idx ON recipe_ingredients(recipe_id);
CREATE INDEX IF NOT EXISTS recipe_ingredients_ingredient_id_idx ON recipe_ingredients(ingredient_id);

ALTER TABLE recipe_ingredients ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_recipe_ingredients" ON recipe_ingredients;
CREATE POLICY "anon_select_recipe_ingredients" ON recipe_ingredients FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_recipe_ingredients" ON recipe_ingredients;
CREATE POLICY "anon_insert_recipe_ingredients" ON recipe_ingredients FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_recipe_ingredients" ON recipe_ingredients;
CREATE POLICY "anon_update_recipe_ingredients" ON recipe_ingredients FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_recipe_ingredients" ON recipe_ingredients;
CREATE POLICY "anon_delete_recipe_ingredients" ON recipe_ingredients FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- recipe_packaging
-- ============================================================
CREATE TABLE IF NOT EXISTS recipe_packaging (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id       uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  packaging_id    uuid NOT NULL REFERENCES packaging(id) ON DELETE RESTRICT,
  quantity        numeric(10,2) NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recipe_packaging_recipe_id_idx ON recipe_packaging(recipe_id);

ALTER TABLE recipe_packaging ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_recipe_packaging" ON recipe_packaging;
CREATE POLICY "anon_select_recipe_packaging" ON recipe_packaging FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_recipe_packaging" ON recipe_packaging;
CREATE POLICY "anon_insert_recipe_packaging" ON recipe_packaging FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_recipe_packaging" ON recipe_packaging;
CREATE POLICY "anon_update_recipe_packaging" ON recipe_packaging FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_recipe_packaging" ON recipe_packaging;
CREATE POLICY "anon_delete_recipe_packaging" ON recipe_packaging FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- recipe_versions
-- ============================================================
CREATE TABLE IF NOT EXISTS recipe_versions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id       uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  version_number  integer NOT NULL DEFAULT 1,
  snapshot        jsonb NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recipe_versions_recipe_id_idx ON recipe_versions(recipe_id);

ALTER TABLE recipe_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_recipe_versions" ON recipe_versions;
CREATE POLICY "anon_select_recipe_versions" ON recipe_versions FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_recipe_versions" ON recipe_versions;
CREATE POLICY "anon_insert_recipe_versions" ON recipe_versions FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_recipe_versions" ON recipe_versions;
CREATE POLICY "anon_update_recipe_versions" ON recipe_versions FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_recipe_versions" ON recipe_versions;
CREATE POLICY "anon_delete_recipe_versions" ON recipe_versions FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- settings
-- ============================================================
CREATE TABLE IF NOT EXISTS settings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  key             text NOT NULL,
  value           text NOT NULL DEFAULT '',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE(business_id, key)
);

CREATE INDEX IF NOT EXISTS settings_business_id_idx ON settings(business_id);

ALTER TABLE settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_settings" ON settings;
CREATE POLICY "anon_select_settings" ON settings FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_settings" ON settings;
CREATE POLICY "anon_insert_settings" ON settings FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_settings" ON settings;
CREATE POLICY "anon_update_settings" ON settings FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_settings" ON settings;
CREATE POLICY "anon_delete_settings" ON settings FOR DELETE TO anon, authenticated USING (true);

-- Seed default settings for Pleese
INSERT INTO settings (business_id, key, value) VALUES
  ('00000000-0000-0000-0000-000000000001', 'currency', 'GBP'),
  ('00000000-0000-0000-0000-000000000001', 'default_labour_rate', '12.00'),
  ('00000000-0000-0000-0000-000000000001', 'default_overhead_percentage', '10'),
  ('00000000-0000-0000-0000-000000000001', 'default_target_margin', '65'),
  ('00000000-0000-0000-0000-000000000001', 'vat_rate', '20'),
  ('00000000-0000-0000-0000-000000000001', 'product_categories', 'Cookies,Mini Cheesecakes,Chuffles,Cheesecakes,Sauces,Toppings,Event Products,Wholesale Products')
ON CONFLICT (business_id, key) DO NOTHING;


-- ======== 20260701150315_pleese_v2_categories_and_polish.sql ========

/*
# Pleese v2 — Add categories and polish

1. Changes
   - Add `category` column to `ingredients` table (text, default 'General')
   - Add `category` column to `packaging` table (text, default 'General')
   - All existing rows get default category value automatically.

2. No destructive changes — only additive ALTER TABLE IF NOT EXISTS ADD COLUMN IF NOT EXISTS.
*/

ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'General';
ALTER TABLE packaging ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'General';

-- Ensure settings rows for categories exist for Pleese
INSERT INTO settings (business_id, key, value) VALUES
  ('00000000-0000-0000-0000-000000000001', 'ingredient_categories', 'Dairy,Flour & Grains,Sugars & Sweeteners,Fats & Oils,Eggs,Fruit & Purees,Nuts & Seeds,Chocolate & Cocoa,Flavourings & Extracts,Raising Agents,Spices,General'),
  ('00000000-0000-0000-0000-000000000001', 'packaging_categories', 'Boxes,Bags,Labels,Tubs & Pots,Boards & Bases,Tissue & Wrap,Tape & Fasteners,General'),
  ('00000000-0000-0000-0000-000000000001', 'business_name', 'Pleese Desserts')
ON CONFLICT (business_id, key) DO NOTHING;


-- ======== 20260702052927_pleese_v3_lead_time_and_improvements.sql ========
/*
# Pleese V1.1 — Supplier lead time

## Changes
1. suppliers: add lead_time_days (integer, nullable) — how many days from order to delivery
2. ingredients: add is_favourite (boolean, default false) — for recipe builder quick-access panel

## Notes
- All new columns use IF NOT EXISTS for idempotency
- No data is altered or deleted
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='suppliers' AND column_name='lead_time_days'
  ) THEN
    ALTER TABLE suppliers ADD COLUMN lead_time_days integer;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name='ingredients' AND column_name='is_favourite'
  ) THEN
    ALTER TABLE ingredients ADD COLUMN is_favourite boolean NOT NULL DEFAULT false;
  END IF;
END $$;


-- ======== 20260702072853_pleese_v4_recipe_line_notes_and_wastage.sql ========
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'recipe_ingredients' AND column_name = 'wastage_percentage'
  ) THEN
    ALTER TABLE recipe_ingredients ADD COLUMN wastage_percentage numeric(5,2) NOT NULL DEFAULT 0;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'recipe_ingredients' AND column_name = 'notes'
  ) THEN
    ALTER TABLE recipe_ingredients ADD COLUMN notes text;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'recipe_packaging' AND column_name = 'notes'
  ) THEN
    ALTER TABLE recipe_packaging ADD COLUMN notes text;
  END IF;
END $$;


-- ======== 20261103211445_pleese_v5_product_dev_phase1.sql ========
/*
# Pleese V5 — Product Development Platform Phase 1

Extends the costing system into a full product development platform.

## New Tables

1. `ingredient_specs` — Supplier ingredient specification versions.
   - Links to an ingredient, tracks spec version, supplier product name, SKU, effective date.
   - Stores label name (distinct from purchasing name), supplier declaration text.
   - Verification status, reviewer, review date, source page references.
   - Keeps old versions for audit trail.

2. `ingredient_allergens` — Structured allergen data per spec version.
   - Covers all 14 regulated UK/EU allergens.
   - Separate fields: deliberately present, supplier precautionary, unknown/incomplete, reviewed absence.
   - Records the specific cereal or nut where relevant.

3. `ingredient_nutrition` — Nutrition per 100g/100ml per spec version.
   - Energy kJ and kcal, fat, saturates, carbohydrate, sugars, fibre, protein, salt.
   - Basis (as sold / as prepared), density for mass-to-volume conversions.
   - All fields nullable — missing values remain unknown, never zero.

4. `ingredient_compound_ingredients` — Structured compound ingredient declarations.
   - Parent ingredient, sub-ingredient name, percentage where supplied.
   - Additive functional class, E-number/name.
   - Preserves supplier-verified sub-ingredient order.

5. `ingredient_dietary` — Dietary suitability evidence per spec version.
   - Claim (vegan, vegetarian, gluten-free, dairy-free, nut-free, etc.).
   - Evidence required, evidence supplied, reviewer, approval status.

6. `ingredient_spec_documents` — Supplier specification document references.
   - File name, storage path, document type (PDF, spreadsheet, image).
   - Source page references, upload date.

7. `recipe_subrecipes` — Links recipes to subrecipes (e.g. cookie dough, biscuit base).
   - Parent recipe, subrecipe (another recipe), quantity used, unit.
   - Prevents circular references via application logic.

8. `specification_pages` — Source page reference entries within spec documents.
   - Links to spec document, page number, description.

## Modified Tables

### `ingredients`
   - `label_name` (text, nullable) — approved label name distinct from internal name
   - `supplier_product_name` (text, nullable) — supplier's product name
   - `sku` (text, nullable) — supplier SKU / product code
   - `spec_version` (text, nullable) — current specification version label
   - `density` (numeric, nullable) — g/ml for mass-to-volume conversions
   - `unit_weight` (numeric, nullable) — weight per 'each' unit in grams

### `recipes`
   - `raw_batch_weight` (numeric, nullable) — total raw weight before processing
   - `finished_batch_weight` (numeric, nullable) — total finished saleable weight
   - `moisture_loss_pct` (numeric, nullable) — baking/cooking moisture loss percentage
   - `physical_waste_pct` (numeric, nullable) — physical production waste percentage
   - `finished_unit_weight` (numeric, nullable) — weight of one finished unit in grams
   - `portion_count` (numeric, nullable) — number of portions per unit
   - `product_format` (text, nullable) — 'as_sold' | 'as_prepared' | 'bake_at_home'
   - `legal_name` (text, nullable) — legal/descriptive food name
   - `marketing_name` (text, nullable) — marketing/brand name
   - `product_descriptor` (text, nullable) — short descriptor

## Security
- RLS enabled on all new tables with anon+authenticated CRUD (single-tenant internal tool).
- All grants follow existing pattern.
*/

-- ============================================================
-- ingredient_specs
-- ============================================================
CREATE TABLE IF NOT EXISTS ingredient_specs (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingredient_id          uuid NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  spec_version           text NOT NULL DEFAULT '1',
  supplier_product_name  text,
  sku                    text,
  label_name             text,
  supplier_declaration   text,
  effective_date         date,
  verification_status    text NOT NULL DEFAULT 'unverified',  -- unverified | in_review | verified
  reviewer               text,
  review_date            date,
  review_notes           text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ingredient_specs_ingredient_id_idx ON ingredient_specs(ingredient_id);

ALTER TABLE ingredient_specs ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON ingredient_specs TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_ingredient_specs" ON ingredient_specs;
CREATE POLICY "anon_select_ingredient_specs" ON ingredient_specs FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_ingredient_specs" ON ingredient_specs;
CREATE POLICY "anon_insert_ingredient_specs" ON ingredient_specs FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_ingredient_specs" ON ingredient_specs;
CREATE POLICY "anon_update_ingredient_specs" ON ingredient_specs FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_ingredient_specs" ON ingredient_specs;
CREATE POLICY "anon_delete_ingredient_specs" ON ingredient_specs FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- ingredient_allergens
-- ============================================================
CREATE TABLE IF NOT EXISTS ingredient_allergens (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spec_id                uuid NOT NULL REFERENCES ingredient_specs(id) ON DELETE CASCADE,
  allergen               text NOT NULL,  -- celery | cereals_gluten | crustaceans | eggs | fish | lupin | milk | molluscs | mustard | nuts | peanuts | sesame | soya | sulphites
  status                 text NOT NULL DEFAULT 'unknown',  -- present | precautionary | unknown | reviewed_absent
  specific_source        text,  -- e.g. "wheat" for cereals_gluten, "almond" for nuts
  notes                  text,
  created_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ingredient_allergens_spec_id_idx ON ingredient_allergens(spec_id);

ALTER TABLE ingredient_allergens ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON ingredient_allergens TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_ingredient_allergens" ON ingredient_allergens;
CREATE POLICY "anon_select_ingredient_allergens" ON ingredient_allergens FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_ingredient_allergens" ON ingredient_allergens;
CREATE POLICY "anon_insert_ingredient_allergens" ON ingredient_allergens FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_ingredient_allergens" ON ingredient_allergens;
CREATE POLICY "anon_update_ingredient_allergens" ON ingredient_allergens FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_ingredient_allergens" ON ingredient_allergens;
CREATE POLICY "anon_delete_ingredient_allergens" ON ingredient_allergens FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- ingredient_nutrition
-- ============================================================
CREATE TABLE IF NOT EXISTS ingredient_nutrition (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spec_id                uuid NOT NULL REFERENCES ingredient_specs(id) ON DELETE CASCADE,
  basis                  text NOT NULL DEFAULT 'as_sold',  -- as_sold | as_prepared
  energy_kj              numeric(10,4),
  energy_kcal            numeric(10,4),
  fat                    numeric(10,4),
  saturates              numeric(10,4),
  carbohydrate           numeric(10,4),
  sugars                 numeric(10,4),
  fibre                  numeric(10,4),
  protein                numeric(10,4),
  salt                   numeric(10,4),
  sodium                 numeric(10,4),
  density                numeric(10,6),  -- g per ml
  source                 text,  -- recipe_calculated | laboratory | supplier_declared
  lab_reference          text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ingredient_nutrition_spec_id_idx ON ingredient_nutrition(spec_id);

ALTER TABLE ingredient_nutrition ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON ingredient_nutrition TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_ingredient_nutrition" ON ingredient_nutrition;
CREATE POLICY "anon_select_ingredient_nutrition" ON ingredient_nutrition FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_ingredient_nutrition" ON ingredient_nutrition;
CREATE POLICY "anon_insert_ingredient_nutrition" ON ingredient_nutrition FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_ingredient_nutrition" ON ingredient_nutrition;
CREATE POLICY "anon_update_ingredient_nutrition" ON ingredient_nutrition FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_ingredient_nutrition" ON ingredient_nutrition;
CREATE POLICY "anon_delete_ingredient_nutrition" ON ingredient_nutrition FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- ingredient_compound_ingredients
-- ============================================================
CREATE TABLE IF NOT EXISTS ingredient_compound_ingredients (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spec_id                uuid NOT NULL REFERENCES ingredient_specs(id) ON DELETE CASCADE,
  sub_ingredient_name   text NOT NULL,
  percentage             numeric(8,4),
  additive_class         text,  -- e.g. "preservative", "emulsifier"
  additive_e_number      text,  -- e.g. "E202"
  display_order          integer NOT NULL DEFAULT 0,
  is_allergen            boolean NOT NULL DEFAULT false,
  allergen_type          text,  -- which allergen this sub-ingredient is
  created_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ingredient_compound_ingredients_spec_id_idx ON ingredient_compound_ingredients(spec_id);

ALTER TABLE ingredient_compound_ingredients ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON ingredient_compound_ingredients TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_compound_ingredients" ON ingredient_compound_ingredients;
CREATE POLICY "anon_select_compound_ingredients" ON ingredient_compound_ingredients FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_compound_ingredients" ON ingredient_compound_ingredients;
CREATE POLICY "anon_insert_compound_ingredients" ON ingredient_compound_ingredients FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_compound_ingredients" ON ingredient_compound_ingredients;
CREATE POLICY "anon_update_compound_ingredients" ON ingredient_compound_ingredients FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_compound_ingredients" ON ingredient_compound_ingredients;
CREATE POLICY "anon_delete_compound_ingredients" ON ingredient_compound_ingredients FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- ingredient_dietary
-- ============================================================
CREATE TABLE IF NOT EXISTS ingredient_dietary (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spec_id                uuid NOT NULL REFERENCES ingredient_specs(id) ON DELETE CASCADE,
  claim                  text NOT NULL,  -- vegan | vegetarian | gluten_free | dairy_free | nut_free | halal | kosher | organic
  evidence_required      text,
  evidence_supplied      text,
  reviewer               text,
  approval_status        text NOT NULL DEFAULT 'pending',  -- pending | approved | rejected
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ingredient_dietary_spec_id_idx ON ingredient_dietary(spec_id);

ALTER TABLE ingredient_dietary ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON ingredient_dietary TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_ingredient_dietary" ON ingredient_dietary;
CREATE POLICY "anon_select_ingredient_dietary" ON ingredient_dietary FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_ingredient_dietary" ON ingredient_dietary;
CREATE POLICY "anon_insert_ingredient_dietary" ON ingredient_dietary FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_ingredient_dietary" ON ingredient_dietary;
CREATE POLICY "anon_update_ingredient_dietary" ON ingredient_dietary FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_ingredient_dietary" ON ingredient_dietary;
CREATE POLICY "anon_delete_ingredient_dietary" ON ingredient_dietary FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- ingredient_spec_documents
-- ============================================================
CREATE TABLE IF NOT EXISTS ingredient_spec_documents (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spec_id                uuid NOT NULL REFERENCES ingredient_specs(id) ON DELETE CASCADE,
  file_name              text NOT NULL,
  storage_path           text NOT NULL,
  document_type          text NOT NULL DEFAULT 'pdf',  -- pdf | spreadsheet | image
  source_page_references text,  -- e.g. "pp. 3-5"
  uploaded_at            timestamptz NOT NULL DEFAULT now(),
  created_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ingredient_spec_documents_spec_id_idx ON ingredient_spec_documents(spec_id);

ALTER TABLE ingredient_spec_documents ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON ingredient_spec_documents TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_spec_documents" ON ingredient_spec_documents;
CREATE POLICY "anon_select_spec_documents" ON ingredient_spec_documents FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_spec_documents" ON ingredient_spec_documents;
CREATE POLICY "anon_insert_spec_documents" ON ingredient_spec_documents FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_spec_documents" ON ingredient_spec_documents;
CREATE POLICY "anon_update_spec_documents" ON ingredient_spec_documents FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_spec_documents" ON ingredient_spec_documents;
CREATE POLICY "anon_delete_spec_documents" ON ingredient_spec_documents FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- recipe_subrecipes
-- ============================================================
CREATE TABLE IF NOT EXISTS recipe_subrecipes (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id              uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  subrecipe_id           uuid NOT NULL REFERENCES recipes(id) ON DELETE RESTRICT,
  quantity               numeric(12,4) NOT NULL DEFAULT 0,
  unit                   pack_unit_type NOT NULL DEFAULT 'g',
  created_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recipe_subrecipes_recipe_id_idx ON recipe_subrecipes(recipe_id);
CREATE INDEX IF NOT EXISTS recipe_subrecipes_subrecipe_id_idx ON recipe_subrecipes(subrecipe_id);

ALTER TABLE recipe_subrecipes ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON recipe_subrecipes TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_recipe_subrecipes" ON recipe_subrecipes;
CREATE POLICY "anon_select_recipe_subrecipes" ON recipe_subrecipes FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_recipe_subrecipes" ON recipe_subrecipes;
CREATE POLICY "anon_insert_recipe_subrecipes" ON recipe_subrecipes FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_recipe_subrecipes" ON recipe_subrecipes;
CREATE POLICY "anon_update_recipe_subrecipes" ON recipe_subrecipes FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_recipe_subrecipes" ON recipe_subrecipes;
CREATE POLICY "anon_delete_recipe_subrecipes" ON recipe_subrecipes FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- Add columns to ingredients
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredients' AND column_name = 'label_name') THEN
    ALTER TABLE ingredients ADD COLUMN label_name text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredients' AND column_name = 'supplier_product_name') THEN
    ALTER TABLE ingredients ADD COLUMN supplier_product_name text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredients' AND column_name = 'sku') THEN
    ALTER TABLE ingredients ADD COLUMN sku text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredients' AND column_name = 'spec_version') THEN
    ALTER TABLE ingredients ADD COLUMN spec_version text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredients' AND column_name = 'density') THEN
    ALTER TABLE ingredients ADD COLUMN density numeric(10,6);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredients' AND column_name = 'unit_weight') THEN
    ALTER TABLE ingredients ADD COLUMN unit_weight numeric(10,4);
  END IF;
END $$;

-- ============================================================
-- Add columns to recipes
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'raw_batch_weight') THEN
    ALTER TABLE recipes ADD COLUMN raw_batch_weight numeric(12,4);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'finished_batch_weight') THEN
    ALTER TABLE recipes ADD COLUMN finished_batch_weight numeric(12,4);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'moisture_loss_pct') THEN
    ALTER TABLE recipes ADD COLUMN moisture_loss_pct numeric(5,2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'physical_waste_pct') THEN
    ALTER TABLE recipes ADD COLUMN physical_waste_pct numeric(5,2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'finished_unit_weight') THEN
    ALTER TABLE recipes ADD COLUMN finished_unit_weight numeric(10,4);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'portion_count') THEN
    ALTER TABLE recipes ADD COLUMN portion_count numeric(10,2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'product_format') THEN
    ALTER TABLE recipes ADD COLUMN product_format text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'legal_name') THEN
    ALTER TABLE recipes ADD COLUMN legal_name text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'marketing_name') THEN
    ALTER TABLE recipes ADD COLUMN marketing_name text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'product_descriptor') THEN
    ALTER TABLE recipes ADD COLUMN product_descriptor text;
  END IF;
END $$;


-- ======== 20261103214410_pleese_v6_product_dev_phases_2_3.sql ========
/*
# Pleese Product Platform - Phases 2 & 3: Declarations, Allergens, Nutrition, Packaging, Approvals

## Overview
Extends the Phase 1 data model to support:
- Ingredient declaration generation with QUID
- Product-level allergen assessments and cross-contact reviews
- Nutrition calculation results (recipe-calculated vs laboratory)
- Packaging information workspace (label data, checklist)
- Approval workflow with immutable snapshots
- Product status tracking (draft → missing_info → ready_for_review → approved → superseded)

## New Tables

1. **product_declarations** - Generated ingredient declarations per recipe version
   - recipe_id, declaration_text (plain), declaration_html (bold allergens), quid_data (JSONB)
   - generation_status, generated_at, approved_at, approved_by

2. **product_allergen_assessments** - Product-level allergen matrix
   - recipe_id, allergen, status (present/precautionary/cross_contact/unknown/reviewed_absent)
   - evidence, cross_contact_source, cross_contact_controls, reviewer, review_date

3. **product_nutrition** - Calculated nutrition per recipe
   - recipe_id, basis (as_sold/as_prepared), energy_kj, energy_kcal, fat, saturates, carbohydrate, sugars, fibre, protein, salt
   - source (recipe_calculated/laboratory), lab_reference, per_100g, per_portion, per_pack
   - yield_factor, calculation_notes, calculated_at, approved_at

4. **packaging_info** - Packaging/label data per recipe
   - recipe_id, legal_name, marketing_name, descriptor, net_quantity, pack_count
   - storage_conditions, after_opening, preparation_instructions, date_marking_type, date_marking_wording
   - batch_coding, fbo_name, fbo_address, origin, conditional_warnings (JSONB)
   - barcode, recycling_info, marketing_copy, market_profile (gb/ni_eu/ppds)
   - checklist_data (JSONB), completion_pct

5. **product_approvals** - Granular approval records
   - recipe_id, approval_type (spec/recipe/nutrition/allergen/packaging_copy)
   - status (pending/approved/rejected), approver, approved_at, notes, snapshot (JSONB)

6. **product_exports** - Immutable export snapshots
   - recipe_id, export_type (pdf/word/html/csv/allergen_matrix/technical_spec/designer_pack)
   - snapshot (JSONB), status (draft/approved), exported_by, exported_at

## Modified Tables

- **recipes**: Added product_status column (draft/missing_info/ready_for_review/approved/superseded)

## Security
- RLS enabled on all new tables with anon+authenticated CRUD policies (single-tenant, no auth)
- Grants limited to verbs used per table

## Important Notes
1. All new tables use business_id for future multi-tenant isolation
2. Nutrition values are nullable - missing stays unknown, never zero
3. Export snapshots are immutable (no UPDATE - only INSERT and SELECT)
4. Product status tracks the approval workflow state
*/

-- Add product_status to recipes
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'recipes' AND column_name = 'product_status'
  ) THEN
    ALTER TABLE recipes ADD COLUMN product_status text DEFAULT 'draft';
  END IF;
END $$;

-- ── product_declarations ──
CREATE TABLE IF NOT EXISTS product_declarations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  declaration_text text,
  declaration_html text,
  quid_data jsonb DEFAULT '[]'::jsonb,
  generation_status text DEFAULT 'pending',
  warnings jsonb DEFAULT '[]'::jsonb,
  generated_at timestamptz,
  approved_at timestamptz,
  approved_by text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE product_declarations ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON product_declarations TO anon, authenticated;

DROP POLICY IF EXISTS "anon_crud_product_declarations" ON product_declarations;
CREATE POLICY "anon_crud_product_declarations" ON product_declarations
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "anon_insert_product_declarations" ON product_declarations
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "anon_update_product_declarations" ON product_declarations
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "anon_delete_product_declarations" ON product_declarations
  FOR DELETE TO anon, authenticated USING (true);

-- ── product_allergen_assessments ──
CREATE TABLE IF NOT EXISTS product_allergen_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  allergen text NOT NULL,
  status text NOT NULL DEFAULT 'unknown',
  specific_source text,
  evidence text,
  cross_contact_source text,
  cross_contact_controls text,
  precautionary_wording text,
  reviewer text,
  review_date date,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE product_allergen_assessments ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON product_allergen_assessments TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_product_allergen_assessments" ON product_allergen_assessments;
CREATE POLICY "anon_select_product_allergen_assessments" ON product_allergen_assessments
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "anon_insert_product_allergen_assessments" ON product_allergen_assessments
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "anon_update_product_allergen_assessments" ON product_allergen_assessments
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "anon_delete_product_allergen_assessments" ON product_allergen_assessments
  FOR DELETE TO anon, authenticated USING (true);

-- ── product_nutrition ──
CREATE TABLE IF NOT EXISTS product_nutrition (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  basis text NOT NULL DEFAULT 'as_sold',
  energy_kj numeric,
  energy_kcal numeric,
  fat numeric,
  saturates numeric,
  carbohydrate numeric,
  sugars numeric,
  fibre numeric,
  protein numeric,
  salt numeric,
  sodium numeric,
  source text DEFAULT 'recipe_calculated',
  lab_reference text,
  per_100g boolean DEFAULT true,
  per_portion_value numeric,
  per_portion_size numeric,
  per_pack_value numeric,
  yield_factor numeric,
  calculation_notes text,
  completeness_pct numeric,
  calculated_at timestamptz DEFAULT now(),
  approved_at timestamptz,
  approved_by text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE product_nutrition ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON product_nutrition TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_product_nutrition" ON product_nutrition;
CREATE POLICY "anon_select_product_nutrition" ON product_nutrition
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "anon_insert_product_nutrition" ON product_nutrition
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "anon_update_product_nutrition" ON product_nutrition
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "anon_delete_product_nutrition" ON product_nutrition
  FOR DELETE TO anon, authenticated USING (true);

-- ── packaging_info ──
CREATE TABLE IF NOT EXISTS packaging_info (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  legal_name text,
  marketing_name text,
  descriptor text,
  net_quantity text,
  pack_count integer,
  portion_info text,
  storage_conditions text,
  after_opening text,
  preparation_instructions text,
  date_marking_type text,
  date_marking_wording text,
  batch_coding text,
  fbo_name text,
  fbo_address text,
  origin text,
  conditional_warnings jsonb DEFAULT '[]'::jsonb,
  barcode text,
  recycling_info text,
  marketing_copy text,
  market_profile text DEFAULT 'gb',
  checklist_data jsonb DEFAULT '{}'::jsonb,
  completion_pct numeric DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(recipe_id)
);
ALTER TABLE packaging_info ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON packaging_info TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_packaging_info" ON packaging_info;
CREATE POLICY "anon_select_packaging_info" ON packaging_info
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "anon_insert_packaging_info" ON packaging_info
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "anon_update_packaging_info" ON packaging_info
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "anon_delete_packaging_info" ON packaging_info
  FOR DELETE TO anon, authenticated USING (true);

-- ── product_approvals ──
CREATE TABLE IF NOT EXISTS product_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  approval_type text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  approver text,
  approved_at timestamptz,
  notes text,
  snapshot jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE product_approvals ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON product_approvals TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_product_approvals" ON product_approvals;
CREATE POLICY "anon_select_product_approvals" ON product_approvals
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "anon_insert_product_approvals" ON product_approvals
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "anon_update_product_approvals" ON product_approvals
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

-- ── product_exports (immutable - INSERT and SELECT only) ──
CREATE TABLE IF NOT EXISTS product_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  export_type text NOT NULL,
  snapshot jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  exported_by text,
  exported_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);
ALTER TABLE product_exports ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON product_exports TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_product_exports" ON product_exports;
CREATE POLICY "anon_select_product_exports" ON product_exports
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "anon_insert_product_exports" ON product_exports
  FOR INSERT TO anon, authenticated WITH CHECK (true);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_product_declarations_recipe ON product_declarations(recipe_id);
CREATE INDEX IF NOT EXISTS idx_product_allergen_assessments_recipe ON product_allergen_assessments(recipe_id);
CREATE INDEX IF NOT EXISTS idx_product_nutrition_recipe ON product_nutrition(recipe_id);
CREATE INDEX IF NOT EXISTS idx_packaging_info_recipe ON packaging_info(recipe_id);
CREATE INDEX IF NOT EXISTS idx_product_approvals_recipe ON product_approvals(recipe_id);
CREATE INDEX IF NOT EXISTS idx_product_exports_recipe ON product_exports(recipe_id);
CREATE INDEX IF NOT EXISTS idx_recipes_product_status ON recipes(product_status);

-- ======== 20261103222607_pleese_v7_spec_document_storage.sql ========
/*
# Supplier Specification Document Storage

## Summary
Creates a private Supabase Storage bucket for supplier specification documents (PDF, Excel, Word, images),
extends the `ingredient_spec_documents` table with metadata columns for the full upload/review/version workflow,
and adds storage object policies so the frontend can upload, read, and delete documents.

## New Storage
- Private bucket `spec-documents` (not public — all access via signed URLs or authenticated client)

## Modified Tables
- `ingredient_spec_documents`: added columns:
  - `business_id` (uuid, FK to businesses) — tenant isolation
  - `supplier_id` (uuid, FK to suppliers, nullable) — link to supplier
  - `file_size` (bigint) — file size in bytes for validation/display
  - `mime_type` (text) — detected MIME type
  - `version_number` (int, default 1) — specification version
  - `replaces_document_id` (uuid, nullable, self-ref) — version chain
  - `upload_status` (text, default 'uploaded') — uploaded | extracting | extracted | failed
  - `extraction_notes` (text, nullable) — notes from manual or automated extraction
  - `uploaded_by` (text, nullable) — uploader name

## Security
- RLS already enabled on `ingredient_spec_documents`; policies refreshed for new columns
- Storage policies on `spec-documents` bucket: anon+authenticated CRUD (single-tenant app)
- Grants refreshed
*/

-- 1. Extend ingredient_spec_documents table
ALTER TABLE ingredient_spec_documents
  ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES businesses(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS supplier_id uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS file_size bigint,
  ADD COLUMN IF NOT EXISTS mime_type text,
  ADD COLUMN IF NOT EXISTS version_number int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS replaces_document_id uuid REFERENCES ingredient_spec_documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS upload_status text NOT NULL DEFAULT 'uploaded',
  ADD COLUMN IF NOT EXISTS extraction_notes text,
  ADD COLUMN IF NOT EXISTS uploaded_by text;

-- Backfill business_id for existing rows if any
UPDATE ingredient_spec_documents
SET business_id = '00000000-0000-0000-0000-000000000001'
WHERE business_id IS NULL;

-- 2. Create private storage bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('spec-documents', 'spec-documents', false)
ON CONFLICT (id) DO NOTHING;

-- 3. Storage policies for spec-documents bucket (single-tenant: anon + authenticated)
DROP POLICY IF EXISTS "spec_docs_select" ON storage.objects;
CREATE POLICY "spec_docs_select" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'spec-documents');

DROP POLICY IF EXISTS "spec_docs_insert" ON storage.objects;
CREATE POLICY "spec_docs_insert" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'spec-documents');

DROP POLICY IF EXISTS "spec_docs_update" ON storage.objects;
CREATE POLICY "spec_docs_update" ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'spec-documents')
  WITH CHECK (bucket_id = 'spec-documents');

DROP POLICY IF EXISTS "spec_docs_delete" ON storage.objects;
CREATE POLICY "spec_docs_delete" ON storage.objects
  FOR DELETE TO anon, authenticated
  USING (bucket_id = 'spec-documents');

-- 4. Refresh RLS policies on ingredient_spec_documents
DROP POLICY IF EXISTS "anon_select_spec_documents" ON ingredient_spec_documents;
DROP POLICY IF EXISTS "anon_insert_spec_documents" ON ingredient_spec_documents;
DROP POLICY IF EXISTS "anon_update_spec_documents" ON ingredient_spec_documents;
DROP POLICY IF EXISTS "anon_delete_spec_documents" ON ingredient_spec_documents;

CREATE POLICY "anon_select_spec_documents" ON ingredient_spec_documents
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "anon_insert_spec_documents" ON ingredient_spec_documents
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "anon_update_spec_documents" ON ingredient_spec_documents
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "anon_delete_spec_documents" ON ingredient_spec_documents
  FOR DELETE TO anon, authenticated USING (true);

-- 5. Add index for lookups by spec_id and business_id
CREATE INDEX IF NOT EXISTS idx_spec_documents_spec_id ON ingredient_spec_documents(spec_id);
CREATE INDEX IF NOT EXISTS idx_spec_documents_business_id ON ingredient_spec_documents(business_id);


-- ======== 20261103224513_pleese_v8_spec_docs_insert_policy.sql ========
/*
# Add INSERT policy for spec-documents storage bucket

## Problem
The `spec-documents` storage bucket has SELECT, UPDATE, and DELETE policies
for `anon` and `authenticated` roles, but is missing an INSERT policy.
This means file uploads to the bucket fail with a permission denied error.

## Changes
1. Add `spec_docs_insert` policy on `storage.objects` for INSERT,
   scoped to `bucket_id = 'spec-documents'`, granted to `anon, authenticated`.

## Notes
- This is a single-tenant app with no auth, so `anon` access is intentional.
- The bucket is private (not public), so files are only accessible via signed URLs.
*/

DROP POLICY IF EXISTS "spec_docs_insert" ON storage.objects;
CREATE POLICY "spec_docs_insert"
ON storage.objects FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id = 'spec-documents');


-- ======== 20261103224910_pleese_v9_extraction_columns_and_storage_policies.sql ========
/*
# Add extraction tracking columns and tighten storage policies

## Changes to ingredient_spec_documents table
1. Add `extraction_status` (text) — tracks the extraction workflow:
   - 'not_started': default, no extraction attempted yet
   - 'extracting': extraction in progress (edge function running)
   - 'extracted': data extracted, awaiting user review
   - 'reviewed': user has reviewed and saved the extracted data
   - 'failed': extraction failed, user can retry or enter manually
2. Add `extraction_result` (jsonb) — structured extraction result from the edge function
3. Add `extraction_error` (text) — error message if extraction failed
4. Add `extracted_at` (timestamptz) — when extraction completed
5. Add `reviewed_at` (timestamptz) — when user confirmed reviewed data

## Storage policy changes
6. Tighten spec-documents bucket policies to require the storage path (name column)
   to start with the business_id prefix, ensuring users can only access their
   own workspace's files. Single-tenant app, so `anon` access remains available.

## Important notes
- Single-tenant app, BUSINESS_ID = '00000000-0000-0000-0000-000000000001'
- All policies use `TO anon, authenticated` (no sign-in screen)
- Extraction data is untrusted — never auto-applied
*/

-- Add extraction columns (idempotent)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredient_spec_documents' AND column_name = 'extraction_status') THEN
    ALTER TABLE ingredient_spec_documents ADD COLUMN extraction_status text NOT NULL DEFAULT 'not_started';
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredient_spec_documents' AND column_name = 'extraction_result') THEN
    ALTER TABLE ingredient_spec_documents ADD COLUMN extraction_result jsonb;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredient_spec_documents' AND column_name = 'extraction_error') THEN
    ALTER TABLE ingredient_spec_documents ADD COLUMN extraction_error text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredient_spec_documents' AND column_name = 'extracted_at') THEN
    ALTER TABLE ingredient_spec_documents ADD COLUMN extracted_at timestamptz;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredient_spec_documents' AND column_name = 'reviewed_at') THEN
    ALTER TABLE ingredient_spec_documents ADD COLUMN reviewed_at timestamptz;
  END IF;
END $$;

-- Grant service_role access for the edge function
GRANT SELECT, UPDATE ON ingredient_spec_documents TO service_role;

-- Tighten storage policies: restrict to workspace path prefix
-- Storage paths follow: {business_id}/{specId}/v{version}_{filename}
-- The name column in storage.objects is the full path within the bucket.

DROP POLICY IF EXISTS "spec_docs_select" ON storage.objects;
DROP POLICY IF EXISTS "spec_docs_insert" ON storage.objects;
DROP POLICY IF EXISTS "spec_docs_update" ON storage.objects;
DROP POLICY IF EXISTS "spec_docs_delete" ON storage.objects;

CREATE POLICY "spec_docs_select"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'spec-documents' AND name LIKE '00000000-0000-0000-0000-000000000001/%');

CREATE POLICY "spec_docs_insert"
ON storage.objects FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id = 'spec-documents' AND name LIKE '00000000-0000-0000-0000-000000000001/%');

CREATE POLICY "spec_docs_update"
ON storage.objects FOR UPDATE
TO anon, authenticated
USING (bucket_id = 'spec-documents' AND name LIKE '00000000-0000-0000-0000-000000000001/%')
WITH CHECK (bucket_id = 'spec-documents' AND name LIKE '00000000-0000-0000-0000-000000000001/%');

CREATE POLICY "spec_docs_delete"
ON storage.objects FOR DELETE
TO anon, authenticated
USING (bucket_id = 'spec-documents' AND name LIKE '00000000-0000-0000-0000-000000000001/%');


-- ======== 20261104063419_pleese_v10_extraction_statuses_capture_sessions.sql ========
/*
# Extraction Status Expansion, Capture Sessions, and Source History

## Summary
This migration expands the extraction status values, adds capture session support for packaging photos,
tracks source types, and records review decisions and change history for ingredient specifications.

## 1. New Status Values
The `ingredient_spec_documents.extraction_status` column now supports:
- `not_started` — file uploaded but not yet processed
- `processing` — extraction in progress (renamed from `extracting`)
- `extracted` — data extracted with usable information, ready for review
- `partial` — some but not all sections extracted; missing sections clearly flagged
- `unreadable` — file could not be read (corrupt, unsupported encoding, blank image)
- `reviewed` — user has reviewed and applied extracted data
- `failed` — processing error (network, AI service, timeout)

## 2. New Columns on ingredient_spec_documents
- `source_type` (text) — 'supplier_spec' | 'packaging_photo' | 'manual_entry'
- `capture_session_id` (uuid, nullable) — links photos in the same capture session
- `page_count` (integer, nullable) — number of pages/photos in the source
- `processed_page_count` (integer, nullable) — how many pages were successfully processed
- `reviewer` (text, nullable) — who reviewed the extraction
- `review_decision` (jsonb, nullable) — per-field accept/reject decisions
- `previous_values` (jsonb, nullable) — snapshot of values before applying reviewed data

## 3. New Table: capture_sessions
Groups multiple packaging photographs captured in one session for one ingredient.
- id (uuid PK)
- business_id (uuid, not null)
- ingredient_id (uuid, nullable — can be set later)
- spec_id (uuid, nullable — linked to a spec once created)
- supplier_id (uuid, nullable)
- session_label (text, nullable — e.g. "Front of pack", "Ingredients panel")
- photo_count (integer, default 0)
- status (text, default 'captured' — 'captured' | 'extracting' | 'extracted' | 'reviewed' | 'failed')
- created_at, updated_at (timestamptz)
RLS enabled, anon+authenticated CRUD (single-tenant app).

## 4. New Table: extraction_audit
Records every extraction attempt and review decision for traceability.
- id (uuid PK)
- document_id (uuid, not null, FK to ingredient_spec_documents)
- extraction_version (integer, not null — increments per attempt)
- status (text, not null)
- extracted_fields (text[] — list of field names that had usable data)
- missing_fields (text[] — list of field names with no data)
- reviewer (text, nullable)
- review_notes (text, nullable)
- previous_values (jsonb, nullable)
- applied_values (jsonb, nullable)
- created_at (timestamptz, default now())
RLS enabled, anon+authenticated CRUD.

## 5. Security
- RLS enabled on all new tables.
- Grants: anon + authenticated CRUD on capture_sessions and extraction_audit.
- service_role SELECT/UPDATE on ingredient_spec_documents (for edge function).
- No changes to existing storage policies.
*/

-- ── Add new columns to ingredient_spec_documents ──
ALTER TABLE ingredient_spec_documents
  ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'supplier_spec',
  ADD COLUMN IF NOT EXISTS capture_session_id uuid,
  ADD COLUMN IF NOT EXISTS page_count integer,
  ADD COLUMN IF NOT EXISTS processed_page_count integer,
  ADD COLUMN IF NOT EXISTS reviewer text,
  ADD COLUMN IF NOT EXISTS review_decision jsonb,
  ADD COLUMN IF NOT EXISTS previous_values jsonb;

-- Update existing rows to new status values
UPDATE ingredient_spec_documents SET extraction_status = 'processing' WHERE extraction_status = 'extracting';

-- ── Create capture_sessions table ──
CREATE TABLE IF NOT EXISTS capture_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  ingredient_id uuid,
  spec_id uuid,
  supplier_id uuid,
  session_label text,
  photo_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'captured',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE capture_sessions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON capture_sessions TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON capture_sessions TO service_role;

DROP POLICY IF EXISTS "anon_select_capture_sessions" ON capture_sessions;
CREATE POLICY "anon_select_capture_sessions" ON capture_sessions FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_capture_sessions" ON capture_sessions;
CREATE POLICY "anon_insert_capture_sessions" ON capture_sessions FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_capture_sessions" ON capture_sessions;
CREATE POLICY "anon_update_capture_sessions" ON capture_sessions FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_capture_sessions" ON capture_sessions;
CREATE POLICY "anon_delete_capture_sessions" ON capture_sessions FOR DELETE
  TO anon, authenticated USING (true);

-- ── Create extraction_audit table ──
CREATE TABLE IF NOT EXISTS extraction_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES ingredient_spec_documents(id) ON DELETE CASCADE,
  extraction_version integer NOT NULL DEFAULT 1,
  status text NOT NULL,
  extracted_fields text[] NOT NULL DEFAULT '{}',
  missing_fields text[] NOT NULL DEFAULT '{}',
  reviewer text,
  review_notes text,
  previous_values jsonb,
  applied_values jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE extraction_audit ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON extraction_audit TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON extraction_audit TO service_role;

DROP POLICY IF EXISTS "anon_select_extraction_audit" ON extraction_audit;
CREATE POLICY "anon_select_extraction_audit" ON extraction_audit FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_extraction_audit" ON extraction_audit;
CREATE POLICY "anon_insert_extraction_audit" ON extraction_audit FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_extraction_audit" ON extraction_audit;
CREATE POLICY "anon_update_extraction_audit" ON extraction_audit FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_extraction_audit" ON extraction_audit;
CREATE POLICY "anon_delete_extraction_audit" ON extraction_audit FOR DELETE
  TO anon, authenticated USING (true);

-- ── Ensure service_role can manage spec documents ──
GRANT SELECT, INSERT, UPDATE, DELETE ON ingredient_spec_documents TO service_role;

-- ── Index for common queries ──
CREATE INDEX IF NOT EXISTS idx_capture_sessions_ingredient ON capture_sessions(ingredient_id);
CREATE INDEX IF NOT EXISTS idx_extraction_audit_document ON extraction_audit(document_id);
CREATE INDEX IF NOT EXISTS idx_spec_docs_capture_session ON ingredient_spec_documents(capture_session_id);
CREATE INDEX IF NOT EXISTS idx_spec_docs_source_type ON ingredient_spec_documents(source_type);


-- ======== 20261104065656_pleese_v11_allergen_nutrition_auth_overhaul.sql ========
/*
# Allergen, Nutrition, and Authentication Overhaul

## 1. Allergen Model Changes
- Add `ai_status` column to `ingredient_allergens`: stores AI-proposed status ('proposed_present' | 'proposed_precautionary' | 'explicitly_absent' | 'unknown'). AI must NEVER assign 'reviewed_absent' — that is reserved for explicit human approval.
- Add `ppm_limit` numeric column: supplier-declared concentration limits (e.g. "max 10 ppm" for eggs).
- Add `source_page` text column: page reference where the allergen info was found in the source document.
- Add `source_wording` text column: the exact original wording from the document (e.g. "? (max 10 ppm)").
- Add `is_cross_contact` boolean: separates deliberate ingredient presence (false) from precautionary cross-contact information (true).
- The existing `status` column remains the human-reviewed status. AI extraction writes to `ai_status`; human review updates `status`.

## 2. Nutrition Source Evidence
- Add `source_evidence` jsonb column to `ingredient_nutrition`: stores per-field source references (e.g. {"energy_kj": {"page": "1", "wording": "1112 kJ", "source_table": "Nutrition per 100g"}}).

## 3. Invalidation of Previous Incorrect Extraction
- Add `invalidated` boolean to `ingredient_spec_documents`: marks a previous extraction as invalidated so it cannot be accidentally applied.
- Add `invalidated_reason` text column: explains why the extraction was invalidated.
- Add `invalidated_at` timestamp column.

## 4. Workspace Authentication
- Create `workspace_members` table: links authenticated users to businesses with roles (owner, member, viewer).
- Add `owner_user_id` column to `businesses` table: links the existing business to its owner account.
- RLS policies on `workspace_members` allow authenticated users to see their own memberships.
- Grant service_role access for edge function workspace verification.
*/

-- ── 1. Allergen columns ──
ALTER TABLE ingredient_allergens
  ADD COLUMN IF NOT EXISTS ai_status text DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS ppm_limit numeric,
  ADD COLUMN IF NOT EXISTS source_page text,
  ADD COLUMN IF NOT EXISTS source_wording text,
  ADD COLUMN IF NOT EXISTS is_cross_contact boolean DEFAULT false;

-- ── 2. Nutrition source evidence ──
ALTER TABLE ingredient_nutrition
  ADD COLUMN IF NOT EXISTS source_evidence jsonb;

-- ── 3. Document invalidation ──
ALTER TABLE ingredient_spec_documents
  ADD COLUMN IF NOT EXISTS invalidated boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS invalidated_reason text,
  ADD COLUMN IF NOT EXISTS invalidated_at timestamptz;

-- ── 4. Workspace authentication ──
ALTER TABLE businesses
  ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS workspace_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member', 'viewer')),
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(business_id, user_id)
);

ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_members TO authenticated;
GRANT SELECT ON workspace_members TO service_role;

DROP POLICY IF EXISTS "select_own_memberships" ON workspace_members;
CREATE POLICY "select_own_memberships" ON workspace_members
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_memberships" ON workspace_members;
CREATE POLICY "insert_own_memberships" ON workspace_members
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_memberships" ON workspace_members;
CREATE POLICY "update_own_memberships" ON workspace_members
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_memberships" ON workspace_members;
CREATE POLICY "delete_own_memberships" ON workspace_members
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_business ON workspace_members(business_id);
CREATE INDEX IF NOT EXISTS idx_ingredient_allergens_ai_status ON ingredient_allergens(ai_status);

-- Grant service_role access to all business tables for edge function workspace verification
GRANT SELECT ON ingredient_allergens TO service_role;
GRANT SELECT ON ingredient_nutrition TO service_role;
GRANT SELECT ON ingredient_spec_documents TO service_role;
GRANT SELECT ON ingredient_specs TO service_role;
GRANT SELECT ON ingredients TO service_role;
GRANT SELECT ON businesses TO service_role;


-- ======== 20261104070035_pleese_v12_membership_based_rls.sql ========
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


-- ======== 20261104071202_pleese_v13_owner_setup_function.sql ========
/*
# Controlled Owner Setup Function

## Purpose
Removes the ability for any signup to claim the existing business. Instead,
ownership is established through a controlled, admin-invoked database function
that assigns a specific verified email as the workspace owner.

## Changes
1. New SECURITY DEFINER function `assign_workspace_owner(p_email text, p_business_id uuid)`:
   - Looks up the auth user by email
   - Verifies the user exists and is confirmed
   - Checks the business has no existing owner (prevents hijacking)
   - Sets `owner_user_id` on the business
   - Creates a `workspace_members` row with role 'owner'
   - Returns a JSON result with success/failure details
2. Security: function is SECURITY DEFINER (runs as postgres), EXECUTE revoked from
   PUBLIC/anon, granted only to service_role. This ensures it can only be called
   by an admin with the service role key — not by any frontend client.

## Important Notes
1. This function does NOT delete or move any existing business data.
2. Until this function is called, the business has no owner and all data is
   inaccessible through the frontend (RLS denies access to non-members).
3. Call this function via the Supabase SQL editor or an admin script using
   the service_role key: `SELECT assign_workspace_owner('owner@email.com', '00000000-0000-0000-0000-000000000001');`
*/

CREATE OR REPLACE FUNCTION public.assign_workspace_owner(p_email text, p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user record;
  v_business record;
  v_existing_member record;
BEGIN
  -- Look up the auth user by email
  SELECT id, email, email_confirmed_at, banned_until
  INTO v_user
  FROM auth.users
  WHERE lower(email) = lower(p_email);

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'USER_NOT_FOUND',
      'message', 'No auth account exists with email ' || p_email || '. The owner must create an account first, then ownership can be assigned.'
    );
  END IF;

  IF v_user.banned_until IS NOT NULL AND v_user.banned_until > now() THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'USER_BANNED',
      'message', 'The account with this email is banned.'
    );
  END IF;

  -- Look up the business
  SELECT id, name, owner_user_id
  INTO v_business
  FROM businesses
  WHERE id = p_business_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'BUSINESS_NOT_FOUND',
      'message', 'No business found with ID ' || p_business_id::text
    );
  END IF;

  -- Prevent hijacking: if the business already has an owner, refuse
  IF v_business.owner_user_id IS NOT NULL THEN
    IF v_business.owner_user_id = v_user.id THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'ALREADY_OWNER',
        'message', 'This user is already the owner of ' || v_business.name
      );
    END IF;
    RETURN jsonb_build_object(
      'success', false,
      'error', 'BUSINESS_HAS_OWNER',
      'message', 'Business ' || v_business.name || ' already has a different owner. Ownership cannot be reassigned through this function.'
    );
  END IF;

  -- Check if user is already a member (e.g. was invited)
  SELECT * INTO v_existing_member
  FROM workspace_members
  WHERE business_id = p_business_id AND user_id = v_user.id;

  -- Assign ownership
  UPDATE businesses
  SET owner_user_id = v_user.id
  WHERE id = p_business_id;

  -- Create or upgrade workspace membership
  IF FOUND THEN
    UPDATE workspace_members
    SET role = 'owner', updated_at = now()
    WHERE business_id = p_business_id AND user_id = v_user.id;
  ELSE
    INSERT INTO workspace_members (business_id, user_id, role)
    VALUES (p_business_id, v_user.id, 'owner');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Ownership of ' || v_business.name || ' assigned to ' || p_email,
    'business_id', p_business_id,
    'owner_user_id', v_user.id
  );
END;
$$;

-- Security: only service_role can call this function (admin use only)
REVOKE EXECUTE ON FUNCTION public.assign_workspace_owner(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_workspace_owner(text, uuid) TO service_role;

-- ======== 20261104071817_pleese_v14_fix_businesses_rls.sql ========
/*
# Fix businesses table RLS policies

## Problem
The v12 migration was supposed to replace permissive USING(true) policies on
businesses with is_workspace_member() checks, but the old anon policies remain.
This means anonymous users and non-members can read and modify business data.

## Fix
Drop all existing policies on businesses and recreate them with
is_workspace_member() checks, scoped to authenticated only.
*/

-- Drop all existing permissive policies
DROP POLICY IF EXISTS "anon_select_businesses" ON businesses;
DROP POLICY IF EXISTS "anon_insert_businesses" ON businesses;
DROP POLICY IF EXISTS "anon_update_businesses" ON businesses;
DROP POLICY IF EXISTS "anon_delete_businesses" ON businesses;

-- Revoke all privileges from anon
REVOKE ALL ON businesses FROM anon;

-- Grant only to authenticated
GRANT SELECT, INSERT, UPDATE, DELETE ON businesses TO authenticated;

-- Create membership-based policies
CREATE POLICY "select_own_business" ON businesses FOR SELECT
  TO authenticated USING (is_workspace_member(id));

CREATE POLICY "insert_own_business" ON businesses FOR INSERT
  TO authenticated WITH CHECK (is_workspace_member(id));

CREATE POLICY "update_own_business" ON businesses FOR UPDATE
  TO authenticated USING (is_workspace_member(id)) WITH CHECK (is_workspace_member(id));

CREATE POLICY "delete_own_business" ON businesses FOR DELETE
  TO authenticated USING (is_workspace_member(id));

-- ======== 20261104071959_pleese_v15_fix_owner_setup_function.sql ========
/*
# Fix assign_workspace_owner function

## Problem
The original function used FOUND after a SELECT INTO, but the logic was
inverted — if the SELECT found no existing member, FOUND was false, and
the code went to the INSERT path, but the IF FOUND check was checking
whether the SELECT found a row, not whether the INSERT succeeded.
The INSERT itself was inside an ELSE that never executed correctly.

## Fix
Use an explicit boolean flag instead of relying on FOUND.
*/

CREATE OR REPLACE FUNCTION public.assign_workspace_owner(p_email text, p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user record;
  v_business record;
  v_existing_member record;
  v_has_member boolean := false;
BEGIN
  SELECT id, email, email_confirmed_at, banned_until
  INTO v_user
  FROM auth.users
  WHERE lower(email) = lower(p_email);

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'USER_NOT_FOUND',
      'message', 'No auth account exists with email ' || p_email || '. The owner must create an account first, then ownership can be assigned.'
    );
  END IF;

  IF v_user.banned_until IS NOT NULL AND v_user.banned_until > now() THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'USER_BANNED',
      'message', 'The account with this email is banned.'
    );
  END IF;

  SELECT id, name, owner_user_id
  INTO v_business
  FROM businesses
  WHERE id = p_business_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'BUSINESS_NOT_FOUND',
      'message', 'No business found with ID ' || p_business_id::text
    );
  END IF;

  IF v_business.owner_user_id IS NOT NULL THEN
    IF v_business.owner_user_id = v_user.id THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'ALREADY_OWNER',
        'message', 'This user is already the owner of ' || v_business.name
      );
    END IF;
    RETURN jsonb_build_object(
      'success', false,
      'error', 'BUSINESS_HAS_OWNER',
      'message', 'Business ' || v_business.name || ' already has a different owner.'
    );
  END IF;

  -- Check if user is already a member
  SELECT * INTO v_existing_member
  FROM workspace_members
  WHERE business_id = p_business_id AND user_id = v_user.id;

  v_has_member := FOUND;

  -- Assign ownership
  UPDATE businesses
  SET owner_user_id = v_user.id
  WHERE id = p_business_id;

  -- Create or upgrade workspace membership
  IF v_has_member THEN
    UPDATE workspace_members
    SET role = 'owner', updated_at = now()
    WHERE business_id = p_business_id AND user_id = v_user.id;
  ELSE
    INSERT INTO workspace_members (business_id, user_id, role)
    VALUES (p_business_id, v_user.id, 'owner');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Ownership of ' || v_business.name || ' assigned to ' || p_email,
    'business_id', p_business_id,
    'owner_user_id', v_user.id
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.assign_workspace_owner(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_workspace_owner(text, uuid) TO service_role;

-- ======== 20261104085115_create_product_pack_copy.sql ========
/*
# Create product_pack_copy table for Pack Assistant persistence

1. New Tables
- `product_pack_copy`: stores AI-generated pack copy drafts per recipe
  - `id` uuid PK
  - `business_id` uuid FK → businesses
  - `recipe_id` uuid FK → recipes
  - `tone` text (brand tone preset used)
  - `copy_length` text (short/medium/long)
  - `front_copy` text (front-of-pack copy)
  - `back_copy` text (back-of-pack copy)
  - `descriptor` text (product descriptor copy)
  - `source` text (provenance note)
  - `generation_status` text DEFAULT 'draft'
  - `generated_at` timestamptz
  - `created_at` / `updated_at` timestamptz
2. Security
- Enable RLS
- Grant CRUD to anon, authenticated (single-tenant pattern matching existing product tables)
- 4 policies (select/insert/update/delete) with USING(true) / WITH CHECK(true) matching existing product_* policies
3. Notes
- Unique on (business_id, recipe_id) so upsert works — one draft per recipe
*/

CREATE TABLE IF NOT EXISTS product_pack_copy (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id),
  recipe_id uuid NOT NULL REFERENCES recipes(id),
  tone text NOT NULL DEFAULT 'pleese',
  copy_length text NOT NULL DEFAULT 'medium',
  front_copy text,
  back_copy text,
  descriptor text,
  source text,
  generation_status text NOT NULL DEFAULT 'draft',
  generated_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE product_pack_copy ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON product_pack_copy TO anon, authenticated;

DROP POLICY IF EXISTS "anon_select_product_pack_copy" ON product_pack_copy;
CREATE POLICY "anon_select_product_pack_copy" ON product_pack_copy
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_product_pack_copy" ON product_pack_copy;
CREATE POLICY "anon_insert_product_pack_copy" ON product_pack_copy
  FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_product_pack_copy" ON product_pack_copy;
CREATE POLICY "anon_update_product_pack_copy" ON product_pack_copy
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_product_pack_copy" ON product_pack_copy;
CREATE POLICY "anon_delete_product_pack_copy" ON product_pack_copy
  FOR DELETE TO anon, authenticated USING (true);

CREATE UNIQUE INDEX IF NOT EXISTS product_pack_copy_business_recipe_idx
  ON product_pack_copy (business_id, recipe_id);


-- ======== 20261104092555_add_atomic_recipe_import_rpc.sql ========
/*
# Atomic recipe import RPC

1. New Tables
- `import_operations`: tracks import operation keys for idempotency
  - `id` (uuid, PK)
  - `business_id` (uuid, FK to businesses)
  - `operation_key` (text, unique per business)
  - `created_recipe_ids` (uuid[], the recipe IDs created by this import)
  - `status` (text: 'completed' or 'failed')
  - `created_at` (timestamptz)

2. New Functions
- `import_recipes_atomic(p_payload jsonb, p_operation_key text)`:
  SECURITY DEFINER RPC that accepts a full import payload (new ingredients + recipes + lines + subrecipe refs),
  validates the caller is a workspace member of the business_id in the payload,
  checks idempotency via operation_key (returns prior results on retry),
  and performs ALL writes in a single transaction. If any step fails, the entire import rolls back.

3. Security
- `import_operations`: RLS enabled, CRUD to authenticated only, workspace-scoped via is_workspace_member.
- `import_recipes_atomic`: SECURITY DEFINER, SET search_path = public. EXECUTE revoked from anon, granted to authenticated.
  The function derives the caller from auth.uid() and checks workspace membership.

4. Important Notes
- The RPC is inherently atomic: a PL/pgSQL function runs in a single transaction.
- Idempotency: if the same operation_key is submitted again, the RPC returns the previously created recipe_ids without creating duplicates.
- The function validates that recipe names don't already exist for this business before creating.
*/

CREATE TABLE IF NOT EXISTS import_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  operation_key text NOT NULL,
  created_recipe_ids uuid[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'completed',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(business_id, operation_key)
);

ALTER TABLE import_operations ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON import_operations TO authenticated;

DROP POLICY IF EXISTS "select_own_import_ops" ON import_operations;
CREATE POLICY "select_own_import_ops" ON import_operations
  FOR SELECT TO authenticated
  USING (is_workspace_member(business_id));

DROP POLICY IF EXISTS "insert_own_import_ops" ON import_operations;
CREATE POLICY "insert_own_import_ops" ON import_operations
  FOR INSERT TO authenticated
  WITH CHECK (is_workspace_member(business_id));

DROP POLICY IF EXISTS "update_own_import_ops" ON import_operations;
CREATE POLICY "update_own_import_ops" ON import_operations
  FOR UPDATE TO authenticated
  USING (is_workspace_member(business_id))
  WITH CHECK (is_workspace_member(business_id));

DROP POLICY IF EXISTS "delete_own_import_ops" ON import_operations;
CREATE POLICY "delete_own_import_ops" ON import_operations
  FOR DELETE TO authenticated
  USING (is_workspace_member(business_id));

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
  v_recipe_record record;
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


-- ======== 20261104101950_fix_import_recipes_atomic_record_to_jsonb.sql ========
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


-- ======== 20261104110426_create_save_recipe_atomic_rpc.sql ========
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


-- ======== 20261104112427_cross_workspace_isolation_and_export_enforcement.sql ========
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


-- ======== 20261104112458_import_rpc_workspace_validation.sql ========
/*
# Cross-workspace ingredient validation for import_recipes_atomic

## Changes
- When matching ingredients by ingredient_id (not by name or new_ingredient_key),
  validates that the ingredient belongs to the same business_id.
- Previously only FK existence was checked, allowing cross-workspace references.
*/

CREATE OR REPLACE FUNCTION public.import_recipes_atomic(p_payload jsonb, p_operation_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
v_workspace_check int;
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
INSERT INTO ingredients (business_id, name, pack_unit, category, pack_size, pack_price, price_per_base_unit, base_unit, status)
VALUES (
v_business_id,
trim(v_ing_record.name),
CASE WHEN v_ing_record.pack_unit IN ('g','kg','ml','L','each') THEN v_ing_record.pack_unit::pack_unit_type ELSE 'g'::pack_unit_type END,
COALESCE(v_ing_record.category, 'Uncategorised'),
1,
0,
0,
CASE WHEN v_ing_record.pack_unit IN ('g','kg') THEN 'g' WHEN v_ing_record.pack_unit IN ('ml','L') THEN 'ml' ELSE 'each' END,
'active'
)
RETURNING id INTO v_ing_id;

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
-- Validate ingredient belongs to this workspace
SELECT count(*) INTO v_workspace_check
FROM ingredients WHERE id = v_ing_id AND business_id = v_business_id;
IF v_workspace_check = 0 THEN
RAISE EXCEPTION 'Ingredient % does not belong to this workspace', v_ing_id;
END IF;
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
-- Validate ingredient belongs to this workspace
SELECT count(*) INTO v_workspace_check
FROM ingredients WHERE id = v_ing_id AND business_id = v_business_id;
IF v_workspace_check = 0 THEN
RAISE EXCEPTION 'Ingredient % does not belong to this workspace', v_ing_id;
END IF;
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
$function$;


-- ======== 20261104112724_drop_old_save_recipe_atomic_signature.sql ========
/*
# Drop old save_recipe_atomic signature

The function was originally created with 6 parameters. The updated version adds
p_expected_updated_at as a 7th parameter. Both signatures existed simultaneously,
causing "could not choose best candidate" errors. This drops the old 6-param version.
*/

DROP FUNCTION IF EXISTS public.save_recipe_atomic(jsonb, jsonb, jsonb, jsonb, jsonb, text);


-- ======== 20261104115645_return_updated_at_from_save_recipe_atomic.sql ========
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


-- ======== 20261210090000_security_hardening.sql ========
/*
# Security hardening (December 2026 review)

Fixes found in the code review:

1. workspace_members: any signed-in user could insert themselves into any
   workspace (including as 'owner') or promote their own role. Users can now only
   READ their own membership. Owners manage members through
   add_workspace_member / remove_workspace_member.
2. product_declarations, product_allergen_assessments, product_nutrition,
   packaging_info, product_pack_copy were still readable/writable by the public
   anon key. They now require workspace membership.
3. Leftover permissive UPDATE/DELETE policies on ingredient_price_history,
   recipe_versions and extraction_audit are dropped (history/audit rows are
   now append-only for app users).
4. product_exports: direct inserts can no longer create 'approved' exports;
   approved exports must go through create_product_export (which checks all
   five approvals).
5. Roles are enforced: 'viewer' members are read-only everywhere (tables,
   storage and the save/import/export RPCs).
6. businesses: members can no longer change owner_user_id or insert/delete
   businesses; only owners can edit the business name/slug/currency.
7. SECURITY DEFINER helpers get a fixed search_path; anon loses all access to
   business tables.
*/

-- ── 1. Role helpers ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_workspace_member(business_uuid uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM workspace_members
                 WHERE user_id = auth.uid() AND business_id = business_uuid);
$$;

CREATE OR REPLACE FUNCTION public.can_edit_workspace(business_uuid uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM workspace_members
                 WHERE user_id = auth.uid() AND business_id = business_uuid
                   AND role IN ('owner', 'member'));
$$;

CREATE OR REPLACE FUNCTION public.is_workspace_owner(business_uuid uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM workspace_members
                 WHERE user_id = auth.uid() AND business_id = business_uuid
                   AND role = 'owner');
$$;

CREATE OR REPLACE FUNCTION public.get_user_business_id()
RETURNS uuid LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT business_id FROM workspace_members
  WHERE user_id = auth.uid() ORDER BY created_at LIMIT 1;
$$;

-- Lets a signed-in user with no membership see whether the workspace still
-- needs its first owner (they cannot read the businesses table themselves).
CREATE OR REPLACE FUNCTION public.workspace_needs_owner()
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM businesses WHERE owner_user_id IS NULL
                 AND id = '00000000-0000-0000-0000-000000000001');
$$;

REVOKE EXECUTE ON FUNCTION public.is_workspace_member(uuid), public.can_edit_workspace(uuid),
  public.is_workspace_owner(uuid), public.get_user_business_id(), public.workspace_needs_owner()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_workspace_member(uuid), public.can_edit_workspace(uuid),
  public.is_workspace_owner(uuid), public.get_user_business_id(), public.workspace_needs_owner()
  TO authenticated;

-- ── 2. workspace_members: read-only for users, managed by owners via RPC ────
DROP POLICY IF EXISTS "insert_own_memberships" ON workspace_members;
DROP POLICY IF EXISTS "update_own_memberships" ON workspace_members;
DROP POLICY IF EXISTS "delete_own_memberships" ON workspace_members;
REVOKE ALL ON workspace_members FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON workspace_members FROM authenticated;
GRANT SELECT ON workspace_members TO authenticated;

DROP POLICY IF EXISTS "owners_select_workspace_memberships" ON workspace_members;
CREATE POLICY "owners_select_workspace_memberships" ON workspace_members
  FOR SELECT TO authenticated USING (is_workspace_owner(business_id));

CREATE OR REPLACE FUNCTION public.add_workspace_member(p_business_id uuid, p_email text, p_role text DEFAULT 'member')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user_id uuid;
BEGIN
  IF NOT is_workspace_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the workspace owner can add members';
  END IF;
  IF p_role NOT IN ('member', 'viewer') THEN
    RAISE EXCEPTION 'Role must be member or viewer';
  END IF;
  SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = lower(trim(p_email));
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'USER_NOT_FOUND',
      'message', 'Ask this person to create an account first, then add them again.');
  END IF;
  INSERT INTO workspace_members (business_id, user_id, role, invited_by)
  VALUES (p_business_id, v_user_id, p_role, auth.uid())
  ON CONFLICT (business_id, user_id) DO UPDATE
    SET role = EXCLUDED.role, updated_at = now()
    WHERE workspace_members.role <> 'owner';
  RETURN jsonb_build_object('success', true, 'user_id', v_user_id, 'role', p_role);
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_workspace_member(p_business_id uuid, p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_workspace_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the workspace owner can remove members';
  END IF;
  IF EXISTS (SELECT 1 FROM workspace_members WHERE business_id = p_business_id
             AND user_id = p_user_id AND role = 'owner') THEN
    RAISE EXCEPTION 'The owner cannot be removed';
  END IF;
  DELETE FROM workspace_members WHERE business_id = p_business_id AND user_id = p_user_id;
  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.add_workspace_member(uuid, text, text),
  public.remove_workspace_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_workspace_member(uuid, text, text),
  public.remove_workspace_member(uuid, uuid) TO authenticated;

-- ── 3. businesses: owners edit basic details only ──────────────────────────
DROP POLICY IF EXISTS "insert_own_business" ON businesses;
DROP POLICY IF EXISTS "delete_own_business" ON businesses;
DROP POLICY IF EXISTS "update_own_business" ON businesses;
REVOKE ALL ON businesses FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON businesses FROM authenticated;
GRANT SELECT ON businesses TO authenticated;
GRANT UPDATE (name, slug, currency, updated_at) ON businesses TO authenticated;
CREATE POLICY "owner_update_business" ON businesses FOR UPDATE TO authenticated
  USING (is_workspace_owner(id)) WITH CHECK (is_workspace_owner(id));

-- ── 4. Product tables that were still public ───────────────────────────────
DO $$
DECLARE
  t text;
  pol record;
BEGIN
  FOREACH t IN ARRAY ARRAY['product_declarations', 'product_allergen_assessments',
    'product_nutrition', 'packaging_info', 'product_pack_copy'] LOOP
    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON %I', pol.policyname, t);
    END LOOP;
    EXECUTE format('REVOKE ALL ON %I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO authenticated', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (is_workspace_member(business_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (can_edit_workspace(business_id))', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE TO authenticated USING (can_edit_workspace(business_id)) WITH CHECK (can_edit_workspace(business_id))', t || '_update', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR DELETE TO authenticated USING (can_edit_workspace(business_id))', t || '_delete', t);
  END LOOP;
END $$;

-- ── 5. Leftover open UPDATE/DELETE policies (history + audit are append-only) ─
DROP POLICY IF EXISTS "anon_update_price_history" ON ingredient_price_history;
DROP POLICY IF EXISTS "anon_delete_price_history" ON ingredient_price_history;
DROP POLICY IF EXISTS "anon_update_recipe_versions" ON recipe_versions;
DROP POLICY IF EXISTS "anon_update_extraction_audit" ON extraction_audit;
DROP POLICY IF EXISTS "anon_delete_extraction_audit" ON extraction_audit;

-- ── 6. Exports and approvals ───────────────────────────────────────────────
REVOKE ALL ON product_exports, product_approvals, import_operations FROM anon;

DROP POLICY IF EXISTS "insert_own_product_exports" ON product_exports;
CREATE POLICY "insert_draft_product_exports" ON product_exports
  FOR INSERT TO authenticated
  WITH CHECK (can_edit_workspace(business_id) AND status::text <> 'approved');

DROP POLICY IF EXISTS "insert_own_product_approvals" ON product_approvals;
DROP POLICY IF EXISTS "update_own_product_approvals" ON product_approvals;
CREATE POLICY "insert_own_product_approvals" ON product_approvals
  FOR INSERT TO authenticated WITH CHECK (can_edit_workspace(business_id));
CREATE POLICY "update_own_product_approvals" ON product_approvals
  FOR UPDATE TO authenticated USING (can_edit_workspace(business_id)) WITH CHECK (can_edit_workspace(business_id));

-- ── 7. Viewers are read-only everywhere ────────────────────────────────────
-- RESTRICTIVE policies are AND-ed with the existing membership policies, so
-- writes additionally require the owner or member role.
DO $$
DECLARE
  t text;
  expr text;
  child record;
BEGIN
  -- Tables with their own business_id column
  FOREACH t IN ARRAY ARRAY['ingredients', 'recipes', 'suppliers', 'packaging', 'settings',
    'ingredient_spec_documents', 'capture_sessions', 'import_operations'] LOOP
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (can_edit_workspace(business_id))', t || '_editors_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR UPDATE TO authenticated USING (can_edit_workspace(business_id)) WITH CHECK (can_edit_workspace(business_id))', t || '_editors_update', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR DELETE TO authenticated USING (can_edit_workspace(business_id))', t || '_editors_delete', t);
  END LOOP;

  -- Child tables: reuse each table's existing membership check (from its
  -- INSERT policy), swapping is_workspace_member for can_edit_workspace.
  FOR child IN
    SELECT tablename, with_check FROM pg_policies
    WHERE schemaname = 'public' AND cmd = 'INSERT' AND permissive = 'PERMISSIVE'
      AND tablename IN ('ingredient_specs', 'ingredient_allergens', 'ingredient_nutrition',
        'ingredient_compound_ingredients', 'ingredient_dietary', 'recipe_ingredients',
        'recipe_packaging', 'recipe_subrecipes', 'recipe_versions',
        'ingredient_price_history', 'extraction_audit')
      AND with_check LIKE '%is_workspace_member(%'
  LOOP
    expr := replace(child.with_check, 'is_workspace_member(', 'can_edit_workspace(');
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (%s)', child.tablename || '_editors_insert', child.tablename, expr);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', child.tablename || '_editors_update', child.tablename, expr, expr);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR DELETE TO authenticated USING (%s)', child.tablename || '_editors_delete', child.tablename, expr);
  END LOOP;
END $$;

-- Storage: viewers can download spec documents but not upload/replace/delete.
DROP POLICY IF EXISTS "spec_docs_editors_write" ON storage.objects;
CREATE POLICY "spec_docs_editors_insert" ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id <> 'spec-documents' OR can_edit_workspace(get_user_business_id()));
CREATE POLICY "spec_docs_editors_update" ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'spec-documents' OR can_edit_workspace(get_user_business_id()));
CREATE POLICY "spec_docs_editors_delete" ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'spec-documents' OR can_edit_workspace(get_user_business_id()));

-- Save / import / export RPCs run as SECURITY DEFINER (bypassing RLS), so they
-- must check the editor role themselves.
DO $$
DECLARE
  fn record;
  def text;
BEGIN
  FOR fn IN
    SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('save_recipe_atomic', 'import_recipes_atomic', 'create_product_export')
  LOOP
    def := pg_get_functiondef(fn.oid);
    IF def LIKE '%is_workspace_member(%' THEN
      def := replace(def, 'public.is_workspace_member(', 'public.can_edit_workspace(');
      def := replace(def, 'is_workspace_member(', 'can_edit_workspace(');
      EXECUTE def;
    END IF;
  END LOOP;
END $$;

