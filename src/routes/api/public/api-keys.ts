import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { userCaller } from "@/lib/api-auth.server";
import { apiCors, apiJson, generateApiKey, sha256Hex } from "@/lib/api-keys.server";

// SERVICE-ROLE: converted — prefers user-scoped client, adminClient() fallback for cron callers only

async function authorize(req: Request) {
  const caller = await userCaller(req);
  if (!caller) return { error: apiJson({ error: "Unauthorized" }, 401) };
  if (!caller.tenantId) return { error: apiJson({ error: "No workspace for this user" }, 403) };

  // api_keys management is restricted to super_admin and admin (not manager).
  const isAdmin = caller.roles.some((r) => ["super_admin", "admin"].includes(r));
  if (!isAdmin) return { error: apiJson({ error: "Admins only" }, 403) };

  // User-scoped client for RLS; falls back to admin if publishable key is unavailable.
  const sb = caller.supabase ?? adminClient();
  return { sb, tenantId: caller.tenantId, userId: caller.userId! };
}

async function handler({ request }: { request: Request }): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { headers: apiCors });

  const auth = await authorize(request);
  if (auth.error) return auth.error;
  const { sb, tenantId } = auth as Exclude<typeof auth, { error: Response }>;

  try {
    if (request.method === "GET") {
      const { data, error } = await sb
        .from("api_keys")
        .select("id, name, key_prefix, last_used_at, revoked_at, created_at")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return apiJson({ keys: data || [] });
    }

    if (request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as {
        name?: string;
        id?: string;
        action?: string;
      };

      if (body.action === "revoke") {
        if (!body.id) return apiJson({ error: "id is required" }, 400);
        const { error } = await sb
          .from("api_keys")
          .update({ revoked_at: new Date().toISOString() })
          .eq("id", body.id)
          .eq("tenant_id", tenantId);
        if (error) throw error;
        return apiJson({ revoked: true });
      }

      const name = (body.name || "").trim();
      if (!name) return apiJson({ error: "name is required" }, 400);

      const key = generateApiKey();
      const { data, error } = await sb
        .from("api_keys")
        .insert({
          tenant_id: tenantId,
          name,
          key_prefix: key.slice(0, 16),
          key_hash: await sha256Hex(key),
          created_by: auth.userId,
        })
        .select("id, name, key_prefix, created_at")
        .single();
      if (error) throw error;

      // The full key is returned exactly once.
      return apiJson({ ...data, key });
    }

    return apiJson({ error: "Method not allowed" }, 405);
  } catch (err) {
    return apiJson({ error: (err as Error).message }, 500);
  }
}

export const Route = createFileRoute("/api/public/api-keys")({
  server: { handlers: { GET: handler, POST: handler, OPTIONS: handler } },
});
