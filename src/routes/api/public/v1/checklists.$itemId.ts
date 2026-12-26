import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";
import { dispatchWebhooks } from "@/lib/webhooks.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

async function GET({ request, params }: { request: Request; params: { itemId: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const admin = adminClient();
  const { data, error } = await admin
    .from("checklist_items")
    .select("*")
    .eq("id", params.itemId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (error) return apiJson({ error: error.message }, 500);
  if (!data) return apiJson({ error: "Not found" }, 404);

  const { data: tasks } = await admin
    .from("checklist_tasks")
    .select("id, title, completed, completed_at, assigned_to, due_date, sort_order")
    .eq("checklist_item_id", params.itemId)
    .eq("tenant_id", auth.tenantId)
    .order("sort_order");

  return apiJson({ item: data, tasks: tasks || [] });
}

async function PATCH({ request, params }: { request: Request; params: { itemId: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const admin = adminClient();
  const { data: existing } = await admin
    .from("checklist_items")
    .select("id, project_id")
    .eq("id", params.itemId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!existing) return apiJson({ error: "Not found" }, 404);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const patch: Record<string, unknown> = {};

  if (typeof body.completed === "boolean") {
    patch.completed = body.completed;
    patch.completed_at = body.completed ? new Date().toISOString() : null;
    patch.completed_by = body.completed_by ?? null;
  }
  if (typeof body.status === "string") patch.status = body.status;
  if (typeof body.due_date === "string" || body.due_date === null) patch.due_date = body.due_date;

  if (Object.keys(patch).length === 0) return apiJson({ error: "No valid fields to update" }, 400);

  const { error } = await admin
    .from("checklist_items")
    .update(patch)
    .eq("id", params.itemId);
  if (error) return apiJson({ error: error.message }, 500);

  const item = existing as { id: string; project_id: string };
  if (patch.completed === true) {
    void dispatchWebhooks(auth.tenantId, "checklist.completed", {
      checklist_item_id: item.id,
      project_id: item.project_id,
    });
  } else {
    void dispatchWebhooks(auth.tenantId, "checklist.updated", {
      checklist_item_id: item.id,
      project_id: item.project_id,
      fields_updated: Object.keys(patch),
    });
  }

  return apiJson({ id: params.itemId, updated: true });
}

export const Route = createFileRoute("/api/public/v1/checklists/$itemId")({
  server: {
    handlers: {
      GET,
      PATCH,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
