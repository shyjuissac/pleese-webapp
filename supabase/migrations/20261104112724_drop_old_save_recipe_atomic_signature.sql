/*
# Drop old save_recipe_atomic signature

The function was originally created with 6 parameters. The updated version adds
p_expected_updated_at as a 7th parameter. Both signatures existed simultaneously,
causing "could not choose best candidate" errors. This drops the old 6-param version.
*/

DROP FUNCTION IF EXISTS public.save_recipe_atomic(jsonb, jsonb, jsonb, jsonb, jsonb, text);
