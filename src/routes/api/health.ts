import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";

async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  const start = Date.now();
  let dbOk = false;

  try {
    const url = process.env["SUPABASE_URL"];
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
    if (url && key) {
      const sb = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error } = await sb.from("tenants").select("id").limit(1);
      dbOk = !error;
    }
  } catch {
    dbOk = false;
  }

  const status = dbOk ? 200 : 503;
  return new Response(
    JSON.stringify({
      status: dbOk ? "healthy" : "degraded",
      db: dbOk,
      uptime_s: Math.floor(process.uptime()),
      latency_ms: Date.now() - start,
      timestamp: new Date().toISOString(),
    }),
    {
      status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    },
  );
}

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: ({ request }) => handler(request),
      OPTIONS: ({ request }) => handler(request),
    },
  },
});
