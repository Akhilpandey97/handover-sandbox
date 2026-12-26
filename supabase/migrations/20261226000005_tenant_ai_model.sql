-- Per-tenant AI model selection
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS ai_model text;
-- null = use server default (BUDDY_MODEL env var, currently claude-opus-5)
