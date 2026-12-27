# Handover MCP Server

Lets AI agents (Claude, Cursor, etc.) manage Handover projects, checklists, risks, webhooks, and Buddy AI agents via the [Model Context Protocol](https://modelcontextprotocol.io).

## Quick start

You need **Node 18+** and an API key from Handover → Settings → API Keys.

```bash
HANDOVER_API_KEY=hk_live_... HANDOVER_BASE_URL=https://your-instance.up.railway.app npx handover-mcp-server
```

That's it — the server starts on stdio and your agent can call it.

## Agent setup

### Claude Desktop

Add to your Claude Desktop config:
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "handover": {
      "command": "npx",
      "args": ["-y", "handover-mcp-server"],
      "env": {
        "HANDOVER_API_KEY": "hk_live_...",
        "HANDOVER_BASE_URL": "https://your-instance.up.railway.app"
      }
    }
  }
}
```

### Claude Code

Add to `.mcp.json` in your project root:

```json
{
  "mcpServers": {
    "handover": {
      "command": "npx",
      "args": ["-y", "handover-mcp-server"],
      "env": {
        "HANDOVER_API_KEY": "hk_live_...",
        "HANDOVER_BASE_URL": "https://your-instance.up.railway.app"
      }
    }
  }
}
```

### Cursor

Add to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "handover": {
      "command": "npx",
      "args": ["-y", "handover-mcp-server"],
      "env": {
        "HANDOVER_API_KEY": "hk_live_...",
        "HANDOVER_BASE_URL": "https://your-instance.up.railway.app"
      }
    }
  }
}
```

## Available tools

### Projects

| Tool | Description |
|------|-------------|
| `list_projects` | List projects with optional filters (state, updated_since, archived) |
| `get_project` | Get a project by UUID or external_id, with checklist summary |
| `create_project` | Create or upsert a project (idempotent via external_id) |
| `update_project` | Update project fields — state, owner, dates, notes, etc. |
| `archive_project` | Archive a project or restore an archived one |
| `transfer_project` | Transfer a project to the next team in the pipeline |

### Checklists & Tasks

| Tool | Description |
|------|-------------|
| `list_checklist` | List all checklist items for a project with completion counts |
| `get_checklist_item` | Get a checklist item with its sub-tasks |
| `update_checklist_item` | Mark complete, change status, or set due date |
| `create_task` | Create a task under a checklist item |
| `update_task` | Update a task's status, title, assignee, or due date |
| `delete_task` | Delete a task permanently |

### Comments

| Tool | Description |
|------|-------------|
| `add_comment` | Post a comment on a checklist item |
| `list_comments` | List recent comments on a checklist item |

### Risks

| Tool | Description |
|------|-------------|
| `list_risks` | List project risks, filter by project and/or status |
| `create_risk` | Flag a risk on a project (mitigation due in 24h by default) |
| `update_risk` | Update status (open/mitigating/resolved), severity, or mitigation plan |

### Portal (Customer-facing)

| Tool | Description |
|------|-------------|
| `list_portal_chat` | List chat messages between merchant and internal team |
| `send_portal_chat` | Send a message to the merchant via portal chat |
| `list_portal_uploads` | List documents uploaded via the customer portal |
| `portal_sign_off` | Record a document sign-off for a project |

### BRD (Business Requirements Document)

| Tool | Description |
|------|-------------|
| `get_brd` | Get BRD fields and responses for a project |
| `submit_brd` | Save or submit BRD responses ({field_id: value} pairs) |

### Jira

| Tool | Description |
|------|-------------|
| `list_jira_tickets` | List Jira tickets linked to a project |
| `create_jira_ticket` | Create a Jira ticket linked to a project |

### Meetings

| Tool | Description |
|------|-------------|
| `list_meetings` | List meetings scheduled for a project |
| `create_meeting` | Schedule a meeting with optional video call link |

### Emails

| Tool | Description |
|------|-------------|
| `list_project_emails` | List emails captured for a project |

### Notifications

| Tool | Description |
|------|-------------|
| `send_notification` | Send an in-app notification to a team member |

### Buddy — Proposals

| Tool | Description |
|------|-------------|
| `list_proposals` | List agent proposals (open/applied/dismissed), filter by status or project |
| `approve_proposal` | Approve a proposal — executes the proposed action |
| `dismiss_proposal` | Dismiss a proposal without executing, with optional reason |
| `run_agents` | Trigger the proposal engine — scans all active projects and creates proposals |

### Buddy — Agents

| Tool | Description |
|------|-------------|
| `list_agents` | List configured Buddy agents with triggers, actions, and enabled state |
| `update_agent` | Enable/disable an agent, change triggers, allowed actions, or instructions |

### Buddy — Chat & Actions

| Tool | Description |
|------|-------------|
| `buddy_chat` | Send a message to Buddy and get an AI response about projects, risks, checklists |
| `buddy_brief` | Get Buddy's daily brief — summary of what needs attention across all projects |
| `buddy_actions` | Execute a Buddy action (transfer, flag risk, update field, etc.) on a project |

### Activity & Teams

| Tool | Description |
|------|-------------|
| `list_activity` | Cursor-paginated activity logs (filterable by project) |
| `list_teams` | List all teams in the workspace |
| `list_users` | List all team members with name, email, and team |

### Webhooks

| Tool | Description |
|------|-------------|
| `list_webhooks` | List registered webhook endpoints |
| `create_webhook` | Register a webhook endpoint |
| `delete_webhook` | Remove a webhook |

## Resources

- `openapi://spec` — The full OpenAPI 3.0 specification

## Webhook events

When you register a webhook via `create_webhook`, you can subscribe to:

| Event | Fires when |
|-------|-----------|
| `project.created` | A new project was created |
| `project.updated` | A project field changed |
| `project.state_changed` | Project state changed (e.g. not_started → in_progress) |
| `checklist.completed` | A checklist step was marked complete |
| `checklist.updated` | A checklist step was updated |
| `risk.created` | A new risk was flagged |
| `risk.resolved` | A risk was resolved |
| `*` | All events |

Each delivery includes an `X-Handover-Signature` header (HMAC-SHA256) for verification.

## Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `HANDOVER_API_KEY` | Yes | Your `hk_live_...` API key |
| `HANDOVER_BASE_URL` | Yes | Your Handover instance URL (e.g. `https://your-app.up.railway.app`) |
