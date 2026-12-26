import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

async function POST({ request }: { request: Request }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const checklistItemId = String(body.checklist_item_id || "");
  const title = String(body.title || "").trim();
  if (!checklistItemId) return apiJson({ error: "checklist_item_id is required" }, 400);
  if (!title) return apiJson({ error: "title is required" }, 400);

  const admin = adminClient();
  const { data: item } = await admin
    .from("checklist_items")
    .select("id, project_id")
    .eq("id", checklistItemId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!item) return apiJson({ error: "Checklist item not found" }, 404);
  const checklist = item as { id: string; project_id: string };

  const validStatuses = ["open", "in_progress", "done"];
  const status = validStatuses.includes(String(body.status || "")) ? String(body.status) : "open";

  const { data, error } = await admin
    .from("checklist_tasks")
    .insert({
      checklist_item_id: checklist.id,
      project_id: checklist.project_id,
      title,
      description: body.description ? String(body.description) : null,
      assigned_to: body.assigned_to ? String(body.assigned_to) : null,
      due_date: body.due_date ? String(body.due_date) : null,
      is_client_visible: body.is_client_visible === true,
      status,
      created_by: String(body.created_by || "API"),
      tenant_id: auth.tenantId,
    })
    .select("id, checklist_item_id, project_id, title, status, created_at")
    .single();
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson(data, 201);
}

export const Route = createFileRoute("/api/public/v1/tasks")({
  server: {
    handlers: {
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
