import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findProject(tenantId: string, idOrExternal: string) {
  const admin = adminClient();
  const query = admin.from("projects").select("id, merchant_name, tenant_id").eq("tenant_id", tenantId);
  const { data } = UUID.test(idOrExternal)
    ? await query.eq("id", idOrExternal).maybeSingle()
    : await query.eq("external_id", idOrExternal).maybeSingle();
  return data as { id: string; merchant_name: string; tenant_id: string } | null;
}

async function GET({ request, params }: { request: Request; params: { id: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const project = await findProject(auth.tenantId, params.id);
  if (!project) return apiJson({ error: "Project not found" }, 404);

  const url = new URL(request.url);
  const limit = Math.min(Number(url.searchParams.get("limit") || 25), 100);

  const admin = adminClient();
  const { data } = await admin
    .from("project_emails")
    .select("id, subject, from_email, to_email, body_preview, received_at, created_at")
    .eq("project_id", project.id)
    .order("received_at", { ascending: false })
    .limit(limit);

  return apiJson({ emails: data || [] });
}

export const Route = createFileRoute("/api/public/v1/projects/$id/emails")({
  server: {
    handlers: {
      GET,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
