import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

async function GET({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const url = new URL(request.url);
  const projectId = url.searchParams.get("project_id");
  const status = url.searchParams.get("status");
  const limit = Math.min(Number(url.searchParams.get("limit") || 50), 200);

  let query = adminClient()
    .from("project_risks")
    .select(
      "id, project_id, title, description, category, severity, status, escalated, trigger_type, trigger_rule, assigned_to, mitigation_plan, mitigation_due_at, resolved_at, created_at, updated_at",
    )
    .eq("tenant_id", auth.tenantId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (projectId) query = query.eq("project_id", projectId);
  if (status) query = query.eq("status", status);

  const { data, error } = await query;
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ risks: data || [] });
}

export const Route = createFileRoute("/api/public/v1/risks")({
  server: {
    handlers: {
      GET,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
