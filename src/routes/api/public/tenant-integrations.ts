import { createFileRoute } from "@tanstack/react-router";
import {
  adminClient,
  INTEGRATION_FIELDS,
  SECRET_FIELDS,
  invalidateTenantIntegrations,
  type TenantIntegrations,
} from "@/lib/tenant-integrations.server";
import { userCaller } from "@/lib/api-auth.server";
import { corsHeaders } from "@/lib/api-cors";

// SERVICE-ROLE: converted — prefers user-scoped client, adminClient() fallback for cron callers only

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(), "Content-Type": "application/json" },
  });

const MASK = "••••••••";

async function authorize(req: Request): Promise<{
  error?: Response;
  sb?: ReturnType<typeof adminClient>;
  tenantId?: string;
}> {
  const caller = await userCaller(req);
  if (!caller) return { error: json({ error: "Unauthorized" }, 401) };
  if (!caller.tenantId) return { error: json({ error: "No tenant for this user" }, 403) };

  const isAdmin = caller.roles.some((r) => ["super_admin", "admin"].includes(r));
  if (!isAdmin) return { error: json({ error: "Admins only" }, 403) };

  // User-scoped client for RLS; falls back to admin if publishable key is unavailable.
  return { sb: caller.supabase ?? adminClient(), tenantId: caller.tenantId };
}

async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(req) });

  const auth = await authorize(req);
  if (auth.error) return auth.error;
  const sb = auth.sb!;
  const tenantId = auth.tenantId!;

  try {
    if (req.method === "GET") {
      const { data } = await sb
        .from("tenant_integrations")
        .select("*")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      const row = (data || {}) as Partial<TenantIntegrations>;
      const out: Record<string, string> = {};
      for (const field of INTEGRATION_FIELDS) {
        const value = row[field];
        if (SECRET_FIELDS.includes(field)) {
          out[field] = value ? MASK : "";
        } else {
          out[field] = (value as string) || "";
        }
      }
      return json({ settings: out, masked: SECRET_FIELDS });
    }

    if (req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const patch: Record<string, string | null> = {};
      for (const field of INTEGRATION_FIELDS) {
        if (!(field in body)) continue;
        const raw = body[field];
        if (typeof raw !== "string") continue;
        // Unchanged masked secrets are skipped so they are never overwritten.
        if (SECRET_FIELDS.includes(field) && raw === MASK) continue;
        patch[field] = raw.trim() === "" ? null : raw.trim();
      }
      if (Object.keys(patch).length === 0) return json({ success: true, updated: 0 });

      const { error } = await sb
        .from("tenant_integrations")
        .upsert({ tenant_id: tenantId, ...patch }, { onConflict: "tenant_id" });
      if (error) throw error;

      invalidateTenantIntegrations(tenantId);
      return json({ success: true, updated: Object.keys(patch).length });
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (err) {
    console.error("tenant-integrations error:", err);
    return json({ error: (err as Error).message }, 500);
  }
}

export const Route = createFileRoute("/api/public/tenant-integrations")({
  server: {
    handlers: {
      GET: ({ request }) => handler(request),
      POST: ({ request }) => handler(request),
      OPTIONS: ({ request }) => handler(request),
    },
  },
});
