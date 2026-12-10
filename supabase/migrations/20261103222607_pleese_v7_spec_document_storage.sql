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
