import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

async function POST({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const projectId = String(body.project_id || "").trim();
  const title = String(body.title || "").trim();
  const message = String(body.message || "").trim();
  const recipientEmail = String(body.recipient_email || "").trim();

  if (!projectId) return apiJson({ error: "project_id is required" }, 400);
  if (!title) return apiJson({ error: "title is required" }, 400);

  const admin = adminClient();

  const { data: project } = await admin
    .from("projects")
    .select("id, merchant_name, assigned_owner, tenant_id")
    .eq("id", projectId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!project) return apiJson({ error: "Project not found" }, 404);

  let recipientId: string | null = null;
  if (recipientEmail) {
    const { data: profile } = await admin
      .from("profiles")
      .select("id")
      .eq("tenant_id", auth.tenantId)
      .ilike("email", recipientEmail)
      .maybeSingle();
    recipientId = profile?.id ?? null;
  } else {
    recipientId = project.assigned_owner;
  }

  if (!recipientId) return apiJson({ error: "Could not resolve recipient" }, 400);

  const { error } = await admin.from("notifications").insert({
    tenant_id: auth.tenantId,
    user_id: recipientId,
    type: "mcp_notification",
    title,
    body: message || null,
    project_id: projectId,
    project_name: project.merchant_name,
    actor_name: "MCP Agent",
  });
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ success: true }, 201);
}

export const Route = createFileRoute("/api/public/v1/notifications")({
  server: {
    handlers: {
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
