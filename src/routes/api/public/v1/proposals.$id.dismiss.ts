import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

async function POST({ request, params }: { request: Request; params: { id: string } }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  const admin = adminClient();
  const { data: proposal } = await admin
    .from("proposals_v" as any)
    .select("*")
    .eq("id", params.id)
    .eq("tenant_id", auth.tenantId)
    .eq("status", "open")
    .maybeSingle();

  if (!proposal) return apiJson({ error: "Proposal not found or already resolved" }, 404);

  const { error } = await admin.rpc("resolve_proposal" as any, {
    p_id: params.id,
    p_status: "dismissed",
    p_resolved_by: "api",
    p_execution_result: body.reason ? { dismiss_reason: String(body.reason) } : null,
  });

  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ id: params.id, status: "dismissed" });
}

export const Route = createFileRoute("/api/public/v1/proposals/$id/dismiss")({
  server: {
    handlers: {
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
