import { createFileRoute } from "@tanstack/react-router";
import { adminClient } from "@/lib/tenant-integrations.server";
import { getTenantIntegrations } from "@/lib/tenant-integrations.server";
import { apiCors, apiJson, authenticateApiKey } from "@/lib/api-keys.server";

// SERVICE-ROLE: bypass-rls — CRM API (API-key auth); no JWT

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findProject(tenantId: string, idOrExternal: string) {
  const admin = adminClient();
  const query = admin.from("projects").select("id, merchant_name, tenant_id").eq("tenant_id", tenantId);
  const { data } = UUID.test(idOrExternal)
    ? await query.eq("id", idOrExternal).maybeSingle()
    : await query.eq("external_id", idOrExternal).maybeSingle();
  return data as { id: string; merchant_name: string; tenant_id: string } | null;
}

async function GET({ request, params }: { request: Request; params: { id: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const project = await findProject(auth.tenantId, params.id);
  if (!project) return apiJson({ error: "Project not found" }, 404);

  const admin = adminClient();
  const { data: tickets } = await admin
    .from("project_jira_tickets")
    .select("id, jira_key, summary, status, priority, issue_type, jira_url, created_at")
    .eq("project_id", project.id)
    .order("created_at", { ascending: false })
    .limit(50);

  return apiJson({ tickets: tickets || [] });
}

async function POST({ request, params }: { request: Request; params: { id: string } }) {
  const auth = await authenticateApiKey(request);
  if (!auth) return apiJson({ error: "Invalid API key" }, 401);

  const project = await findProject(auth.tenantId, params.id);
  if (!project) return apiJson({ error: "Project not found" }, 404);

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const summary = String(body.summary || "").trim();
  if (!summary) return apiJson({ error: "summary is required" }, 400);
  const description = String(body.description || "").trim();
  const issueType = String(body.issue_type || "Task").trim();
  const priority = String(body.priority || "").trim();

  const creds = await getTenantIntegrations(auth.tenantId);
  const baseUrl = (creds.jira_base_url || "").replace(/\/+$/, "");
  const email = creds.jira_email;
  const token = creds.jira_api_token;
  const projectKey = String(body.project_key || (creds as Record<string, any>).jira_project_key || "").trim();

  if (!baseUrl || !email || !token) return apiJson({ error: "Jira credentials not configured" }, 400);
  if (!projectKey) return apiJson({ error: "No Jira project key" }, 400);

  const jiraAuth = btoa(`${email}:${token}`);
  const fields: Record<string, unknown> = {
    project: { key: projectKey },
    summary,
    issuetype: { name: issueType },
  };
  if (description) {
    fields.description = {
      type: "doc", version: 1,
      content: [{ type: "paragraph", content: [{ type: "text", text: description }] }],
    };
  }
  if (priority) fields.priority = { name: priority };

  const res = await fetch(`${baseUrl}/rest/api/3/issue`, {
    method: "POST",
    headers: { Authorization: `Basic ${jiraAuth}`, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });

  const text = await res.text();
  if (!res.ok) return apiJson({ error: `Jira error (${res.status}): ${text.slice(0, 500)}` }, 502);

  const created = JSON.parse(text || "{}");
  const admin = adminClient();
  await admin.from("project_jira_tickets").insert({
    project_id: project.id,
    tenant_id: auth.tenantId,
    jira_key: created.key,
    summary,
    issue_type: issueType,
    jira_url: created.key ? `${baseUrl}/browse/${created.key}` : null,
  }).maybeSingle();

  return apiJson({ success: true, key: created.key, url: created.key ? `${baseUrl}/browse/${created.key}` : null }, 201);
}

export const Route = createFileRoute("/api/public/v1/projects/$id/jira")({
  server: {
    handlers: {
      GET,
      POST,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
