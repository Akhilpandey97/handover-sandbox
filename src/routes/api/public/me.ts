import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { corsHeaders } from "@/lib/api-cors";

// SERVICE-ROLE: bypass-rls — fetches caller's own profile via admin client
// to work around PGRST303 "JWT issued at future" clock-skew errors

async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders(req) });
  }

  const headers = { ...corsHeaders(req), "Content-Type": "application/json" };

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return new Response(JSON.stringify({ error: "Missing authorization" }), {
      status: 401,
      headers,
    });
  }

  const supabaseUrl = process.env["SUPABASE_URL"]!;
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Verify JWT via Auth API (not PostgREST — immune to clock skew)
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const {
    data: { user: authUser },
    error: authError,
  } = await admin.auth.getUser(token);

  if (authError || !authUser) {
    return new Response(JSON.stringify({ error: "Invalid session" }), {
      status: 401,
      headers,
    });
  }

  // Fetch profile with admin client (bypasses PostgREST JWT check)
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("*")
    .eq("id", authUser.id)
    .maybeSingle();

  if (profileError) {
    return new Response(JSON.stringify({ error: profileError.message }), {
      status: 500,
      headers,
    });
  }

  if (!profile) {
    return new Response(JSON.stringify({ status: "missing" }), { status: 404, headers });
  }

  // Fetch roles
  const { data: roleData } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", authUser.id);

  // Fetch support session via param-based function (auth.uid()-based one won't work here)
  const { data: supportTenant } = await admin.rpc("active_support_tenant", {
    _user_id: authUser.id,
  });

  return new Response(
    JSON.stringify({
      status: "ok",
      profile,
      roles: roleData ?? [],
      support_tenant_id: supportTenant ?? null,
    }),
    { status: 200, headers },
  );
}

export const Route = createFileRoute("/api/public/me")({
  server: {
    handlers: {
      GET: ({ request }) => handler(request),
      OPTIONS: ({ request }) => handler(request),
    },
  },
});
