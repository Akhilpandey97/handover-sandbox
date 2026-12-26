import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";
import {
  applyCustomFields,
  logApiActivity,
  projectInputSchema,
  resolveOwner,
  slugMid,
  toProjectRow,
} from "@/lib/crm-projects.server";
import { publicAppUrl } from "@/lib/public-url.server";
import { kickWorkflows } from "@/lib/workflows.server";
import { dispatchWebhooks } from "@/lib/webhooks.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

const baseUrl = (req: Request) => publicAppUrl(req);

async function GET({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const url = new URL(request.url);
  const updatedSince = url.searchParams.get("updated_since");
  const limit = Math.min(Number(url.searchParams.get("limit") || 100), 500);
  const includeArchived = url.searchParams.get("archived") === "true";
  const stateFilter = url.searchParams.get("state");

  let query = adminClient()
    .from("projects")
    .select(
      "id, merchant_name, mid, external_id, project_state, go_live_percent, arr, kick_off_date, expected_go_live_date, go_live_date, archived, updated_at",
    )
    .eq("tenant_id", auth.tenantId)
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (!includeArchived) query = query.or("archived.is.null,archived.eq.false");
  if (stateFilter) query = query.eq("project_state", stateFilter);
  if (updatedSince) query = query.gte("updated_at", updatedSince);

  const { data, error } = await query;
  if (error) return apiJson({ error: error.message }, 500);
  return apiJson({ projects: data || [] });
}

async function POST({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const parsed = projectInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiJson(
      {
        error: "Validation failed",
        fields: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
      400,
    );
  }
  const input = parsed.data;
  const admin = adminClient();
  const ownerId = await resolveOwner(auth.tenantId, input.owner_email);

  // Idempotency on external_id
  if (input.external_id) {
    const { data: existing } = await admin
      .from("projects")
      .select("id")
      .eq("tenant_id", auth.tenantId)
      .eq("external_id", input.external_id)
      .maybeSingle();
    const found = existing as { id: string } | null;
    if (found) {
      const { error } = await admin
        .from("projects")
        .update(toProjectRow(input, ownerId))
        .eq("id", found.id);
      if (error) return apiJson({ error: error.message }, 500);
      await applyCustomFields(auth.tenantId, found.id, input.custom_fields);
      await kickWorkflows(request, auth.tenantId);
      await logApiActivity(auth.tenantId, `CRM updated project ${input.merchant_name}`, {
        project_id: found.id,
        external_id: input.external_id,
      });
      void dispatchWebhooks(auth.tenantId, "project.updated", {
        project_id: found.id,
        merchant_name: input.merchant_name,
        external_id: input.external_id,
      });
      return apiJson({
        id: found.id,
        merchant_name: input.merchant_name,
        external_id: input.external_id,
        project_url: `${baseUrl(request)}/projects/${found.id}`,
        created: false,
      });
    }
  }

  if (!input.allow_duplicate) {
    const { data: dupe } = await admin
      .from("projects")
      .select("id, external_id")
      .eq("tenant_id", auth.tenantId)
      .ilike("merchant_name", input.merchant_name)
      .maybeSingle();
    if (dupe) {
      return apiJson(
        {
          error: "A project with this merchant_name already exists",
          project_id: (dupe as { id: string }).id,
        },
        409,
      );
    }
  }

  // Resolve the first pipeline team for new projects
  const { data: pipelineTeams } = await admin
    .from("teams")
    .select("slug")
    .eq("tenant_id", auth.tenantId)
    .order("sort_order")
    .limit(1);
  const firstTeam = (pipelineTeams as { slug: string }[] | null)?.[0]?.slug || "mint";

  const row = {
    ...toProjectRow(input, ownerId),
    tenant_id: auth.tenantId,
    mid: input.mid || slugMid(input.merchant_name),
    kick_off_date: input.kick_off_date || new Date().toISOString().slice(0, 10),
    project_state: "not_started",
    current_stage: firstTeam,
    current_owner_team: firstTeam,
  };

  const { data: created, error } = await admin
    .from("projects")
    .insert(row)
    .select("id, mid")
    .single();
  if (error) return apiJson({ error: error.message }, 500);
  const project = created as { id: string; mid: string };

  await applyCustomFields(auth.tenantId, project.id, input.custom_fields);

  // Rules on "Project created" run now, as they would for a project made in the app.
  await kickWorkflows(request, auth.tenantId);

  const { count } = await admin
    .from("checklist_items")
    .select("id", { count: "exact", head: true })
    .eq("project_id", project.id);

  await logApiActivity(auth.tenantId, `CRM created project ${input.merchant_name}`, {
    project_id: project.id,
    external_id: input.external_id ?? null,
  });

  void dispatchWebhooks(auth.tenantId, "project.created", {
    project_id: project.id,
    merchant_name: input.merchant_name,
    mid: project.mid,
    external_id: input.external_id ?? null,
  });

  return apiJson(
    {
      id: project.id,
      merchant_name: input.merchant_name,
      mid: project.mid,
      external_id: input.external_id ?? null,
      project_url: `${baseUrl(request)}/projects/${project.id}`,
      checklist_items_created: count ?? 0,
      created: true,
    },
    201,
  );
}

export const Route = createFileRoute("/api/public/v1/projects")({
  server: {
    handlers: {
      GET,
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
