import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

async function GET({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const { data, error } = await adminClient()
    .from("teams")
    .select("id, name, slug, color, is_active, is_system, sort_order, created_at, updated_at")
    .eq("tenant_id", auth.tenantId)
    .order("sort_order");
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ teams: data || [] });
}

export const Route = createFileRoute("/api/public/v1/teams")({
  server: {
    handlers: {
      GET,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
