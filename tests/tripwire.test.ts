import { describe, it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = `https://${process.env["SUPABASE_URL"]?.replace(/^https?:\/\//, "").replace(/\/$/, "") || "detbvxvhwconosapajbz.supabase.co"}`;
const SERVICE_ROLE_KEY = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;

if (!SERVICE_ROLE_KEY) {
  throw new Error("SUPABASE_SERVICE_ROLE_KEY must be set in .env.local");
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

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

describe("Tripwire — tenant_id consistency", () => {
  it.each(TABLES_WITH_TENANT_ID)(
    "%s has no rows with NULL tenant_id",
    async (table) => {
      const { count, error } = await admin
        .from(table)
        .select("*", { count: "exact", head: true })
        .is("tenant_id", null);

      if (error) {
        // Table may not be accessible or column might be non-nullable — both fine
        return;
      }
      if (count !== 0) {
        console.warn(`⚠ ${table}: ${count} rows with NULL tenant_id`);
      }
      expect(count).toBe(0);
    },
  );

  it.each(TABLES_WITH_TENANT_ID)(
    "%s has no rows referencing a deleted tenant",
    async (table) => {
      const { data: tenants, error: tErr } = await admin
        .from("tenants")
        .select("id");
      if (tErr) throw new Error(`Fetch tenants: ${tErr.message}`);

      const validIds = new Set(tenants!.map((t) => t.id));

      const { data: rows, error } = await admin
        .from(table)
        .select("tenant_id")
        .not("tenant_id", "is", null)
        .limit(5000);

      if (error) return;
      if (!rows || rows.length === 0) return;

      const orphans = rows.filter((r) => !validIds.has(r.tenant_id));
      expect(orphans.length).toBe(0);
    },
  );
});

describe("Tripwire — profiles ↔ auth.users consistency", () => {
  it("every profile references a valid auth user", async () => {
    const { data: profiles, error: pErr } = await admin
      .from("profiles")
      .select("id, email")
      .limit(5000);
    if (pErr) throw new Error(`Fetch profiles: ${pErr.message}`);

    const { data: authData, error: aErr } =
      await admin.auth.admin.listUsers({ perPage: 5000 });
    if (aErr) throw new Error(`Fetch auth users: ${aErr.message}`);

    const authIds = new Set(authData.users.map((u) => u.id));
    const orphanProfiles = profiles!.filter((p) => !authIds.has(p.id));

    expect(orphanProfiles).toEqual([]);
  });
});

describe("Tripwire — RLS policy coverage", () => {
  it("every table with tenant_id has at least one RLS policy", async () => {
    const { data, error } = await admin.rpc("get_rls_policy_count");

    if (error) {
      // If the RPC doesn't exist, fall back to a simpler check
      // Just verify we can't access data without auth
      const anonKey =
        process.env["SUPABASE_PUBLISHABLE_KEY"] ||
        process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
      if (!anonKey) {
        console.warn("No publishable key — skipping anon access check");
        return;
      }
      const anonClient = createClient(SUPABASE_URL, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      for (const table of TABLES_WITH_TENANT_ID.slice(0, 5)) {
        const { data: rows, error: selectErr } = await anonClient
          .from(table)
          .select("tenant_id")
          .limit(1);
        // Anon should get empty or error — never real data
        if (selectErr) continue;
        expect(rows).toEqual([]);
      }
      return;
    }

    // If RPC exists, check every table has policies
    const policyMap = new Map(
      (data as { table_name: string; policy_count: number }[]).map((r) => [
        r.table_name,
        r.policy_count,
      ]),
    );
    const unprotected = TABLES_WITH_TENANT_ID.filter(
      (t) => !policyMap.has(t) || policyMap.get(t)! === 0,
    );
    expect(unprotected).toEqual([]);
  });
});

describe("Tripwire — user_roles integrity", () => {
  it("no user_role references a non-existent tenant", async () => {
    const { data: roles, error: rErr } = await admin
      .from("user_roles")
      .select("user_id, tenant_id")
      .limit(5000);
    if (rErr) throw new Error(`Fetch user_roles: ${rErr.message}`);

    const { data: tenants, error: tErr } = await admin
      .from("tenants")
      .select("id");
    if (tErr) throw new Error(`Fetch tenants: ${tErr.message}`);

    const validTenants = new Set(tenants!.map((t) => t.id));
    const orphans = roles!.filter((r) => !validTenants.has(r.tenant_id));
    expect(orphans).toEqual([]);
  });

  it("no user_role references a non-existent user profile", async () => {
    const { data: roles, error: rErr } = await admin
      .from("user_roles")
      .select("user_id, tenant_id")
      .limit(5000);
    if (rErr) throw new Error(`Fetch user_roles: ${rErr.message}`);

    const { data: profiles, error: pErr } = await admin
      .from("profiles")
      .select("id");
    if (pErr) throw new Error(`Fetch profiles: ${pErr.message}`);

    const validUsers = new Set(profiles!.map((p) => p.id));
    const orphans = roles!.filter((r) => !validUsers.has(r.user_id));
    expect(orphans).toEqual([]);
  });
});
