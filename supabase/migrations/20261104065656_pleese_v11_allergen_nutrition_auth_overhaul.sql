/*
# Allergen, Nutrition, and Authentication Overhaul

## 1. Allergen Model Changes
- Add `ai_status` column to `ingredient_allergens`: stores AI-proposed status ('proposed_present' | 'proposed_precautionary' | 'explicitly_absent' | 'unknown'). AI must NEVER assign 'reviewed_absent' — that is reserved for explicit human approval.
- Add `ppm_limit` numeric column: supplier-declared concentration limits (e.g. "max 10 ppm" for eggs).
- Add `source_page` text column: page reference where the allergen info was found in the source document.
- Add `source_wording` text column: the exact original wording from the document (e.g. "? (max 10 ppm)").
- Add `is_cross_contact` boolean: separates deliberate ingredient presence (false) from precautionary cross-contact information (true).
- The existing `status` column remains the human-reviewed status. AI extraction writes to `ai_status`; human review updates `status`.

## 2. Nutrition Source Evidence
- Add `source_evidence` jsonb column to `ingredient_nutrition`: stores per-field source references (e.g. {"energy_kj": {"page": "1", "wording": "1112 kJ", "source_table": "Nutrition per 100g"}}).

## 3. Invalidation of Previous Incorrect Extraction
- Add `invalidated` boolean to `ingredient_spec_documents`: marks a previous extraction as invalidated so it cannot be accidentally applied.
- Add `invalidated_reason` text column: explains why the extraction was invalidated.
- Add `invalidated_at` timestamp column.

## 4. Workspace Authentication
- Create `workspace_members` table: links authenticated users to businesses with roles (owner, member, viewer).
- Add `owner_user_id` column to `businesses` table: links the existing business to its owner account.
- RLS policies on `workspace_members` allow authenticated users to see their own memberships.
- Grant service_role access for edge function workspace verification.
*/

-- ── 1. Allergen columns ──
ALTER TABLE ingredient_allergens
  ADD COLUMN IF NOT EXISTS ai_status text DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS ppm_limit numeric,
  ADD COLUMN IF NOT EXISTS source_page text,
  ADD COLUMN IF NOT EXISTS source_wording text,
  ADD COLUMN IF NOT EXISTS is_cross_contact boolean DEFAULT false;

-- ── 2. Nutrition source evidence ──
ALTER TABLE ingredient_nutrition
  ADD COLUMN IF NOT EXISTS source_evidence jsonb;

-- ── 3. Document invalidation ──
ALTER TABLE ingredient_spec_documents
  ADD COLUMN IF NOT EXISTS invalidated boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS invalidated_reason text,
  ADD COLUMN IF NOT EXISTS invalidated_at timestamptz;

-- ── 4. Workspace authentication ──
ALTER TABLE businesses
  ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS workspace_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member', 'viewer')),
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(business_id, user_id)
);

ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_members TO authenticated;
GRANT SELECT ON workspace_members TO service_role;

DROP POLICY IF EXISTS "select_own_memberships" ON workspace_members;
CREATE POLICY "select_own_memberships" ON workspace_members
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_memberships" ON workspace_members;
CREATE POLICY "insert_own_memberships" ON workspace_members
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_memberships" ON workspace_members;
CREATE POLICY "update_own_memberships" ON workspace_members
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_memberships" ON workspace_members;
CREATE POLICY "delete_own_memberships" ON workspace_members
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_business ON workspace_members(business_id);
CREATE INDEX IF NOT EXISTS idx_ingredient_allergens_ai_status ON ingredient_allergens(ai_status);

-- Grant service_role access to all business tables for edge function workspace verification
GRANT SELECT ON ingredient_allergens TO service_role;
GRANT SELECT ON ingredient_nutrition TO service_role;
GRANT SELECT ON ingredient_spec_documents TO service_role;
GRANT SELECT ON ingredient_specs TO service_role;
GRANT SELECT ON ingredients TO service_role;
GRANT SELECT ON businesses TO service_role;
