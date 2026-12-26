#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const API_KEY = process.env.HANDOVER_API_KEY;
const BASE_URL = process.env.HANDOVER_BASE_URL?.replace(/\/$/, "");

if (!API_KEY) {
  console.error(
    "Missing HANDOVER_API_KEY. Set it as an environment variable.\n" +
      "Get one from Handover → Settings → API Keys.",
  );
  process.exit(1);
}

if (!BASE_URL) {
  console.error(
    "Missing HANDOVER_BASE_URL. Set it to your Handover instance URL.\n" +
      "Example: HANDOVER_BASE_URL=https://your-app.up.railway.app",
  );
  process.exit(1);
}

const api = async (
  path: string,
  options: RequestInit = {},
): Promise<unknown> => {
  const url = `${BASE_URL}/api/public/v1${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Handover API ${res.status}: ${text.slice(0, 300)}`);
  }
  return text ? JSON.parse(text) : { success: true };
};

const server = new McpServer({
  name: "handover",
  version: "1.1.1",
});

// ── Projects ───────────────────────────────────────────────────────────────

server.tool(
  "list_projects",
  "List merchant onboarding projects. By default, archived projects are excluded.",
  {
    updated_since: z
      .string()
      .optional()
      .describe("ISO datetime — only projects updated after this"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(500)
      .optional()
      .describe("Max results (default 100)"),
    state: z
      .string()
      .optional()
      .describe(
        "Filter by project state: not_started, in_progress, live, on_hold, blocked",
      ),
    archived: z
      .boolean()
      .optional()
      .describe("Include archived projects (default false)"),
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
    external_id: z
      .string()
      .optional()
      .describe("Your system's ID for idempotent upsert"),
    platform: z
      .string()
      .optional()
      .describe("E-commerce platform (e.g. Shopify, WooCommerce)"),
    category: z.string().optional().describe("Business category"),
    arr: z.number().optional().describe("Annual recurring revenue"),
    contact_email: z
      .string()
      .email()
      .optional()
      .describe("Merchant contact email"),
    owner_email: z
      .string()
      .email()
      .optional()
      .describe("Assigned owner's email"),
    kick_off_date: z.string().optional().describe("YYYY-MM-DD"),
    expected_go_live_date: z.string().optional().describe("YYYY-MM-DD"),
  },
  async (params) => {
    const data = await api("/projects", {
      method: "POST",
      body: JSON.stringify(params),
    });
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
    expected_go_live_date: z
      .string()
      .optional()
      .describe("YYYY-MM-DD"),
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
    completed: z
      .boolean()
      .optional()
      .describe("Mark as completed (true) or incomplete (false)"),
    status: z.string().optional().describe("New status value"),
    due_date: z
      .string()
      .nullable()
      .optional()
      .describe("YYYY-MM-DD or null to clear"),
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
    since: z
      .string()
      .optional()
      .describe("ISO datetime — only entries after this"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(200)
      .optional()
      .describe("Max results (default 50)"),
    cursor: z
      .string()
      .optional()
      .describe("Pass next_cursor from previous response"),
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

// ── Create Risk ───────────────────────────────────────────────────────────

server.tool(
  "create_risk",
  "Flag a risk on a project. Mitigation is due in 24 hours by default.",
  {
    project_id: z.string().uuid().describe("Project UUID"),
    title: z.string().describe("Short risk title"),
    severity: z
      .enum(["low", "medium", "high", "critical"])
      .describe("Risk severity"),
    category: z
      .enum([
        "merchant_dependency",
        "external_dependency",
        "internal_dependency",
        "project_viability",
      ])
      .optional()
      .describe("Risk category (default: merchant_dependency)"),
    description: z.string().optional().describe("Detailed description"),
    mitigation_plan: z.string().optional().describe("Planned mitigation"),
    assigned_to: z
      .string()
      .uuid()
      .optional()
      .describe("User UUID to own this risk"),
  },
  async (params) => {
    const data = await api("/risks", {
      method: "POST",
      body: JSON.stringify(params),
    });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Tasks ─────────────────────────────────────────────────────────────────

server.tool(
  "create_task",
  "Add an ad-hoc task underneath a checklist item. Tasks don't count toward project progress — they're work items for the team.",
  {
    checklist_item_id: z
      .string()
      .uuid()
      .describe("Checklist item UUID this task belongs to"),
    title: z.string().describe("Task title"),
    description: z.string().optional(),
    assigned_to: z.string().uuid().optional().describe("User UUID to assign"),
    due_date: z.string().optional().describe("YYYY-MM-DD"),
    is_client_visible: z
      .boolean()
      .optional()
      .describe("Show this task to the merchant on their portal (default false)"),
  },
  async (params) => {
    const data = await api("/tasks", {
      method: "POST",
      body: JSON.stringify(params),
    });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "update_task",
  "Update a task's status, title, assignee, or due date.",
  {
    task_id: z.string().uuid().describe("Task UUID"),
    status: z
      .enum(["open", "in_progress", "done"])
      .optional()
      .describe("New status"),
    title: z.string().optional(),
    description: z.string().nullable().optional(),
    assigned_to: z.string().uuid().nullable().optional(),
    due_date: z.string().nullable().optional().describe("YYYY-MM-DD or null"),
    is_client_visible: z
      .boolean()
      .optional()
      .describe("Show this task to the merchant on their portal"),
  },
  async ({ task_id, ...patch }) => {
    const data = await api(`/tasks/${task_id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "delete_task",
  "Delete a task permanently.",
  { task_id: z.string().uuid().describe("Task UUID") },
  async ({ task_id }) => {
    const data = await api(`/tasks/${task_id}`, { method: "DELETE" });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Comments ──────────────────────────────────────────────────────────────

server.tool(
  "add_comment",
  "Post a comment on a checklist item.",
  {
    checklist_item_id: z
      .string()
      .uuid()
      .describe("Checklist item UUID"),
    comment: z.string().describe("Comment text"),
    user_name: z
      .string()
      .optional()
      .describe("Display name for the comment author (default: API)"),
  },
  async ({ checklist_item_id, ...body }) => {
    const data = await api(`/checklists/${checklist_item_id}/comments`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "list_comments",
  "List recent comments on a checklist item.",
  {
    checklist_item_id: z
      .string()
      .uuid()
      .describe("Checklist item UUID"),
  },
  async ({ checklist_item_id }) => {
    const data = await api(`/checklists/${checklist_item_id}/comments`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

// ── Archive & Transfer ────────────────────────────────────────────────────

server.tool(
  "archive_project",
  "Archive a project (removes it from dashboards) or restore an archived one.",
  {
    id: z.string().uuid().describe("Project UUID"),
    archive: z
      .boolean()
      .optional()
      .describe("true to archive (default), false to restore"),
  },
  async ({ id, archive }) => {
    const data = await api(`/projects/${id}/archive`, {
      method: "POST",
      body: JSON.stringify({ archive: archive !== false }),
    });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  },
);

server.tool(
  "transfer_project",
  "Transfer a project to the next team in the pipeline. The receiving team must accept it.",
  {
    id: z.string().uuid().describe("Project UUID"),
    assignee_id: z
      .string()
      .uuid()
      .optional()
      .describe("User UUID to assign as the new owner"),
    notes: z
      .string()
      .optional()
      .describe("Handover notes for the receiving team"),
  },
  async ({ id, ...body }) => {
    const data = await api(`/projects/${id}/transfer`, {
      method: "POST",
      body: JSON.stringify(body),
    });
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
      .describe(
        "Event types to subscribe to (default: all). Options: project.created, project.updated, project.state_changed, checklist.completed, checklist.updated, risk.created, risk.resolved, *",
      ),
  },
  async (params) => {
    const data = await api("/webhooks", {
      method: "POST",
      body: JSON.stringify(params),
    });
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

// ── Resources ──────────────────────────────────────────────────────────────

server.resource(
  "openapi-spec",
  "openapi://spec",
  {
    description: "The full OpenAPI 3.0 specification for the Handover API",
    mimeType: "application/json",
  },
  async () => {
    const data = await api("/openapi");
    return {
      contents: [
        {
          uri: "openapi://spec",
          text: JSON.stringify(data, null, 2),
          mimeType: "application/json",
        },
      ],
    };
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
