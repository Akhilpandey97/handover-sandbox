import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

async function POST({ request, params }: { request: Request; params: { id: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const admin = adminClient();
  const { data: project } = await admin
    .from("projects")
    .select("id, merchant_name, current_owner_team, current_stage")
    .eq("id", params.id)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();
  if (!project) return apiJson({ error: "Project not found" }, 404);
  const p = project as {
    id: string;
    merchant_name: string;
    current_owner_team: string;
    current_stage: string;
  };

  const { data: teams } = await admin
    .from("teams")
    .select("slug, name")
    .eq("tenant_id", auth.tenantId)
    .order("sort_order");
  const slugs = (teams || []).map((t: any) => t.slug as string);
  const teamNames = Object.fromEntries((teams || []).map((t: any) => [t.slug, t.name]));
  const idx = slugs.indexOf(p.current_owner_team);
  if (idx === -1 || idx >= slugs.length - 1) {
    return apiJson({
      error: `Project is with ${teamNames[p.current_owner_team] || p.current_owner_team}, which has no next team`,
    }, 400);
  }
  const nextTeam = slugs[idx + 1];

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  const { error: updateErr } = await admin
    .from("projects")
    .update({
      current_owner_team: nextTeam,
      current_stage: nextTeam,
      pending_acceptance: true,
      assigned_owner: body.assignee_id ? String(body.assignee_id) : null,
    })
    .eq("id", p.id);
  if (updateErr) return apiJson({ error: updateErr.message }, 500);

  await admin.from("transfer_history").insert({
    project_id: p.id,
    from_team: p.current_owner_team,
    to_team: nextTeam,
    transferred_by: String(body.transferred_by || "API"),
    notes: body.notes ? String(body.notes) : null,
    tenant_id: auth.tenantId,
  });

  return apiJson({
    id: p.id,
    merchant_name: p.merchant_name,
    from_team: teamNames[p.current_owner_team] || p.current_owner_team,
    to_team: teamNames[nextTeam] || nextTeam,
    pending_acceptance: true,
  });
}

export const Route = createFileRoute("/api/public/v1/projects/$id/transfer")({
  server: {
    handlers: {
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
