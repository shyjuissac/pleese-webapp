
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
