/*
# Fix assign_workspace_owner function

## Problem
The original function used FOUND after a SELECT INTO, but the logic was
inverted — if the SELECT found no existing member, FOUND was false, and
the code went to the INSERT path, but the IF FOUND check was checking
whether the SELECT found a row, not whether the INSERT succeeded.
The INSERT itself was inside an ELSE that never executed correctly.

## Fix
Use an explicit boolean flag instead of relying on FOUND.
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
  v_has_member boolean := false;
BEGIN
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
      'message', 'Business ' || v_business.name || ' already has a different owner.'
    );
  END IF;

  -- Check if user is already a member
  SELECT * INTO v_existing_member
  FROM workspace_members
  WHERE business_id = p_business_id AND user_id = v_user.id;

  v_has_member := FOUND;

  -- Assign ownership
  UPDATE businesses
  SET owner_user_id = v_user.id
  WHERE id = p_business_id;

  -- Create or upgrade workspace membership
  IF v_has_member THEN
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

REVOKE EXECUTE ON FUNCTION public.assign_workspace_owner(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_workspace_owner(text, uuid) TO service_role;