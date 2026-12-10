/*
# Extraction Status Expansion, Capture Sessions, and Source History

## Summary
This migration expands the extraction status values, adds capture session support for packaging photos,
tracks source types, and records review decisions and change history for ingredient specifications.

## 1. New Status Values
The `ingredient_spec_documents.extraction_status` column now supports:
- `not_started` — file uploaded but not yet processed
- `processing` — extraction in progress (renamed from `extracting`)
- `extracted` — data extracted with usable information, ready for review
- `partial` — some but not all sections extracted; missing sections clearly flagged
- `unreadable` — file could not be read (corrupt, unsupported encoding, blank image)
- `reviewed` — user has reviewed and applied extracted data
- `failed` — processing error (network, AI service, timeout)

## 2. New Columns on ingredient_spec_documents
- `source_type` (text) — 'supplier_spec' | 'packaging_photo' | 'manual_entry'
- `capture_session_id` (uuid, nullable) — links photos in the same capture session
- `page_count` (integer, nullable) — number of pages/photos in the source
- `processed_page_count` (integer, nullable) — how many pages were successfully processed
- `reviewer` (text, nullable) — who reviewed the extraction
- `review_decision` (jsonb, nullable) — per-field accept/reject decisions
- `previous_values` (jsonb, nullable) — snapshot of values before applying reviewed data

## 3. New Table: capture_sessions
Groups multiple packaging photographs captured in one session for one ingredient.
- id (uuid PK)
- business_id (uuid, not null)
- ingredient_id (uuid, nullable — can be set later)
- spec_id (uuid, nullable — linked to a spec once created)
- supplier_id (uuid, nullable)
- session_label (text, nullable — e.g. "Front of pack", "Ingredients panel")
- photo_count (integer, default 0)
- status (text, default 'captured' — 'captured' | 'extracting' | 'extracted' | 'reviewed' | 'failed')
- created_at, updated_at (timestamptz)
RLS enabled, anon+authenticated CRUD (single-tenant app).

## 4. New Table: extraction_audit
Records every extraction attempt and review decision for traceability.
- id (uuid PK)
- document_id (uuid, not null, FK to ingredient_spec_documents)
- extraction_version (integer, not null — increments per attempt)
- status (text, not null)
- extracted_fields (text[] — list of field names that had usable data)
- missing_fields (text[] — list of field names with no data)
- reviewer (text, nullable)
- review_notes (text, nullable)
- previous_values (jsonb, nullable)
- applied_values (jsonb, nullable)
- created_at (timestamptz, default now())
RLS enabled, anon+authenticated CRUD.

## 5. Security
- RLS enabled on all new tables.
- Grants: anon + authenticated CRUD on capture_sessions and extraction_audit.
- service_role SELECT/UPDATE on ingredient_spec_documents (for edge function).
- No changes to existing storage policies.
*/

-- ── Add new columns to ingredient_spec_documents ──
ALTER TABLE ingredient_spec_documents
  ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'supplier_spec',
  ADD COLUMN IF NOT EXISTS capture_session_id uuid,
  ADD COLUMN IF NOT EXISTS page_count integer,
  ADD COLUMN IF NOT EXISTS processed_page_count integer,
  ADD COLUMN IF NOT EXISTS reviewer text,
  ADD COLUMN IF NOT EXISTS review_decision jsonb,
  ADD COLUMN IF NOT EXISTS previous_values jsonb;

-- Update existing rows to new status values
UPDATE ingredient_spec_documents SET extraction_status = 'processing' WHERE extraction_status = 'extracting';

-- ── Create capture_sessions table ──
CREATE TABLE IF NOT EXISTS capture_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  ingredient_id uuid,
  spec_id uuid,
  supplier_id uuid,
  session_label text,
  photo_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'captured',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE capture_sessions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON capture_sessions TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON capture_sessions TO service_role;

DROP POLICY IF EXISTS "anon_select_capture_sessions" ON capture_sessions;
CREATE POLICY "anon_select_capture_sessions" ON capture_sessions FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_capture_sessions" ON capture_sessions;
CREATE POLICY "anon_insert_capture_sessions" ON capture_sessions FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_capture_sessions" ON capture_sessions;
CREATE POLICY "anon_update_capture_sessions" ON capture_sessions FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_capture_sessions" ON capture_sessions;
CREATE POLICY "anon_delete_capture_sessions" ON capture_sessions FOR DELETE
  TO anon, authenticated USING (true);

-- ── Create extraction_audit table ──
CREATE TABLE IF NOT EXISTS extraction_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES ingredient_spec_documents(id) ON DELETE CASCADE,
  extraction_version integer NOT NULL DEFAULT 1,
  status text NOT NULL,
  extracted_fields text[] NOT NULL DEFAULT '{}',
  missing_fields text[] NOT NULL DEFAULT '{}',
  reviewer text,
  review_notes text,
  previous_values jsonb,
  applied_values jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE extraction_audit ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON extraction_audit TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON extraction_audit TO service_role;

DROP POLICY IF EXISTS "anon_select_extraction_audit" ON extraction_audit;
CREATE POLICY "anon_select_extraction_audit" ON extraction_audit FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_extraction_audit" ON extraction_audit;
CREATE POLICY "anon_insert_extraction_audit" ON extraction_audit FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_extraction_audit" ON extraction_audit;
CREATE POLICY "anon_update_extraction_audit" ON extraction_audit FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_extraction_audit" ON extraction_audit;
CREATE POLICY "anon_delete_extraction_audit" ON extraction_audit FOR DELETE
  TO anon, authenticated USING (true);

-- ── Ensure service_role can manage spec documents ──
GRANT SELECT, INSERT, UPDATE, DELETE ON ingredient_spec_documents TO service_role;

-- ── Index for common queries ──
CREATE INDEX IF NOT EXISTS idx_capture_sessions_ingredient ON capture_sessions(ingredient_id);
CREATE INDEX IF NOT EXISTS idx_extraction_audit_document ON extraction_audit(document_id);
CREATE INDEX IF NOT EXISTS idx_spec_docs_capture_session ON ingredient_spec_documents(capture_session_id);
CREATE INDEX IF NOT EXISTS idx_spec_docs_source_type ON ingredient_spec_documents(source_type);
