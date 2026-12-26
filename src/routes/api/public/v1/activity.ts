import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

async function GET({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const url = new URL(request.url);
  const projectId = url.searchParams.get("project_id");
  const entityType = url.searchParams.get("entity_type");
  const since = url.searchParams.get("since");
  const limit = Math.min(Number(url.searchParams.get("limit") || 50), 200);
  const cursor = url.searchParams.get("cursor");

  let query = adminClient()
    .from("activity_logs")
    .select("id, action_type, category, description, entity_type, entity_id, user_name, status, metadata, created_at")
    .eq("tenant_id", auth.tenantId)
    .order("created_at", { ascending: false })
    .limit(limit + 1);

  if (projectId) query = query.eq("entity_id", projectId);
  if (entityType) query = query.eq("entity_type", entityType);
  if (since) query = query.gte("created_at", since);
  if (cursor) query = query.lt("created_at", cursor);

  const { data, error } = await query;
  if (error) return apiJson({ error: error.message }, 500);

  const rows = (data || []) as Array<Record<string, unknown>>;
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? (items[items.length - 1].created_at as string) : null;

  return apiJson({
    items,
    next_cursor: nextCursor,
    has_more: hasMore,
  });
}

export const Route = createFileRoute("/api/public/v1/activity")({
  server: {
    handlers: {
      GET,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
