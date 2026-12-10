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
