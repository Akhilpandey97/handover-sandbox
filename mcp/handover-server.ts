#!/usr/bin/env npx tsx
/**
 * DEPRECATED — use `npx -y handover-mcp-server` instead.
 * This file is kept for local development; customers should use the npm package.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const API_KEY = process.env.HANDOVER_API_KEY;
const BASE_URL = (process.env.HANDOVER_BASE_URL || "http://localhost:3000").replace(/\/$/, "");

if (!API_KEY) {
  console.error("HANDOVER_API_KEY environment variable is required");
  process.exit(1);
}

const api = async (path: string, options: RequestInit = {}): Promise<unknown> => {
  const url = `${BASE_URL}/api/public/v1${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  return res.json();
};

const buddyApi = async (path: string, options: RequestInit = {}): Promise<unknown> => {
  const url = `${BASE_URL}/api/public${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  return res.json();
};

const server = new McpServer({
  name: "handover",
  version: "1.0.0",
});

// ── Projects ───────────────────────────────────────────────────────────────

server.tool(
  "list_projects",
  "List merchant onboarding projects. By default, archived projects are excluded.",
  {
    updated_since: z.string().optional().describe("ISO datetime — only projects updated after this"),
    limit: z.number().int().min(1).max(500).optional().describe("Max results (default 100)"),
    state: z.string().optional().describe("Filter by project state: not_started, in_progress, live, on_hold, blocked"),
    archived: z.boolean().optional().describe("Include archived projects (default false)"),
  },
  async ({ updated_since, limit, state, archived }) => {
    const params = new URLSearchParams();
    if (updated_since) params.set("updated_since", updated_since);
    if (limit) params.set("limit", String(limit));
    if (state) params.set("state", state);
    if (archived) params.set("archived", "true");
    const qs = params.toString();
    const data = await api(`/projects${qs ? `?${qs}` : ""}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "get_project",
  "Get a single project by its UUID or external_id, including checklist completion summary.",
  { id: z.string().describe("Project UUID or external_id") },
  async ({ id }) => {
    const data = await api(`/projects/${encodeURIComponent(id)}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "create_project",
  "Create a new merchant onboarding project. If external_id matches an existing project, it updates instead (upsert).",
  {
    merchant_name: z.string().describe("Merchant/company name"),
    external_id: z.string().optional().describe("Your system's ID for idempotent upsert"),
    platform: z.string().optional().describe("E-commerce platform (e.g. Shopify, WooCommerce)"),
    category: z.string().optional().describe("Business category"),
    arr: z.number().optional().describe("Annual recurring revenue"),
    contact_email: z.string().email().optional().describe("Merchant contact email"),
    owner_email: z.string().email().optional().describe("Assigned owner's email"),
    kick_off_date: z.string().optional().describe("YYYY-MM-DD"),
    expected_go_live_date: z.string().optional().describe("YYYY-MM-DD"),
  },
  async (params) => {
    const data = await api("/projects", { method: "POST", body: JSON.stringify(params) });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "update_project",
  "Update fields on an existing project.",
  {
    id: z.string().describe("Project UUID or external_id"),
    merchant_name: z.string().optional(),
    platform: z.string().optional(),
    category: z.string().optional(),
    arr: z.number().optional(),
    expected_go_live_date: z.string().optional().describe("YYYY-MM-DD"),
    owner_email: z.string().email().optional(),
    project_notes: z.string().optional(),
  },
  async ({ id, ...patch }) => {
    const data = await api(`/projects/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Checklists ─────────────────────────────────────────────────────────────

server.tool(
  "list_checklist",
  "List all checklist items for a project, with completion counts.",
  { project_id: z.string().uuid().describe("Project UUID") },
  async ({ project_id }) => {
    const data = await api(`/checklists?project_id=${project_id}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "get_checklist_item",
  "Get a single checklist item with its sub-tasks.",
  { item_id: z.string().uuid().describe("Checklist item UUID") },
  async ({ item_id }) => {
    const data = await api(`/checklists/${item_id}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "update_checklist_item",
  "Update a checklist item — mark it complete, change its status, or set a due date.",
  {
    item_id: z.string().uuid().describe("Checklist item UUID"),
    completed: z.boolean().optional().describe("Mark as completed (true) or incomplete (false)"),
    status: z.string().optional().describe("New status value"),
    due_date: z.string().nullable().optional().describe("YYYY-MM-DD or null to clear"),
  },
  async ({ item_id, ...patch }) => {
    const data = await api(`/checklists/${item_id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Activity ───────────────────────────────────────────────────────────────

server.tool(
  "list_activity",
  "List activity log entries. Supports cursor pagination. Use project_id to filter to one project.",
  {
    project_id: z.string().uuid().optional().describe("Filter by project"),
    entity_type: z.string().optional().describe("Filter by entity type"),
    since: z.string().optional().describe("ISO datetime — only entries after this"),
    limit: z.number().int().min(1).max(200).optional().describe("Max results (default 50)"),
    cursor: z.string().optional().describe("Pass next_cursor from previous response"),
  },
  async (params) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) qs.set(k, String(v));
    }
    const data = await api(`/activity?${qs}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Teams ──────────────────────────────────────────────────────────────────

server.tool(
  "list_teams",
  "List all teams in the workspace (pipeline stages, support teams, etc.).",
  {},
  async () => {
    const data = await api("/teams");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Risks ──────────────────────────────────────────────────────────────────

server.tool(
  "list_risks",
  "List project risks. Filter by project_id and/or status (open, mitigating, resolved).",
  {
    project_id: z.string().uuid().optional().describe("Filter by project"),
    status: z.enum(["open", "mitigating", "resolved"]).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  },
  async (params) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) qs.set(k, String(v));
    }
    const data = await api(`/risks?${qs}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Users ──────────────────────────────────────────────────────────────────

server.tool(
  "list_users",
  "List all team members in the workspace with their name, email, and team.",
  {},
  async () => {
    const data = await api("/users");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Webhooks ───────────────────────────────────────────────────────────────

server.tool(
  "list_webhooks",
  "List registered webhook endpoints and available event types.",
  {},
  async () => {
    const data = await api("/webhooks");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "create_webhook",
  "Register a new webhook endpoint. Returns a signing secret — store it securely.",
  {
    url: z.string().url().describe("HTTPS endpoint to receive events"),
    events: z
      .array(z.string())
      .optional()
      .describe("Event types to subscribe to (default: all). Options: project.created, project.updated, project.state_changed, checklist.completed, checklist.updated, risk.created, risk.resolved, *"),
  },
  async (params) => {
    const data = await api("/webhooks", { method: "POST", body: JSON.stringify(params) });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "delete_webhook",
  "Remove a registered webhook endpoint.",
  { id: z.string().uuid().describe("Webhook UUID") },
  async ({ id }) => {
    const data = await api(`/webhooks?id=${id}`, { method: "DELETE" });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Buddy — Proposals ─────────────────────────────────────────────────────

server.tool(
  "list_proposals",
  "List Buddy agent proposals (PR-like review queue). Filter by status: open, applied, dismissed.",
  {
    status: z.enum(["open", "applied", "dismissed"]).optional().describe("Filter by status (default: open)"),
    project_id: z.string().uuid().optional().describe("Filter by project"),
    limit: z.number().int().min(1).max(100).optional().describe("Max results (default 50)"),
  },
  async ({ status, project_id, limit }) => {
    const qs = new URLSearchParams();
    qs.set("status", status || "open");
    if (project_id) qs.set("project_id", project_id);
    if (limit) qs.set("limit", String(limit));
    const data = await api(`/proposals?${qs}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "approve_proposal",
  "Approve a Buddy proposal — the proposed action will be executed.",
  { proposal_id: z.string().uuid().describe("Proposal UUID") },
  async ({ proposal_id }) => {
    const data = await api(`/proposals/${proposal_id}/approve`, { method: "POST" });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "dismiss_proposal",
  "Dismiss a Buddy proposal without executing it.",
  {
    proposal_id: z.string().uuid().describe("Proposal UUID"),
    reason: z.string().optional().describe("Why the proposal was dismissed"),
  },
  async ({ proposal_id, reason }) => {
    const data = await api(`/proposals/${proposal_id}/dismiss`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "run_agents",
  "Trigger Buddy's proposal engine — scans all active projects and creates proposals based on agent rules.",
  {},
  async () => {
    const data = await buddyApi("/buddy-propose", { method: "POST" });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Buddy — Agents ────────────────────────────────────────────────────────

server.tool(
  "list_agents",
  "List configured Buddy agents with their triggers, allowed actions, and enabled state.",
  {},
  async () => {
    const data = await api("/agents");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "update_agent",
  "Update a Buddy agent — enable/disable, change triggers, allowed actions, or instructions.",
  {
    agent_id: z.string().describe("Agent ID (slug)"),
    enabled: z.boolean().optional().describe("Enable or disable the agent"),
    auto_propose: z.boolean().optional().describe("Allow agent to auto-create proposals"),
    triggers: z
      .array(
        z.object({
          type: z.enum([
            "checklist_complete",
            "risk_detected",
            "go_live_approaching",
            "no_activity",
            "state_change",
            "field_missing",
          ]),
          config: z.record(z.unknown()).optional(),
        }),
      )
      .optional()
      .describe("Agent trigger rules"),
    allowed_actions: z
      .array(z.string())
      .optional()
      .describe("Actions the agent can propose (transfer_project, flag_risk, assign_owner, etc.)"),
    instructions: z.string().optional().describe("Custom instructions for the agent"),
  },
  async ({ agent_id, ...patch }) => {
    const data = await api(`/agents/${encodeURIComponent(agent_id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Buddy — Chat & Brief ─────────────────────────────────────────────────

server.tool(
  "buddy_chat",
  "Send a message to Buddy and get an AI response about your projects, risks, and checklists.",
  {
    message: z.string().describe("Your message to Buddy"),
    project_id: z.string().uuid().optional().describe("Scope the conversation to a specific project"),
  },
  async ({ message, project_id }) => {
    const body: Record<string, unknown> = { message };
    if (project_id) body.project_id = project_id;
    const data = await buddyApi("/ai-chat", { method: "POST", body: JSON.stringify(body) });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "buddy_brief",
  "Get Buddy's daily brief — a summary of what needs attention across all projects.",
  {},
  async () => {
    const data = await buddyApi("/buddy-brief", { method: "POST" });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "buddy_actions",
  "Execute a Buddy action (transfer, flag risk, update field, etc.) on a project.",
  {
    action: z.string().describe("Action name: transfer_project, flag_risk, assign_owner, update_project_field, add_checklist_comment"),
    project_id: z.string().uuid().describe("Target project UUID"),
    params: z.record(z.unknown()).optional().describe("Action-specific parameters"),
  },
  async ({ action, project_id, params }) => {
    const data = await buddyApi("/ai-actions", {
      method: "POST",
      body: JSON.stringify({ action, project_id, ...params }),
    });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Resources ──────────────────────────────────────────────────────────────

server.resource(
  "openapi-spec",
  "openapi://spec",
  { description: "The full OpenAPI 3.0 specification for the Handover API", mimeType: "application/json" },
  async () => {
    const data = await api("/openapi");
    return { contents: [{ uri: "openapi://spec", text: JSON.stringify(data, null, 2), mimeType: "application/json" }] };
  },
);

// ── Start ──────────────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("MCP server error:", err);
  process.exit(1);
});
