-- Allow tenant admins (and super admins) to create and revoke API keys

CREATE POLICY "Admins create tenant api keys"
  ON public.api_keys FOR INSERT TO authenticated
  WITH CHECK (
    (tenant_id = public.get_user_tenant_id(auth.uid()) AND public.is_tenant_admin(auth.uid()))
    OR public.is_super_admin(auth.uid())
  );

CREATE POLICY "Admins update tenant api keys"
  ON public.api_keys FOR UPDATE TO authenticated
  USING (
    (tenant_id = public.get_user_tenant_id(auth.uid()) AND public.is_tenant_admin(auth.uid()))
    OR public.is_super_admin(auth.uid())
  )
  WITH CHECK (
    (tenant_id = public.get_user_tenant_id(auth.uid()) AND public.is_tenant_admin(auth.uid()))
    OR public.is_super_admin(auth.uid())
  );
