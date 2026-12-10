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
