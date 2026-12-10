/*
# Security hardening (December 2026 review)

Fixes found in the code review:

1. workspace_members: any signed-in user could insert themselves into any
   workspace (including as 'owner') or promote their own role. Users can now only
   READ their own membership. Owners manage members through
   add_workspace_member / remove_workspace_member.
2. product_declarations, product_allergen_assessments, product_nutrition,
   packaging_info, product_pack_copy were still readable/writable by the public
   anon key. They now require workspace membership.
3. Leftover permissive UPDATE/DELETE policies on ingredient_price_history,
   recipe_versions and extraction_audit are dropped (history/audit rows are
   now append-only for app users).
4. product_exports: direct inserts can no longer create 'approved' exports;
   approved exports must go through create_product_export (which checks all
   five approvals).
5. Roles are enforced: 'viewer' members are read-only everywhere (tables,
   storage and the save/import/export RPCs).
6. businesses: members can no longer change owner_user_id or insert/delete
   businesses; only owners can edit the business name/slug/currency.
7. SECURITY DEFINER helpers get a fixed search_path; anon loses all access to
   business tables.
*/

-- ── 1. Role helpers ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.is_workspace_member(business_uuid uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM workspace_members
                 WHERE user_id = auth.uid() AND business_id = business_uuid);
$$;

CREATE OR REPLACE FUNCTION public.can_edit_workspace(business_uuid uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM workspace_members
                 WHERE user_id = auth.uid() AND business_id = business_uuid
                   AND role IN ('owner', 'member'));
$$;

CREATE OR REPLACE FUNCTION public.is_workspace_owner(business_uuid uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM workspace_members
                 WHERE user_id = auth.uid() AND business_id = business_uuid
                   AND role = 'owner');
$$;

CREATE OR REPLACE FUNCTION public.get_user_business_id()
RETURNS uuid LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT business_id FROM workspace_members
  WHERE user_id = auth.uid() ORDER BY created_at LIMIT 1;
$$;

-- Lets a signed-in user with no membership see whether the workspace still
-- needs its first owner (they cannot read the businesses table themselves).
CREATE OR REPLACE FUNCTION public.workspace_needs_owner()
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM businesses WHERE owner_user_id IS NULL
                 AND id = '00000000-0000-0000-0000-000000000001');
$$;

REVOKE EXECUTE ON FUNCTION public.is_workspace_member(uuid), public.can_edit_workspace(uuid),
  public.is_workspace_owner(uuid), public.get_user_business_id(), public.workspace_needs_owner()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_workspace_member(uuid), public.can_edit_workspace(uuid),
  public.is_workspace_owner(uuid), public.get_user_business_id(), public.workspace_needs_owner()
  TO authenticated;

-- ── 2. workspace_members: read-only for users, managed by owners via RPC ────
DROP POLICY IF EXISTS "insert_own_memberships" ON workspace_members;
DROP POLICY IF EXISTS "update_own_memberships" ON workspace_members;
DROP POLICY IF EXISTS "delete_own_memberships" ON workspace_members;
REVOKE ALL ON workspace_members FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON workspace_members FROM authenticated;
GRANT SELECT ON workspace_members TO authenticated;

DROP POLICY IF EXISTS "owners_select_workspace_memberships" ON workspace_members;
CREATE POLICY "owners_select_workspace_memberships" ON workspace_members
  FOR SELECT TO authenticated USING (is_workspace_owner(business_id));

CREATE OR REPLACE FUNCTION public.add_workspace_member(p_business_id uuid, p_email text, p_role text DEFAULT 'member')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user_id uuid;
BEGIN
  IF NOT is_workspace_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the workspace owner can add members';
  END IF;
  IF p_role NOT IN ('member', 'viewer') THEN
    RAISE EXCEPTION 'Role must be member or viewer';
  END IF;
  SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = lower(trim(p_email));
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'USER_NOT_FOUND',
      'message', 'Ask this person to create an account first, then add them again.');
  END IF;
  INSERT INTO workspace_members (business_id, user_id, role, invited_by)
  VALUES (p_business_id, v_user_id, p_role, auth.uid())
  ON CONFLICT (business_id, user_id) DO UPDATE
    SET role = EXCLUDED.role, updated_at = now()
    WHERE workspace_members.role <> 'owner';
  RETURN jsonb_build_object('success', true, 'user_id', v_user_id, 'role', p_role);
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_workspace_member(p_business_id uuid, p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_workspace_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the workspace owner can remove members';
  END IF;
  IF EXISTS (SELECT 1 FROM workspace_members WHERE business_id = p_business_id
             AND user_id = p_user_id AND role = 'owner') THEN
    RAISE EXCEPTION 'The owner cannot be removed';
  END IF;
  DELETE FROM workspace_members WHERE business_id = p_business_id AND user_id = p_user_id;
  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.add_workspace_member(uuid, text, text),
  public.remove_workspace_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_workspace_member(uuid, text, text),
  public.remove_workspace_member(uuid, uuid) TO authenticated;

-- ── 3. businesses: owners edit basic details only ──────────────────────────
DROP POLICY IF EXISTS "insert_own_business" ON businesses;
DROP POLICY IF EXISTS "delete_own_business" ON businesses;
DROP POLICY IF EXISTS "update_own_business" ON businesses;
REVOKE ALL ON businesses FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON businesses FROM authenticated;
GRANT SELECT ON businesses TO authenticated;
GRANT UPDATE (name, slug, currency, updated_at) ON businesses TO authenticated;
CREATE POLICY "owner_update_business" ON businesses FOR UPDATE TO authenticated
  USING (is_workspace_owner(id)) WITH CHECK (is_workspace_owner(id));

-- ── 4. Product tables that were still public ───────────────────────────────
DO $$
DECLARE
  t text;
  pol record;
BEGIN
  FOREACH t IN ARRAY ARRAY['product_declarations', 'product_allergen_assessments',
    'product_nutrition', 'packaging_info', 'product_pack_copy'] LOOP
    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON %I', pol.policyname, t);
    END LOOP;
    EXECUTE format('REVOKE ALL ON %I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO authenticated', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (is_workspace_member(business_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (can_edit_workspace(business_id))', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE TO authenticated USING (can_edit_workspace(business_id)) WITH CHECK (can_edit_workspace(business_id))', t || '_update', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR DELETE TO authenticated USING (can_edit_workspace(business_id))', t || '_delete', t);
  END LOOP;
END $$;

-- ── 5. Leftover open UPDATE/DELETE policies (history + audit are append-only) ─
DROP POLICY IF EXISTS "anon_update_price_history" ON ingredient_price_history;
DROP POLICY IF EXISTS "anon_delete_price_history" ON ingredient_price_history;
DROP POLICY IF EXISTS "anon_update_recipe_versions" ON recipe_versions;
DROP POLICY IF EXISTS "anon_update_extraction_audit" ON extraction_audit;
DROP POLICY IF EXISTS "anon_delete_extraction_audit" ON extraction_audit;

-- ── 6. Exports and approvals ───────────────────────────────────────────────
REVOKE ALL ON product_exports, product_approvals, import_operations FROM anon;

DROP POLICY IF EXISTS "insert_own_product_exports" ON product_exports;
CREATE POLICY "insert_draft_product_exports" ON product_exports
  FOR INSERT TO authenticated
  WITH CHECK (can_edit_workspace(business_id) AND status::text <> 'approved');

DROP POLICY IF EXISTS "insert_own_product_approvals" ON product_approvals;
DROP POLICY IF EXISTS "update_own_product_approvals" ON product_approvals;
CREATE POLICY "insert_own_product_approvals" ON product_approvals
  FOR INSERT TO authenticated WITH CHECK (can_edit_workspace(business_id));
CREATE POLICY "update_own_product_approvals" ON product_approvals
  FOR UPDATE TO authenticated USING (can_edit_workspace(business_id)) WITH CHECK (can_edit_workspace(business_id));

-- ── 7. Viewers are read-only everywhere ────────────────────────────────────
-- RESTRICTIVE policies are AND-ed with the existing membership policies, so
-- writes additionally require the owner or member role.
DO $$
DECLARE
  t text;
  expr text;
  child record;
BEGIN
  -- Tables with their own business_id column
  FOREACH t IN ARRAY ARRAY['ingredients', 'recipes', 'suppliers', 'packaging', 'settings',
    'ingredient_spec_documents', 'capture_sessions', 'import_operations'] LOOP
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (can_edit_workspace(business_id))', t || '_editors_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR UPDATE TO authenticated USING (can_edit_workspace(business_id)) WITH CHECK (can_edit_workspace(business_id))', t || '_editors_update', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR DELETE TO authenticated USING (can_edit_workspace(business_id))', t || '_editors_delete', t);
  END LOOP;

  -- Child tables: reuse each table's existing membership check (from its
  -- INSERT policy), swapping is_workspace_member for can_edit_workspace.
  FOR child IN
    SELECT tablename, with_check FROM pg_policies
    WHERE schemaname = 'public' AND cmd = 'INSERT' AND permissive = 'PERMISSIVE'
      AND tablename IN ('ingredient_specs', 'ingredient_allergens', 'ingredient_nutrition',
        'ingredient_compound_ingredients', 'ingredient_dietary', 'recipe_ingredients',
        'recipe_packaging', 'recipe_subrecipes', 'recipe_versions',
        'ingredient_price_history', 'extraction_audit')
      AND with_check LIKE '%is_workspace_member(%'
  LOOP
    expr := replace(child.with_check, 'is_workspace_member(', 'can_edit_workspace(');
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (%s)', child.tablename || '_editors_insert', child.tablename, expr);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', child.tablename || '_editors_update', child.tablename, expr, expr);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR DELETE TO authenticated USING (%s)', child.tablename || '_editors_delete', child.tablename, expr);
  END LOOP;
END $$;

-- Storage: viewers can download spec documents but not upload/replace/delete.
DROP POLICY IF EXISTS "spec_docs_editors_write" ON storage.objects;
CREATE POLICY "spec_docs_editors_insert" ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id <> 'spec-documents' OR can_edit_workspace(get_user_business_id()));
CREATE POLICY "spec_docs_editors_update" ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'spec-documents' OR can_edit_workspace(get_user_business_id()));
CREATE POLICY "spec_docs_editors_delete" ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'spec-documents' OR can_edit_workspace(get_user_business_id()));

-- Save / import / export RPCs run as SECURITY DEFINER (bypassing RLS), so they
-- must check the editor role themselves.
DO $$
DECLARE
  fn record;
  def text;
BEGIN
  FOR fn IN
    SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('save_recipe_atomic', 'import_recipes_atomic', 'create_product_export')
  LOOP
    def := pg_get_functiondef(fn.oid);
    IF def LIKE '%is_workspace_member(%' THEN
      def := replace(def, 'public.is_workspace_member(', 'public.can_edit_workspace(');
      def := replace(def, 'is_workspace_member(', 'can_edit_workspace(');
      EXECUTE def;
    END IF;
  END LOOP;
END $$;
