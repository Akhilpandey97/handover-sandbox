import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

const AGENTS_KEY = "buddy_agents";

async function GET({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const admin = adminClient();
  let { data } = await admin
    .from("app_settings")
    .select("value")
    .eq("key", AGENTS_KEY)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();

  // Tenant mismatch fallback: try without tenant filter (single-tenant setups)
  if (!data) {
    const { data: fallback } = await admin
      .from("app_settings")
      .select("value")
      .eq("key", AGENTS_KEY)
      .limit(1)
      .maybeSingle();
    data = fallback;
  }

  let agents: unknown[] = [];
  try {
    const parsed = data?.value ? JSON.parse(data.value) : [];
    if (Array.isArray(parsed)) agents = parsed;
  } catch { /* empty */ }

  return apiJson({ agents });
}

async function PATCH({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const agentId = String(body.agent_id || "").trim();
  if (!agentId) return apiJson({ error: "agent_id is required" }, 400);

  const admin = adminClient();
  const { data: row } = await admin
    .from("app_settings")
    .select("value")
    .eq("key", AGENTS_KEY)
    .eq("tenant_id", auth.tenantId)
    .maybeSingle();

  let agents: any[] = [];
  try {
    const parsed = row?.value ? JSON.parse(row.value) : [];
    if (Array.isArray(parsed)) agents = parsed;
  } catch { /* empty */ }

  const idx = agents.findIndex((a: any) => a.id === agentId || a.slug === agentId);
  if (idx === -1) return apiJson({ error: "Agent not found" }, 404);

  const { agent_id: _, ...patch } = body;
  agents[idx] = { ...agents[idx], ...patch };

  const { error } = await admin.from("app_settings").upsert(
    {
      key: AGENTS_KEY,
      tenant_id: auth.tenantId,
      value: JSON.stringify(agents),
    },
    { onConflict: "tenant_id,key" },
  );
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ agent: agents[idx] });
}

export const Route = createFileRoute("/api/public/v1/agents")({
  server: {
    handlers: {
      GET,
      PATCH,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
