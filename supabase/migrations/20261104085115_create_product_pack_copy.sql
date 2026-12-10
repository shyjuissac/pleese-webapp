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
