-- Tenant-level AI usage limits and product toggles
-- ───────────────────────────────────────────────────

-- 1. Add columns to tenants
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS ai_monthly_limit integer,          -- null = unlimited
  ADD COLUMN IF NOT EXISTS enabled_products jsonb DEFAULT '{"buddy": true, "customer_portal": true}'::jsonb;

-- 2. AI usage tracking table
CREATE TABLE IF NOT EXISTS public.ai_usage (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  month text NOT NULL,                    -- '2026-12' format
  input_tokens bigint DEFAULT 0 NOT NULL,
  output_tokens bigint DEFAULT 0 NOT NULL,
  request_count integer DEFAULT 0 NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL,
  UNIQUE (tenant_id, month)
);

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Super admins manage ai_usage"
  ON public.ai_usage
  USING (public.is_super_admin(public.uid()));

CREATE POLICY "Tenant admins read own ai_usage"
  ON public.ai_usage FOR SELECT
  USING (tenant_id = public.get_user_tenant_id(public.uid()));

-- 3. Atomic increment function (called from app after each AI call)
CREATE OR REPLACE FUNCTION public.increment_ai_usage(
  _tenant_id uuid,
  _month text,
  _input_tokens bigint,
  _output_tokens bigint
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO ai_usage (tenant_id, month, input_tokens, output_tokens, request_count, updated_at)
  VALUES (_tenant_id, _month, _input_tokens, _output_tokens, 1, now())
  ON CONFLICT (tenant_id, month)
  DO UPDATE SET
    input_tokens  = ai_usage.input_tokens  + EXCLUDED.input_tokens,
    output_tokens = ai_usage.output_tokens + EXCLUDED.output_tokens,
    request_count = ai_usage.request_count + 1,
    updated_at    = now();
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_ai_usage(uuid, text, bigint, bigint) TO authenticated;

-- 4. Check whether tenant is within limit (returns remaining tokens, -1 = unlimited)
CREATE OR REPLACE FUNCTION public.check_ai_limit(_tenant_id uuid)
RETURNS bigint
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _limit integer;
  _used bigint;
  _month text;
BEGIN
  SELECT ai_monthly_limit INTO _limit FROM tenants WHERE id = _tenant_id;
  IF _limit IS NULL THEN RETURN -1; END IF;

  _month := to_char(now(), 'YYYY-MM');
  SELECT COALESCE(input_tokens + output_tokens, 0) INTO _used
    FROM ai_usage WHERE tenant_id = _tenant_id AND month = _month;

  RETURN GREATEST(_limit - COALESCE(_used, 0), 0);
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_ai_limit(uuid) TO authenticated;
