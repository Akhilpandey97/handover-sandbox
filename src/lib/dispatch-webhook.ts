import { supabase } from "@/integrations/supabase/client";
import type { WebhookEvent } from "@/lib/webhooks.server";

export type { WebhookEvent };

export function fireWebhook(event: WebhookEvent, data: Record<string, unknown>) {
  supabase.auth.getSession().then(({ data: session }) => {
    const token = session.session?.access_token;
    if (!token) return;
    fetch("/api/internal/dispatch-webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ event, data }),
    }).catch(() => {});
  });
}
