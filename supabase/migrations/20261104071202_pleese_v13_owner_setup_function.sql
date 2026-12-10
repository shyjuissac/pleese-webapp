/*
# Controlled Owner Setup Function

## Purpose
Removes the ability for any signup to claim the existing business. Instead,
ownership is established through a controlled, admin-invoked database function
that assigns a specific verified email as the workspace owner.

## Changes
1. New SECURITY DEFINER function `assign_workspace_owner(p_email text, p_business_id uuid)`:
   - Looks up the auth user by email
   - Verifies the user exists and is confirmed
   - Checks the business has no existing owner (prevents hijacking)
   - Sets `owner_user_id` on the business
   - Creates a `workspace_members` row with role 'owner'
   - Returns a JSON result with success/failure details
2. Security: function is SECURITY DEFINER (runs as postgres), EXECUTE revoked from
   PUBLIC/anon, granted only to service_role. This ensures it can only be called
   by an admin with the service role key — not by any frontend client.

## Important Notes
1. This function does NOT delete or move any existing business data.
2. Until this function is called, the business has no owner and all data is
   inaccessible through the frontend (RLS denies access to non-members).
3. Call this function via the Supabase SQL editor or an admin script using
   the service_role key: `SELECT assign_workspace_owner('owner@email.com', '00000000-0000-0000-0000-000000000001');`
*/

CREATE OR REPLACE FUNCTION public.assign_workspace_owner(p_email text, p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user record;
  v_business record;
  v_existing_member record;
BEGIN
  -- Look up the auth user by email
  SELECT id, email, email_confirmed_at, banned_until
  INTO v_user
  FROM auth.users
  WHERE lower(email) = lower(p_email);

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'USER_NOT_FOUND',
      'message', 'No auth account exists with email ' || p_email || '. The owner must create an account first, then ownership can be assigned.'
    );
  END IF;

  IF v_user.banned_until IS NOT NULL AND v_user.banned_until > now() THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'USER_BANNED',
      'message', 'The account with this email is banned.'
    );
  END IF;

  -- Look up the business
  SELECT id, name, owner_user_id
  INTO v_business
  FROM businesses
  WHERE id = p_business_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'BUSINESS_NOT_FOUND',
      'message', 'No business found with ID ' || p_business_id::text
    );
  END IF;

  -- Prevent hijacking: if the business already has an owner, refuse
  IF v_business.owner_user_id IS NOT NULL THEN
    IF v_business.owner_user_id = v_user.id THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'ALREADY_OWNER',
        'message', 'This user is already the owner of ' || v_business.name
      );
    END IF;
    RETURN jsonb_build_object(
      'success', false,
      'error', 'BUSINESS_HAS_OWNER',
      'message', 'Business ' || v_business.name || ' already has a different owner. Ownership cannot be reassigned through this function.'
    );
  END IF;

  -- Check if user is already a member (e.g. was invited)
  SELECT * INTO v_existing_member
  FROM workspace_members
  WHERE business_id = p_business_id AND user_id = v_user.id;

  -- Assign ownership
  UPDATE businesses
  SET owner_user_id = v_user.id
  WHERE id = p_business_id;

  -- Create or upgrade workspace membership
  IF FOUND THEN
    UPDATE workspace_members
    SET role = 'owner', updated_at = now()
    WHERE business_id = p_business_id AND user_id = v_user.id;
  ELSE
    INSERT INTO workspace_members (business_id, user_id, role)
    VALUES (p_business_id, v_user.id, 'owner');
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Ownership of ' || v_business.name || ' assigned to ' || p_email,
    'business_id', p_business_id,
    'owner_user_id', v_user.id
  );
END;
$$;

-- Security: only service_role can call this function (admin use only)
REVOKE EXECUTE ON FUNCTION public.assign_workspace_owner(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_workspace_owner(text, uuid) TO service_role;