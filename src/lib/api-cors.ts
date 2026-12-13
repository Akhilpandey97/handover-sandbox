const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? process.env.APP_BASE_URL ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

function resolveOrigin(request?: Request): string {
  if (allowedOrigins.length === 0) return "*";
  const origin = request?.headers.get("origin") ?? "";
  if (allowedOrigins.includes(origin)) return origin;
  return allowedOrigins[0];
}

export function corsHeaders(request?: Request): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": resolveOrigin(request),
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-cron-secret, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
    Vary: "Origin",
  };
}
