import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey, hasScope } from "@/lib/api-keys.server";
import { WEBHOOK_EVENTS, generateWebhookSecret, type WebhookEvent } from "@/lib/webhooks.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

async function GET({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const { data, error } = await adminClient()
    .from("webhooks")
    .select("id, url, events, active, created_at, updated_at")
    .eq("tenant_id", auth.tenantId)
    .order("created_at", { ascending: false });
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ webhooks: data || [], available_events: WEBHOOK_EVENTS });
}

async function POST({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);
  if (!hasScope(auth, "webhooks")) return apiJson({ error: "Insufficient scope: webhooks required" }, 403);

  const body = (await request.json().catch(() => ({}))) as {
    url?: string;
    events?: string[];
  };

  if (!body.url || typeof body.url !== "string") {
    return apiJson({ error: "url is required" }, 400);
  }
  try {
    new URL(body.url);
  } catch {
    return apiJson({ error: "url must be a valid URL" }, 400);
  }
  if (!body.url.startsWith("https://")) {
    return apiJson({ error: "url must use HTTPS" }, 400);
  }

  const events = Array.isArray(body.events)
    ? body.events.filter((e) => WEBHOOK_EVENTS.includes(e as WebhookEvent) || e === "*")
    : ["*"];

  if (events.length === 0) {
    return apiJson({ error: "At least one valid event is required", available_events: WEBHOOK_EVENTS }, 400);
  }

  const secret = generateWebhookSecret();
  const admin = adminClient();
  const { data, error } = await admin
    .from("webhooks")
    .insert({
      tenant_id: auth.tenantId,
      url: body.url,
      events,
      secret,
      active: true,
    })
    .select("id, url, events, active, created_at")
    .single();
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ webhook: data, secret }, 201);
}

async function DELETE({ request }: { request: Request }): Promise<Response> {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);
  if (!hasScope(auth, "webhooks")) return apiJson({ error: "Insufficient scope: webhooks required" }, 403);

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) return apiJson({ error: "id query parameter is required" }, 400);

  const { error } = await adminClient()
    .from("webhooks")
    .delete()
    .eq("id", id)
    .eq("tenant_id", auth.tenantId);
  if (error) return apiJson({ error: error.message }, 500);

  return apiJson({ deleted: true });
}

export const Route = createFileRoute("/api/public/v1/webhooks")({
  server: {
    handlers: {
      GET,
      POST,
      DELETE,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
