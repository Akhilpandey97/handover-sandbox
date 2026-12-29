import { createClient } from "@supabase/supabase-js";

function admin() {
  return createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const currentMonth = () => {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/**
 * Record token usage after an AI call.
 * Fire-and-forget — never blocks or throws to the caller.
 */
export function recordUsage(tenantId: string, inputTokens: number, outputTokens: number) {
  admin()
    .rpc("increment_ai_usage", {
      _tenant_id: tenantId,
      _month: currentMonth(),
      _input_tokens: inputTokens,
      _output_tokens: outputTokens,
    })
    .then(({ error }) => {
      if (error) console.error("[ai-usage] record failed:", error.message);
    });
}

/**
 * Check whether the tenant can make another AI call.
 * Returns { allowed: true } or { allowed: false, reason }.
 */
export async function checkAiLimit(tenantId: string): Promise<{ allowed: boolean; reason?: string }> {
  const { data, error } = await admin().rpc("check_ai_limit", { _tenant_id: tenantId });
  if (error) {
    console.error("[ai-usage] limit check failed:", error.message);
    return { allowed: true };
  }
  const remaining = Number(data);
  if (remaining === -1) return { allowed: true };
  if (remaining <= 0) return { allowed: false, reason: "Monthly AI token limit reached for this workspace. Contact your administrator." };
  return { allowed: true };
}

/**
 * Check whether a product is enabled for the tenant.
 * Products: "buddy", "customer_portal"
 */
export async function isProductEnabled(tenantId: string, product: string): Promise<boolean> {
  const { data, error } = await admin()
    .from("tenants")
    .select("enabled_products")
    .eq("id", tenantId)
    .single();
  if (error || !data) return true;
  const products = data.enabled_products as Record<string, boolean> | null;
  if (!products) return true;
  return products[product] !== false;
}

export const ALLOWED_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", tier: "flagship" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", tier: "balanced" },
  { id: "claude-haiku-4-5-20251001", label: "Claude Haiku 4.5", tier: "fast" },
] as const;

const ALLOWED_MODEL_IDS: Set<string> = new Set(ALLOWED_MODELS.map((m) => m.id));

/**
 * Returns the AI model configured for this tenant, or null for the server default.
 */
export async function getTenantAiModel(tenantId: string): Promise<string | null> {
  const { data, error } = await admin()
    .from("tenants")
    .select("ai_model")
    .eq("id", tenantId)
    .single();
  if (error || !data) return null;
  const model = (data as { ai_model?: string | null }).ai_model;
  if (!model || !ALLOWED_MODEL_IDS.has(model)) return null;
  return model;
}
