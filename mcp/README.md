# Handover MCP Server

Lets AI agents (Claude, Cursor, etc.) manage Handover projects, checklists, risks, and webhooks via the [Model Context Protocol](https://modelcontextprotocol.io).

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

| Tool | Description |
|------|-------------|
| `list_projects` | List projects with optional filters |
| `get_project` | Get a project by ID or external_id |
| `create_project` | Create or upsert a project |
| `update_project` | Update project fields |
| `list_checklist` | List checklist items for a project |
| `get_checklist_item` | Get a checklist item with sub-tasks |
| `update_checklist_item` | Mark complete, change status/due date |
| `list_activity` | Cursor-paginated activity logs |
| `list_teams` | List workspace teams |
| `list_risks` | List project risks |
| `list_users` | List team members |
| `list_webhooks` | List registered webhooks |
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
