import { createFileRoute } from "@tanstack/react-router";
import { apiCors } from "@/lib/api-keys.server";
import { WEBHOOK_EVENTS } from "@/lib/webhooks.server";

// No auth required — the spec is public

const spec = {
  openapi: "3.0.3",
  info: {
    title: "Handover API",
    version: "1.0.0",
    description:
      "REST API for managing merchant onboarding projects, checklists, teams, risks, activity logs, and webhooks. Authenticate with a Bearer API key (prefix `hk_live_`).",
  },
  servers: [{ url: "/api/public/v1", description: "Current environment" }],
  security: [{ apiKey: [] }],
  components: {
    securitySchemes: {
      apiKey: {
        type: "http" as const,
        scheme: "bearer",
        description: "API key with `hk_live_` prefix",
      },
    },
    schemas: {
      Error: {
        type: "object" as const,
        properties: {
          error: { type: "string" as const },
        },
      },
      Project: {
        type: "object" as const,
        properties: {
          id: { type: "string" as const, format: "uuid" },
          merchant_name: { type: "string" as const },
          mid: { type: "string" as const },
          external_id: { type: "string" as const, nullable: true },
          project_state: { type: "string" as const, enum: ["not_started", "in_progress", "on_hold", "blocked", "live"] },
          go_live_percent: { type: "number" as const, nullable: true },
          arr: { type: "number" as const, nullable: true },
          kick_off_date: { type: "string" as const, format: "date", nullable: true },
          expected_go_live_date: { type: "string" as const, format: "date", nullable: true },
          go_live_date: { type: "string" as const, format: "date", nullable: true },
          updated_at: { type: "string" as const, format: "date-time" },
        },
      },
      ChecklistItem: {
        type: "object" as const,
        properties: {
          id: { type: "string" as const, format: "uuid" },
          title: { type: "string" as const },
          completed: { type: "boolean" as const, nullable: true },
          completed_at: { type: "string" as const, format: "date-time", nullable: true },
          status: { type: "string" as const, nullable: true },
          stage: { type: "string" as const, nullable: true },
          owner_team: { type: "string" as const },
          due_date: { type: "string" as const, format: "date", nullable: true },
          sort_order: { type: "number" as const, nullable: true },
          is_task: { type: "boolean" as const },
          sla_days: { type: "number" as const, nullable: true },
          created_at: { type: "string" as const, format: "date-time" },
        },
      },
      ActivityLog: {
        type: "object" as const,
        properties: {
          id: { type: "string" as const, format: "uuid" },
          action_type: { type: "string" as const },
          category: { type: "string" as const },
          description: { type: "string" as const },
          entity_type: { type: "string" as const, nullable: true },
          entity_id: { type: "string" as const, nullable: true },
          user_name: { type: "string" as const, nullable: true },
          status: { type: "string" as const },
          metadata: { type: "object" as const, nullable: true },
          created_at: { type: "string" as const, format: "date-time" },
        },
      },
      Team: {
        type: "object" as const,
        properties: {
          id: { type: "string" as const, format: "uuid" },
          name: { type: "string" as const },
          slug: { type: "string" as const },
          color: { type: "string" as const },
          is_active: { type: "boolean" as const },
          is_system: { type: "boolean" as const },
          sort_order: { type: "number" as const },
        },
      },
      Risk: {
        type: "object" as const,
        properties: {
          id: { type: "string" as const, format: "uuid" },
          project_id: { type: "string" as const, format: "uuid" },
          title: { type: "string" as const },
          description: { type: "string" as const, nullable: true },
          category: { type: "string" as const },
          severity: { type: "string" as const, enum: ["low", "medium", "high", "critical"] },
          status: { type: "string" as const, enum: ["open", "mitigating", "resolved"] },
          escalated: { type: "boolean" as const },
          assigned_to: { type: "string" as const, nullable: true },
          mitigation_plan: { type: "string" as const, nullable: true },
          created_at: { type: "string" as const, format: "date-time" },
        },
      },
      User: {
        type: "object" as const,
        properties: {
          id: { type: "string" as const, format: "uuid" },
          name: { type: "string" as const },
          email: { type: "string" as const, format: "email" },
          team: { type: "string" as const },
        },
      },
      Webhook: {
        type: "object" as const,
        properties: {
          id: { type: "string" as const, format: "uuid" },
          url: { type: "string" as const, format: "uri" },
          events: {
            type: "array" as const,
            items: { type: "string" as const, enum: [...WEBHOOK_EVENTS, "*"] },
          },
          active: { type: "boolean" as const },
          created_at: { type: "string" as const, format: "date-time" },
        },
      },
    },
    parameters: {
      projectIdQuery: {
        name: "project_id",
        in: "query" as const,
        schema: { type: "string" as const, format: "uuid" },
        description: "Filter by project ID",
      },
      limitQuery: {
        name: "limit",
        in: "query" as const,
        schema: { type: "integer" as const, minimum: 1, maximum: 500, default: 50 },
      },
    },
  },
  paths: {
    "/projects": {
      get: {
        operationId: "listProjects",
        summary: "List projects",
        tags: ["Projects"],
        parameters: [
          { name: "updated_since", in: "query", schema: { type: "string", format: "date-time" } },
          { name: "limit", in: "query", schema: { type: "integer", default: 100, maximum: 500 } },
        ],
        responses: {
          "200": { description: "List of projects", content: { "application/json": { schema: { type: "object", properties: { projects: { type: "array", items: { $ref: "#/components/schemas/Project" } } } } } } },
          "401": { description: "Invalid API key", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
        },
      },
      post: {
        operationId: "createProject",
        summary: "Create or upsert a project",
        tags: ["Projects"],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["merchant_name"],
                properties: {
                  merchant_name: { type: "string" },
                  external_id: { type: "string" },
                  mid: { type: "string" },
                  contact_email: { type: "string", format: "email" },
                  platform: { type: "string" },
                  category: { type: "string" },
                  arr: { type: "number" },
                  kick_off_date: { type: "string", format: "date" },
                  expected_go_live_date: { type: "string", format: "date" },
                  owner_email: { type: "string", format: "email" },
                  custom_fields: { type: "object", additionalProperties: true },
                  allow_duplicate: { type: "boolean" },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Project created" },
          "200": { description: "Project updated (upsert on external_id)" },
          "409": { description: "Duplicate merchant name" },
        },
      },
    },
    "/projects/{id}": {
      get: {
        operationId: "getProject",
        summary: "Get a project by ID or external_id",
        tags: ["Projects"],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": { description: "Project details with checklist summary" },
          "404": { description: "Not found" },
        },
      },
      patch: {
        operationId: "updateProject",
        summary: "Update a project",
        tags: ["Projects"],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        requestBody: { content: { "application/json": { schema: { type: "object" } } } },
        responses: { "200": { description: "Updated" }, "404": { description: "Not found" } },
      },
    },
    "/checklists": {
      get: {
        operationId: "listChecklist",
        summary: "List checklist items for a project",
        tags: ["Checklists"],
        parameters: [
          { name: "project_id", in: "query", required: true, schema: { type: "string", format: "uuid" }, description: "Project ID" },
        ],
        responses: {
          "200": {
            description: "Checklist items with completion summary",
            content: { "application/json": { schema: { type: "object", properties: { project_id: { type: "string" }, total: { type: "integer" }, completed: { type: "integer" }, items: { type: "array", items: { $ref: "#/components/schemas/ChecklistItem" } } } } } },
          },
        },
      },
    },
    "/checklists/{itemId}": {
      get: {
        operationId: "getChecklistItem",
        summary: "Get a checklist item with its tasks",
        tags: ["Checklists"],
        parameters: [{ name: "itemId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Item with tasks" }, "404": { description: "Not found" } },
      },
      patch: {
        operationId: "updateChecklistItem",
        summary: "Update a checklist item (mark complete, change status/due date)",
        tags: ["Checklists"],
        parameters: [{ name: "itemId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  completed: { type: "boolean" },
                  completed_by: { type: "string" },
                  status: { type: "string" },
                  due_date: { type: "string", format: "date", nullable: true },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Updated" }, "404": { description: "Not found" } },
      },
    },
    "/activity": {
      get: {
        operationId: "listActivity",
        summary: "List activity logs (cursor-paginated)",
        tags: ["Activity"],
        parameters: [
          { name: "project_id", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "entity_type", in: "query", schema: { type: "string" } },
          { name: "since", in: "query", schema: { type: "string", format: "date-time" } },
          { name: "limit", in: "query", schema: { type: "integer", default: 50, maximum: 200 } },
          { name: "cursor", in: "query", schema: { type: "string", format: "date-time" }, description: "Pass next_cursor from previous response" },
        ],
        responses: {
          "200": {
            description: "Activity log entries",
            content: { "application/json": { schema: { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/ActivityLog" } }, next_cursor: { type: "string", nullable: true }, has_more: { type: "boolean" } } } } },
          },
        },
      },
    },
    "/teams": {
      get: {
        operationId: "listTeams",
        summary: "List teams in the workspace",
        tags: ["Teams"],
        responses: {
          "200": {
            description: "List of teams",
            content: { "application/json": { schema: { type: "object", properties: { teams: { type: "array", items: { $ref: "#/components/schemas/Team" } } } } } },
          },
        },
      },
    },
    "/risks": {
      get: {
        operationId: "listRisks",
        summary: "List project risks",
        tags: ["Risks"],
        parameters: [
          { name: "project_id", in: "query", schema: { type: "string", format: "uuid" } },
          { name: "status", in: "query", schema: { type: "string", enum: ["open", "mitigating", "resolved"] } },
          { name: "limit", in: "query", schema: { type: "integer", default: 50, maximum: 200 } },
        ],
        responses: {
          "200": { description: "List of risks", content: { "application/json": { schema: { type: "object", properties: { risks: { type: "array", items: { $ref: "#/components/schemas/Risk" } } } } } } },
        },
      },
    },
    "/users": {
      get: {
        operationId: "listUsers",
        summary: "List team members",
        tags: ["Users"],
        responses: {
          "200": { description: "List of users", content: { "application/json": { schema: { type: "object", properties: { users: { type: "array", items: { $ref: "#/components/schemas/User" } } } } } } },
        },
      },
    },
    "/webhooks": {
      get: {
        operationId: "listWebhooks",
        summary: "List registered webhooks",
        tags: ["Webhooks"],
        responses: {
          "200": { description: "Webhooks with available events", content: { "application/json": { schema: { type: "object", properties: { webhooks: { type: "array", items: { $ref: "#/components/schemas/Webhook" } }, available_events: { type: "array", items: { type: "string" } } } } } } },
        },
      },
      post: {
        operationId: "createWebhook",
        summary: "Register a webhook endpoint",
        tags: ["Webhooks"],
        description: "Requires `webhooks` scope. The response includes a signing secret — store it securely, it won't be shown again.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["url"],
                properties: {
                  url: { type: "string", format: "uri", description: "HTTPS endpoint to receive events" },
                  events: { type: "array", items: { type: "string", enum: [...WEBHOOK_EVENTS, "*"] }, default: ["*"] },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Webhook created with signing secret" } },
      },
      delete: {
        operationId: "deleteWebhook",
        summary: "Delete a webhook",
        tags: ["Webhooks"],
        parameters: [{ name: "id", in: "query", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Deleted" } },
      },
    },
    "/health": {
      get: {
        operationId: "healthCheck",
        summary: "Health check",
        tags: ["System"],
        security: [],
        responses: { "200": { description: "Service is healthy" } },
      },
    },
    "/openapi.json": {
      get: {
        operationId: "getOpenApiSpec",
        summary: "OpenAPI 3.0 specification",
        tags: ["System"],
        security: [],
        responses: { "200": { description: "This specification" } },
      },
    },
  },
};

async function handler(): Promise<Response> {
  return new Response(JSON.stringify(spec, null, 2), {
    headers: {
      ...apiCors,
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

export const Route = createFileRoute("/api/public/v1/openapi")({
  server: {
    handlers: {
      GET: handler,
      OPTIONS: async () => new Response(null, { headers: apiCors }),
    },
  },
});
