import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

async function GET({ request, params }: { request: Request; params: { taskId: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const { data, error } = await adminClient()
    .from("checklist_tasks")
    .select("*")
    .eq("id", params.taskId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (error) return apiJson({ error: error.message }, 500);
  if (!data) return apiJson({ error: "Task not found" }, 404);

  return apiJson({ task: data });
}

async function PATCH({ request, params }: { request: Request; params: { taskId: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const admin = adminClient();
  const { data: existing } = await admin
    .from("checklist_tasks")
    .select("id, checklist_item_id")
    .eq("id", params.taskId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!existing) return apiJson({ error: "Task not found" }, 404);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const patch: Record<string, unknown> = {};

  const validStatuses = ["open", "in_progress", "done"];
  if (typeof body.status === "string" && validStatuses.includes(body.status)) patch.status = body.status;
  if (typeof body.title === "string") patch.title = body.title;
  if (typeof body.description === "string" || body.description === null) patch.description = body.description;
  if (typeof body.assigned_to === "string" || body.assigned_to === null) patch.assigned_to = body.assigned_to;
  if (typeof body.due_date === "string" || body.due_date === null) patch.due_date = body.due_date;
  if (typeof body.is_client_visible === "boolean") patch.is_client_visible = body.is_client_visible;

  if (Object.keys(patch).length === 0) return apiJson({ error: "No valid fields to update" }, 400);

  const { error } = await admin
    .from("checklist_tasks")
    .update(patch)
    .eq("id", params.taskId);
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ id: params.taskId, updated: true });
}

async function DELETE({ request, params }: { request: Request; params: { taskId: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const admin = adminClient();
  const { data: existing } = await admin
    .from("checklist_tasks")
    .select("id")
    .eq("id", params.taskId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!existing) return apiJson({ error: "Task not found" }, 404);

  const { error } = await admin
    .from("checklist_tasks")
    .delete()
    .eq("id", params.taskId);
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ id: params.taskId, deleted: true });
}

export const Route = createFileRoute("/api/public/v1/tasks/$taskId")({
  server: {
    handlers: {
      GET,
      PATCH,
      DELETE,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
