import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

async function GET({ request, params }: { request: Request; params: { itemId: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const admin = adminClient();
  const { data: item } = await admin
    .from("checklist_items")
    .select("id")
    .eq("id", params.itemId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!item) return apiJson({ error: "Checklist item not found" }, 404);

  const { data, error } = await admin
    .from("checklist_comments")
    .select("id, user_name, comment, created_at")
    .eq("checklist_item_id", params.itemId)
    .eq("tenant_id", auth.tenantId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ comments: data || [] });
}

async function POST({ request, params }: { request: Request; params: { itemId: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const admin = adminClient();
  const { data: item } = await admin
    .from("checklist_items")
    .select("id, project_id")
    .eq("id", params.itemId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!item) return apiJson({ error: "Checklist item not found" }, 404);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const comment = String(body.comment || "").trim();
  const userName = String(body.user_name || "API").trim();
  if (!comment) return apiJson({ error: "comment is required" }, 400);

  const { data, error } = await admin
    .from("checklist_comments")
    .insert({
      checklist_item_id: params.itemId,
      comment,
      user_name: userName,
      tenant_id: auth.tenantId,
    })
    .select("id, user_name, comment, created_at")
    .single();
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson(data, 201);
}

export const Route = createFileRoute("/api/public/v1/checklists/$itemId/comments")({
  server: {
    handlers: {
      GET,
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
