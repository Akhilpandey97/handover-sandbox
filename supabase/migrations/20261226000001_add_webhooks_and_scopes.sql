-- Webhooks table: tenants register HTTPS endpoints to receive events
CREATE TABLE IF NOT EXISTS public.webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  url text NOT NULL,
  secret text,
  events text[] NOT NULL DEFAULT '{*}',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.webhooks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Tenant isolation for webhooks"
  ON public.webhooks
  FOR ALL
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));

CREATE INDEX idx_webhooks_tenant_active ON public.webhooks (tenant_id, active);

-- Webhook delivery log for debugging
CREATE TABLE IF NOT EXISTS public.webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id uuid NOT NULL REFERENCES public.webhooks(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  event text NOT NULL,
  status_code integer,
  error text,
  duration_ms integer,
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Tenant isolation for webhook_deliveries"
  ON public.webhook_deliveries
  FOR ALL
  USING (tenant_id = public.get_user_tenant_id(auth.uid()));

CREATE INDEX idx_webhook_deliveries_webhook ON public.webhook_deliveries (webhook_id, created_at DESC);

-- Add scopes column to api_keys (null = full access for backward compat)
ALTER TABLE public.api_keys ADD COLUMN IF NOT EXISTS scopes text[] DEFAULT NULL;

COMMENT ON COLUMN public.api_keys.scopes IS 'API key permission scopes: read, write, webhooks, * (null = full access)';
COMMENT ON TABLE public.webhooks IS 'Outbound webhook registrations per tenant';
COMMENT ON TABLE public.webhook_deliveries IS 'Delivery log for webhook dispatches';
