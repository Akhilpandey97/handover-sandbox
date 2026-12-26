import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

async function GET({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const url = new URL(request.url);
  const projectId = url.searchParams.get("project_id");
  const status = url.searchParams.get("status");
  const limit = Math.min(Number(url.searchParams.get("limit") || 50), 200);

  let query = adminClient()
    .from("project_risks")
    .select(
      "id, project_id, title, description, category, severity, status, escalated, trigger_type, trigger_rule, assigned_to, mitigation_plan, mitigation_due_at, resolved_at, created_at, updated_at",
    )
    .eq("tenant_id", auth.tenantId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (projectId) query = query.eq("project_id", projectId);
  if (status) query = query.eq("status", status);

  const { data, error } = await query;
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ risks: data || [] });
}

async function POST({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const projectId = String(body.project_id || "");
  const title = String(body.title || "").trim();
  if (!projectId) return apiJson({ error: "project_id is required" }, 400);
  if (!title) return apiJson({ error: "title is required" }, 400);

  const validSeverities = ["low", "medium", "high", "critical"];
  const severity = validSeverities.includes(String(body.severity || ""))
    ? String(body.severity)
    : "medium";

  const validCategories = [
    "merchant_dependency",
    "external_dependency",
    "internal_dependency",
    "project_viability",
  ];
  const category = validCategories.includes(String(body.category || ""))
    ? String(body.category)
    : "merchant_dependency";

  const admin = adminClient();
  const { data: project } = await admin
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!project) return apiJson({ error: "Project not found" }, 404);

  const { data, error } = await admin
    .from("project_risks")
    .insert({
      project_id: projectId,
      title,
      description: body.description ? String(body.description) : null,
      category,
      severity,
      status: "open",
      trigger_type: "manual",
      mitigation_plan: body.mitigation_plan ? String(body.mitigation_plan) : null,
      mitigation_due_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      assigned_to: body.assigned_to ? String(body.assigned_to) : null,
      escalated: false,
      created_by: String(body.created_by || "API"),
      tenant_id: auth.tenantId,
    })
    .select("id, project_id, title, severity, category, status, created_at")
    .single();
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson(data, 201);
}

async function PATCH({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const riskId = String(body.risk_id || "").trim();
  if (!riskId) return apiJson({ error: "risk_id is required" }, 400);

  const admin = adminClient();
  const { data: risk } = await admin
    .from("project_risks")
    .select("id")
    .eq("id", riskId)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!risk) return apiJson({ error: "Risk not found" }, 404);

  const patch: Record<string, unknown> = {};
  const validStatuses = ["open", "mitigating", "resolved"];
  if (body.status && validStatuses.includes(String(body.status))) {
    patch.status = String(body.status);
    if (patch.status === "resolved") patch.resolved_at = new Date().toISOString();
  }
  const validSeverities = ["low", "medium", "high", "critical"];
  if (body.severity && validSeverities.includes(String(body.severity))) patch.severity = String(body.severity);
  if (body.mitigation_plan !== undefined) patch.mitigation_plan = body.mitigation_plan ? String(body.mitigation_plan) : null;
  if (body.description !== undefined) patch.description = body.description ? String(body.description) : null;
  if (body.assigned_to !== undefined) patch.assigned_to = body.assigned_to ? String(body.assigned_to) : null;

  if (Object.keys(patch).length === 0) return apiJson({ error: "No valid fields to update" }, 400);

  const { error } = await admin.from("project_risks").update(patch).eq("id", riskId);
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ id: riskId, updated: true });
}

export const Route = createFileRoute("/api/public/v1/risks")({
  server: {
    handlers: {
      GET,
      POST,
      PATCH,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
