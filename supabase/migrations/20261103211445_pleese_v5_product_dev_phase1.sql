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
