-- Super-admin-only function to list users in any tenant (bypasses RLS).
CREATE OR REPLACE FUNCTION public.tenant_users(_tenant_id uuid)
RETURNS TABLE(id uuid, name text, email text, team text, last_login timestamptz, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only a super admin can list workspace users';
  END IF;
  RETURN QUERY
  SELECT p.id, p.name, p.email, p.team, p.last_login, p.created_at
  FROM public.profiles p
  WHERE p.tenant_id = _tenant_id
  ORDER BY p.name;
END $$;

REVOKE ALL ON FUNCTION public.tenant_users(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_users(uuid) TO authenticated;
