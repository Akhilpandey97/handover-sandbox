import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

async function GET({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const url = new URL(request.url);
  const projectId = url.searchParams.get("project_id");
  if (!projectId) return apiJson({ error: "project_id is required" }, 400);

  const admin = adminClient();
  const { data: project } = await admin
    .from("projects")
    .select("id")
    .eq("tenant_id", auth.tenantId)
    .eq("id", projectId)
    .maybeSingle();
  if (!project) return apiJson({ error: "Project not found" }, 404);

  const { data, error } = await admin
    .from("checklist_items")
    .select(
      "id, title, completed, completed_at, completed_by, status, stage, owner_team, due_date, sort_order, is_task, current_responsibility, sla_days, created_at",
    )
    .eq("project_id", projectId)
    .eq("tenant_id", auth.tenantId)
    .order("sort_order", { ascending: true });
  if (error) return apiJson({ error: error.message }, 500);

  const items = (data || []) as Array<Record<string, unknown>>;
  const completed = items.filter((i) => i.completed).length;

  return apiJson({
    project_id: projectId,
    total: items.length,
    completed,
    items,
  });
}

export const Route = createFileRoute("/api/public/v1/checklists")({
  server: {
    handlers: {
      GET,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
