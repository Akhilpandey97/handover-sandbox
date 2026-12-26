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

  const { data: session } = await admin
    .from("brd_sessions")
    .select("id, status, completed_at, form_template_id")
    .eq("project_id", project.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!session) return apiJson({ brd: null, message: "No BRD session found for this project" });

  const { data: fields } = await admin
    .from("checklist_form_fields")
    .select("id, question, category, field_type, is_required, options, sort_order")
    .eq("template_id", session.form_template_id)
    .order("sort_order", { ascending: true });

  const { data: responses } = await admin
    .from("brd_responses")
    .select("field_id, value")
    .eq("session_id", session.id);

  const responseMap: Record<string, string> = {};
  (responses || []).forEach((r: any) => { if (r.value) responseMap[r.field_id] = r.value; });

  return apiJson({
    brd: {
      session_id: session.id,
      status: session.status,
      completed_at: session.completed_at,
      fields: (fields || []).map((f: any) => ({
        id: f.id,
        question: f.question,
        category: f.category,
        field_type: f.field_type,
        is_required: f.is_required,
        response: responseMap[f.id] || null,
      })),
    },
  });
}

async function POST({ request, params }: { request: Request; params: { id: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const project = await findProject(auth.tenantId, params.id);
  if (!project) return apiJson({ error: "Project not found" }, 404);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const responses = body.responses as Record<string, string> | undefined;
  const submit = body.submit === true;

  const admin = adminClient();

  const { data: session } = await admin
    .from("brd_sessions")
    .select("id, status, form_template_id")
    .eq("project_id", project.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!session) return apiJson({ error: "No BRD session for this project" }, 404);
  if (session.status === "completed") return apiJson({ error: "BRD already submitted" }, 400);

  if (responses && typeof responses === "object") {
    for (const [fieldId, value] of Object.entries(responses)) {
      await admin.from("brd_responses").upsert(
        { session_id: session.id, field_id: fieldId, value: String(value) },
        { onConflict: "session_id,field_id" },
      );
    }
  }

  if (submit) {
    await admin.from("brd_sessions").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", session.id);
  }

  return apiJson({ success: true, submitted: submit });
}

export const Route = createFileRoute("/api/public/v1/projects/$id/brd")({
  server: {
    handlers: {
      GET,
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
