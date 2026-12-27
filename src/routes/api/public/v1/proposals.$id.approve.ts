import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

async function POST({ request, params }: { request: Request; params: { id: string } }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const admin = adminClient();
  const { data: proposal } = await admin
    .from("buddy_proposals" as any)
    .select("*")
    .eq("id", params.id)
    .eq("tenant_id", auth.tenantId)
    .eq("status", "open")
    .maybeSingle();

  if (!proposal) return apiJson({ error: "Proposal not found or already resolved" }, 404);

  const { error } = await admin
    .from("buddy_proposals" as any)
    .update({
      status: "applied",
      resolved_by: "api",
      resolved_at: new Date().toISOString(),
    } as any)
    .eq("id", params.id);

  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ id: params.id, status: "applied" });
}

export const Route = createFileRoute("/api/public/v1/proposals/$id/approve")({
  server: {
    handlers: {
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
