import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

async function POST({ request, params }: { request: Request; params: { id: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const admin = adminClient();
  const { data: project } = await admin
    .from("projects")
    .select("id, merchant_name, archived")
    .eq("id", params.id)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!project) return apiJson({ error: "Project not found" }, 404);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const archive = body.archive !== false;

  const { error } = await admin
    .from("projects")
    .update({
      archived: archive,
      archived_at: archive ? new Date().toISOString() : null,
    })
    .eq("id", params.id);
  if (error) return apiJson({ error: error.message }, 500);

  const p = project as { id: string; merchant_name: string };
  return apiJson({
    id: p.id,
    merchant_name: p.merchant_name,
    archived: archive,
  });
}

export const Route = createFileRoute("/api/public/v1/projects/$id/archive")({
  server: {
    handlers: {
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
