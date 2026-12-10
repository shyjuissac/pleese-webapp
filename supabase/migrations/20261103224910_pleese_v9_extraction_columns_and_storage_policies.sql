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
