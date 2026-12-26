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
  const resource = url.searchParams.get("resource") || "chat";

  const admin = adminClient();

  if (resource === "chat") {
    const { data } = await admin
      .from("project_comment_logs")
      .select("id, author_name, author_type, field_name, content, created_at")
      .eq("project_id", project.id)
      .in("author_type", ["merchant", "internal"])
      .order("created_at", { ascending: true })
      .limit(200);
    return apiJson({ messages: data || [] });
  }

  if (resource === "uploads") {
    const { data } = await admin
      .from("merchant_portal_uploads")
      .select("id, file_name, file_url, upload_type, created_at")
      .eq("project_id", project.id)
      .order("created_at", { ascending: false });
    return apiJson({ uploads: data || [] });
  }

  return apiJson({ error: "Unknown resource. Use ?resource=chat or ?resource=uploads" }, 400);
}

async function POST({ request, params }: { request: Request; params: { id: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const project = await findProject(auth.tenantId, params.id);
  if (!project) return apiJson({ error: "Project not found" }, 404);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || "").trim();
  const admin = adminClient();

  if (action === "send_chat") {
    const content = String(body.message || "").trim();
    const authorName = String(body.author_name || "API").trim();
    if (!content) return apiJson({ error: "message is required" }, 400);

    const { error } = await admin.from("project_comment_logs").insert({
      project_id: project.id,
      author_name: authorName,
      author_type: "internal",
      field_name: "Portal Chat",
      content,
      tenant_id: auth.tenantId,
    });
    if (error) return apiJson({ error: error.message }, 500);
    return apiJson({ success: true }, 201);
  }

  if (action === "sign_off") {
    const signerName = String(body.signer_name || "").trim();
    if (!signerName) return apiJson({ error: "signer_name is required" }, 400);
    const signerEmail = String(body.signer_email || "").trim();

    const { error } = await admin.from("activity_logs").insert({
      tenant_id: auth.tenantId,
      user_name: signerName,
      action_type: "document_sign_off",
      category: "portal",
      description: `SOW signed by ${signerName}${signerEmail ? ` (${signerEmail})` : ""}`,
      entity_type: "project",
      entity_id: project.id,
      metadata: { signer_name: signerName, signer_email: signerEmail },
      status: "success",
    });
    if (error) return apiJson({ error: error.message }, 500);
    return apiJson({ success: true }, 201);
  }

  return apiJson({ error: "Unknown action. Use send_chat or sign_off" }, 400);
}

export const Route = createFileRoute("/api/public/v1/projects/$id/portal")({
  server: {
    handlers: {
      GET,
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
