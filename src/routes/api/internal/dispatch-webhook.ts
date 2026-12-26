import { createFileRoute } from "@tanstack/react-router";
import { authenticateRequest } from "@/lib/api-auth.server";
import { dispatchWebhooks, type WebhookEvent, WEBHOOK_EVENTS } from "@/lib/webhooks.server";

// SERVICE-ROLE: bypass-rls — internal webhook dispatch; JWT auth required

async function POST({ request }: { request: Request }): Promise<Response> {
  const caller = await authenticateRequest(request);
  if (!caller?.tenantId) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const body = (await request.json().catch(() => null)) as {
    event?: string;
    data?: Record<string, unknown>;
  } | null;

  if (!body?.event || !WEBHOOK_EVENTS.includes(body.event as WebhookEvent)) {
    return new Response(JSON.stringify({ error: "Invalid event" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  void dispatchWebhooks(caller.tenantId, body.event as WebhookEvent, body.data ?? {});

  return new Response(JSON.stringify({ ok: true }), {
    headers: { "Content-Type": "application/json" },
  });
}

export const Route = createFileRoute("/api/internal/dispatch-webhook")({
  server: {
    handlers: { POST },
  },
});
