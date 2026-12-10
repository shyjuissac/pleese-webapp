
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
