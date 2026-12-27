import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

async function GET({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "open";
  const projectId = url.searchParams.get("project_id");
  const limit = Math.min(Number(url.searchParams.get("limit") || 50), 100);

  let query = adminClient()
    .from("buddy_proposals" as any)
    .select("*")
    .eq("tenant_id", auth.tenantId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (status !== "all") query = query.eq("status", status);
  if (projectId) query = query.eq("project_id", projectId);

  const { data, error } = await query;
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ proposals: data || [] });
}

export const Route = createFileRoute("/api/public/v1/proposals")({
  server: {
    handlers: {
      GET,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
