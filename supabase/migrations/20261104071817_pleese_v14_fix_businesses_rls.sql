/*
# Fix businesses table RLS policies

## Problem
The v12 migration was supposed to replace permissive USING(true) policies on
businesses with is_workspace_member() checks, but the old anon policies remain.
This means anonymous users and non-members can read and modify business data.

## Fix
Drop all existing policies on businesses and recreate them with
is_workspace_member() checks, scoped to authenticated only.
*/

-- Drop all existing permissive policies
DROP POLICY IF EXISTS "anon_select_businesses" ON businesses;
DROP POLICY IF EXISTS "anon_insert_businesses" ON businesses;
DROP POLICY IF EXISTS "anon_update_businesses" ON businesses;
DROP POLICY IF EXISTS "anon_delete_businesses" ON businesses;

-- Revoke all privileges from anon
REVOKE ALL ON businesses FROM anon;

-- Grant only to authenticated
GRANT SELECT, INSERT, UPDATE, DELETE ON businesses TO authenticated;

-- Create membership-based policies
CREATE POLICY "select_own_business" ON businesses FOR SELECT
  TO authenticated USING (is_workspace_member(id));

CREATE POLICY "insert_own_business" ON businesses FOR INSERT
  TO authenticated WITH CHECK (is_workspace_member(id));

CREATE POLICY "update_own_business" ON businesses FOR UPDATE
  TO authenticated USING (is_workspace_member(id)) WITH CHECK (is_workspace_member(id));

CREATE POLICY "delete_own_business" ON businesses FOR DELETE
  TO authenticated USING (is_workspace_member(id));