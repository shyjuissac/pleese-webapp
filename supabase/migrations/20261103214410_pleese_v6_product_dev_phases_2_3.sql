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