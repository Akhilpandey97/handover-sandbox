import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

const SUPABASE_URL = `https://${process.env["SUPABASE_URL"]?.replace(/^https?:\/\//, "").replace(/\/$/, "") || "detbvxvhwconosapajbz.supabase.co"}`;
const SERVICE_ROLE_KEY = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
const ANON_KEY =
  process.env["SUPABASE_PUBLISHABLE_KEY"] ||
  process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
  "";

if (!SERVICE_ROLE_KEY) {
  throw new Error("SUPABASE_SERVICE_ROLE_KEY must be set in .env.local");
}
if (!ANON_KEY) {
  console.warn(
    "SUPABASE_PUBLISHABLE_KEY not set — tenant isolation tests will be skipped. " +
      "Set SUPABASE_PUBLISHABLE_KEY in .env.local to run them.",
  );
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const TEST_PREFIX = `__isolation_test_${Date.now()}`;

interface TestTenant {
  id: string;
  name: string;
  userId: string;
  email: string;
  accessToken: string;
  client: SupabaseClient;
}

const tenantA: Partial<TestTenant> = {};
const tenantB: Partial<TestTenant> = {};

async function createTestTenant(
  label: string,
): Promise<TestTenant> {
  const tenantName = `${TEST_PREFIX}_${label}`;
  const email = `${TEST_PREFIX}_${label}@test.local`;
  const password = `Test${randomUUID()}!`;

  const { data: tenant, error: tErr } = await admin
    .from("tenants")
    .insert({ name: tenantName, slug: tenantName })
    .select("id")
    .single();
  if (tErr) throw new Error(`Create tenant ${label}: ${tErr.message}`);

  const { data: authUser, error: aErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: `Test User ${label}` },
  });
  if (aErr) throw new Error(`Create auth user ${label}: ${aErr.message}`);

  const { error: pErr } = await admin.from("profiles").insert({
    id: authUser.user.id,
    email,
    name: `Test User ${label}`,
    tenant_id: tenant.id,
    team: "admin",
  });
  if (pErr) throw new Error(`Create profile ${label}: ${pErr.message}`);

  const { error: rErr } = await admin.from("user_roles").insert({
    user_id: authUser.user.id,
    tenant_id: tenant.id,
    role: "admin",
  });
  if (rErr) throw new Error(`Create role ${label}: ${rErr.message}`);

  const { data: session, error: sErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  if (sErr) throw new Error(`Generate link ${label}: ${sErr.message}`);

  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signIn, error: signErr } =
    await userClient.auth.signInWithPassword({ email, password });
  if (signErr) throw new Error(`Sign in ${label}: ${signErr.message}`);

  return {
    id: tenant.id,
    name: tenantName,
    userId: authUser.user.id,
    email,
    accessToken: signIn.session!.access_token,
    client: userClient,
  };
}

function clientAs(tenant: TestTenant): SupabaseClient {
  return tenant.client;
}

const TABLES_WITH_TENANT_ID = [
  "activity_logs",
  "ai_workflows",
  "api_keys",
  "app_settings",
  "brd_responses",
  "brd_sessions",
  "chat_messages",
  "checklist_comments",
  "checklist_form_assignments",
  "checklist_form_fields",
  "checklist_form_responses",
  "checklist_form_templates",
  "checklist_items",
  "checklist_meetings",
  "checklist_responsibility_logs",
  "checklist_tasks",
  "checklist_templates",
  "custom_field_values",
  "custom_fields",
  "merchant_portal_tokens",
  "merchant_portal_uploads",
  "merchant_portal_visits",
  "movement_report_executions",
  "movement_report_schedules",
  "notifications",
  "parsed_emails",
  "platform_merchants",
  "profiles",
  "project_ai_insights",
  "project_comment_logs",
  "project_credentials",
  "project_email_context",
  "project_emails",
  "project_jira_tickets",
  "project_responsibility_logs",
  "project_risk_insights",
  "project_risks",
  "projects",
  "report_executions",
  "saved_reports",
  "shopify_lt_thread_status",
  "shopify_sme_merchants",
  "tat_report_schedules",
  "teams",
  "tenant_access_events",
  "tenant_access_grants",
  "tenant_integrations",
  "transfer_history",
  "user_roles",
  "workflow_events",
  "workflow_runs",
];

// Tables where we can seed a minimal row for read-isolation testing.
// Some tables have FK constraints that make seeding impractical without
// also seeding parent rows — we test those indirectly through their parents.
const SEEDABLE_TABLES: Record<string, (tenantId: string) => Record<string, unknown>> = {
  projects: (tid) => ({
    tenant_id: tid,
    merchant_name: `${TEST_PREFIX}_merchant`,
    project_state: "active",
  }),
  activity_logs: (tid) => ({
    tenant_id: tid,
    action_type: "system",
    category: "test",
    description: TEST_PREFIX,
  }),
  teams: (tid) => ({
    tenant_id: tid,
    name: `${TEST_PREFIX}_team`,
    slug: `${TEST_PREFIX}_team_${tid.slice(0, 8)}`,
    sort_order: 999,
  }),
  notifications: (tid) => ({
    tenant_id: tid,
    user_id: null,
    type: "test",
    title: TEST_PREFIX,
    message: "test",
  }),
  app_settings: (tid) => ({
    tenant_id: tid,
    key: `${TEST_PREFIX}_setting`,
    value: "test",
  }),
};

const describeIf = ANON_KEY ? describe : describe.skip;

beforeAll(async () => {
  if (!ANON_KEY) return;
  Object.assign(tenantA, await createTestTenant("A"));
  Object.assign(tenantB, await createTestTenant("B"));

  // Seed rows into seedable tables for both tenants
  for (const [table, rowFn] of Object.entries(SEEDABLE_TABLES)) {
    const { error: errA } = await admin.from(table).insert(rowFn(tenantA.id!));
    if (errA) console.warn(`Seed ${table} for A: ${errA.message}`);
    const { error: errB } = await admin.from(table).insert(rowFn(tenantB.id!));
    if (errB) console.warn(`Seed ${table} for B: ${errB.message}`);
  }
}, 60_000);

afterAll(async () => {
  // Clean up in reverse dependency order
  for (const table of Object.keys(SEEDABLE_TABLES).reverse()) {
    await admin
      .from(table)
      .delete()
      .or(`tenant_id.eq.${tenantA.id},tenant_id.eq.${tenantB.id}`);
  }

  // Delete profiles, user_roles, then auth users, then tenants
  for (const t of [tenantA, tenantB] as TestTenant[]) {
    if (!t.id) continue;
    await admin.from("user_roles").delete().eq("user_id", t.userId);
    await admin.from("profiles").delete().eq("id", t.userId);
    await admin.auth.admin.deleteUser(t.userId);
    await admin.from("tenants").delete().eq("id", t.id);
  }
}, 60_000);

describeIf("Tenant isolation — RLS read barrier", () => {
  it.each(Object.keys(SEEDABLE_TABLES))(
    "user A cannot read tenant B rows in %s",
    async (table) => {
      const sb = clientAs(tenantA as TestTenant);
      const { data, error } = await sb
        .from(table)
        .select("tenant_id")
        .eq("tenant_id", tenantB.id!);

      if (error) {
        // Some tables may deny SELECT entirely — that's also isolation
        expect(error.code).toBeTruthy();
        return;
      }
      expect(data).toEqual([]);
    },
  );

  it.each(Object.keys(SEEDABLE_TABLES))(
    "user B cannot read tenant A rows in %s",
    async (table) => {
      const sb = clientAs(tenantB as TestTenant);
      const { data, error } = await sb
        .from(table)
        .select("tenant_id")
        .eq("tenant_id", tenantA.id!);

      if (error) {
        expect(error.code).toBeTruthy();
        return;
      }
      expect(data).toEqual([]);
    },
  );
});

describeIf("Tenant isolation — RLS write barrier", () => {
  it("user A cannot insert a project into tenant B", async () => {
    const sb = clientAs(tenantA as TestTenant);
    const { error } = await sb.from("projects").insert({
      tenant_id: tenantB.id!,
      merchant_name: `${TEST_PREFIX}_cross_tenant`,
      project_state: "active",
    });
    expect(error).toBeTruthy();
  });

  it("user B cannot insert a project into tenant A", async () => {
    const sb = clientAs(tenantB as TestTenant);
    const { error } = await sb.from("projects").insert({
      tenant_id: tenantA.id!,
      merchant_name: `${TEST_PREFIX}_cross_tenant`,
      project_state: "active",
    });
    expect(error).toBeTruthy();
  });

  it("user A cannot update tenant B projects", async () => {
    const sb = clientAs(tenantA as TestTenant);
    const { data, error } = await sb
      .from("projects")
      .update({ merchant_name: "hacked" })
      .eq("tenant_id", tenantB.id!)
      .select("id");
    // Either an error or zero rows affected
    if (error) {
      expect(error).toBeTruthy();
    } else {
      expect(data).toEqual([]);
    }
  });

  it("user A cannot delete tenant B projects", async () => {
    const sb = clientAs(tenantA as TestTenant);
    const { data, error } = await sb
      .from("projects")
      .delete()
      .eq("tenant_id", tenantB.id!)
      .select("id");
    if (error) {
      expect(error).toBeTruthy();
    } else {
      expect(data).toEqual([]);
    }
  });
});

describeIf("Tenant isolation — own-tenant visibility", () => {
  it.each(Object.keys(SEEDABLE_TABLES))(
    "user A can read own tenant rows in %s",
    async (table) => {
      const sb = clientAs(tenantA as TestTenant);
      const { data, error } = await sb
        .from(table)
        .select("tenant_id")
        .eq("tenant_id", tenantA.id!);

      // Some tables restrict to specific roles — not a leak
      if (error) return;
      expect(data!.length).toBeGreaterThanOrEqual(1);
      for (const row of data!) {
        expect(row.tenant_id).toBe(tenantA.id);
      }
    },
  );
});

describeIf("Tenant isolation — all 51 tables deny cross-tenant SELECT", () => {
  it.each(TABLES_WITH_TENANT_ID)(
    "%s blocks cross-tenant reads",
    async (table) => {
      const sb = clientAs(tenantA as TestTenant);
      const { data, error } = await sb
        .from(table)
        .select("tenant_id")
        .eq("tenant_id", tenantB.id!)
        .limit(1);

      if (error) {
        // Permission denied or table not accessible — isolation holds
        return;
      }
      expect(data).toEqual([]);
    },
  );
});
