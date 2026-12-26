import { adminClient } from "@/lib/tenant-integrations.server";
import { sha256Hex } from "@/lib/api-keys.server";

// SERVICE-ROLE: cross-tenant — webhook dispatch reads all registered hooks

export type WebhookEvent =
  | "project.created"
  | "project.updated"
  | "project.state_changed"
  | "checklist.completed"
  | "checklist.updated"
  | "risk.created"
  | "risk.resolved";

export const WEBHOOK_EVENTS: WebhookEvent[] = [
  "project.created",
  "project.updated",
  "project.state_changed",
  "checklist.completed",
  "checklist.updated",
  "risk.created",
  "risk.resolved",
];

export interface WebhookPayload {
  event: WebhookEvent;
  tenant_id: string;
  timestamp: string;
  data: Record<string, unknown>;
}

interface WebhookRow {
  id: string;
  url: string;
  secret: string | null;
  events: string[];
  active: boolean;
}

async function sign(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function dispatchWebhooks(
  tenantId: string,
  event: WebhookEvent,
  data: Record<string, unknown>,
): Promise<void> {
  const admin = adminClient();
  const { data: hooks } = await admin
    .from("webhooks")
    .select("id, url, secret, events, active")
    .eq("tenant_id", tenantId)
    .eq("active", true);

  if (!hooks || hooks.length === 0) return;

  const matching = (hooks as WebhookRow[]).filter(
    (h) => h.events.includes(event) || h.events.includes("*"),
  );
  if (matching.length === 0) return;

  const payload: WebhookPayload = {
    event,
    tenant_id: tenantId,
    timestamp: new Date().toISOString(),
    data,
  };
  const body = JSON.stringify(payload);

  const deliveries = matching.map(async (hook) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Handover-Event": event,
      "X-Handover-Delivery": crypto.randomUUID(),
    };
    if (hook.secret) {
      headers["X-Handover-Signature"] = await sign(body, hook.secret);
    }

    const startedAt = Date.now();
    let status = 0;
    let error: string | null = null;

    try {
      const res = await fetch(hook.url, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(10_000),
      });
      status = res.status;
      if (!res.ok) {
        error = `HTTP ${res.status}`;
      }
    } catch (err) {
      error = (err as Error).message;
    }

    void admin.from("webhook_deliveries").insert({
      webhook_id: hook.id,
      tenant_id: tenantId,
      event,
      status_code: status || null,
      error,
      duration_ms: Date.now() - startedAt,
      payload: payload as unknown as Record<string, unknown>,
    });
  });

  await Promise.allSettled(deliveries);
}

export function generateWebhookSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `whsec_${Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
