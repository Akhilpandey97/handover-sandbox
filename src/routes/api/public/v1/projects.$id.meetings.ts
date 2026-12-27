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

  const admin = adminClient();
  const { data } = await admin
    .from("checklist_meetings")
    .select("id, title, agenda, provider, join_url, scheduled_at, duration_minutes, attendees, status, created_at")
    .eq("project_id", project.id)
    .order("scheduled_at", { ascending: false })
    .limit(50);

  return apiJson({ meetings: data || [] });
}

async function POST({ request, params }: { request: Request; params: { id: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const project = await findProject(auth.tenantId, params.id);
  if (!project) return apiJson({ error: "Project not found" }, 404);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const title = String(body.title || `Meeting - ${project.merchant_name}`).trim();
  const scheduledAt = String(body.scheduled_at || "").trim();
  const durationMinutes = Number(body.duration_minutes) || 30;
  const joinUrl = String(body.meeting_link || body.join_url || "").trim();
  const provider = String(body.provider || "google_meet").trim();
  const checklistItemId = String(body.checklist_item_id || "").trim();

  if (!scheduledAt) return apiJson({ error: "scheduled_at (ISO datetime) is required" }, 400);

  const admin = adminClient();

  let itemId = checklistItemId;
  if (!itemId) {
    const { data: firstItem } = await admin
      .from("checklist_items")
      .select("id")
      .eq("project_id", project.id)
      .order("phase_order", { ascending: true })
      .limit(1)
      .maybeSingle();
    itemId = firstItem?.id || "";
  }
  if (!itemId) return apiJson({ error: "No checklist items found — provide checklist_item_id" }, 400);

  const validProviders = ["google_meet", "zoom", "teams"];
  const safeProvider = validProviders.includes(provider) ? provider : "google_meet";

  const { data, error } = await admin
    .from("checklist_meetings")
    .insert({
      project_id: project.id,
      checklist_item_id: itemId,
      tenant_id: auth.tenantId,
      title,
      scheduled_at: scheduledAt,
      duration_minutes: durationMinutes,
      join_url: joinUrl || "https://meet.google.com/placeholder",
      provider: safeProvider,
      status: "scheduled",
      attendees: Array.isArray(body.attendees) ? body.attendees : [],
    })
    .select("id, title, join_url, scheduled_at, duration_minutes, provider, status")
    .single();

  if (error) return apiJson({ error: error.message }, 500);
  return apiJson(data, 201);
}

export const Route = createFileRoute("/api/public/v1/projects/$id/meetings")({
  server: {
    handlers: {
      GET,
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
