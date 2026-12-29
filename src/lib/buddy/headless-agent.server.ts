/**
 * Headless agent runner — executes an agent conversation without a browser.
 *
 * Uses the same read tools, action tools, and agentic loop as the interactive
 * Buddy chat, but runs server-side as a scheduled job. Each agent run becomes
 * a conversation thread stored in chat_messages, so agents and chat share one
 * history and one action system.
 *
 * This is the bridge toward full architecture unification (P3): agents stop
 * being a separate proposal system and become scheduled Buddy conversations.
 */

import { aiClient, BACKGROUND_MODEL } from "@/lib/ai-gateway.server";
import type Anthropic from "@anthropic-ai/sdk";
import { buildReadToolDefs, runReadTool, READ_TOOL_NAMES } from "@/lib/buddy/read-tools.server";
import {
  ALL_ACTION_TOOL_DEFS,
  getAnyAction,
  actionRequires,
  actionIsPortfolioOnly,
} from "@/lib/buddy/registry.server";
import { DEFAULT_BULK_LIMIT, isActionError } from "@/lib/buddy/actions.server";
import { loadBuddySettings } from "@/lib/buddy/settings.server";
import type { BuddyCaller } from "@/lib/buddy/scope.server";
import { todayIso } from "@/lib/buddy/scope.server";
import { teamNameMap } from "@/lib/buddy/setup-read.server";
import { adminClient } from "@/lib/tenant-integrations.server";
import { drainQueue } from "@/lib/workflows.server";

const MAX_ROUNDS = 8;

export interface HeadlessActionResult {
  name: string;
  params: Record<string, unknown>;
  success: boolean;
  message: string;
  link?: { label: string; href: string };
}

export interface HeadlessResult {
  conversationId: string;
  actions: HeadlessActionResult[];
  summary: string;
}

function buildSyntheticRequest(origin: string, tenantId: string): Request {
  return new Request(`${origin}/api/public/headless-agent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-headless-agent": "true",
      "x-cron-token": process.env["CRON_SECRET"] ?? process.env["LOVABLE_CRON_SECRET"] ?? "",
    },
    body: JSON.stringify({ tenant_id: tenantId }),
  });
}

/**
 * Execute an action tool call directly, using the same execute path as ai-actions.ts.
 */
async function executeAction(
  caller: BuddyCaller,
  actionName: string,
  params: Record<string, any>,
  syntheticReq: Request,
  bulkLimit: number,
): Promise<HeadlessActionResult> {
  const def = getAnyAction(actionName);
  if (!def) {
    return { name: actionName, params, success: false, message: `Unknown action: ${actionName}` };
  }

  if (def.requires === "admin" && !caller.roles.includes("admin")) {
    return { name: actionName, params, success: false, message: `${def.label} requires admin role.` };
  }
  if (caller.ownScopeOnly && (def as { portfolioOnly?: boolean }).portfolioOnly) {
    return { name: actionName, params, success: false, message: `${def.label} is a portfolio-only action.` };
  }

  const ctx = { req: syntheticReq, bulkLimit };

  try {
    const outcome = await def.execute(caller, params, ctx);

    // Log to activity_logs, same as ai-actions.ts
    const loggedParams = def.redactParams ? def.redactParams(params) : params;
    void caller.client.from("activity_logs").insert({
      tenant_id: caller.tenantId,
      user_id: caller.userId,
      user_name: caller.name,
      action_type: "ai",
      category: outcome.log.category,
      description: outcome.log.description,
      entity_type: outcome.log.entityType,
      entity_id: outcome.log.entityId,
      metadata: {
        action: actionName,
        params: loggedParams,
        result: { message: outcome.message },
        undo: outcome.undo,
        log_category: outcome.log.category,
        via: "headless_agent",
      },
      status: "success",
    });

    // Mark matching open proposals as resolved
    const projectId = params?.project_id;
    if (projectId) {
      void caller.client
        .from("buddy_proposals" as any)
        .update({ status: "applied" } as any)
        .eq("tenant_id", caller.tenantId)
        .eq("action_name", actionName)
        .eq("project_id", projectId)
        .eq("status", "open");
    }

    // Drain workflow queue so downstream automations fire
    void drainQueue(syntheticReq, caller.tenantId).catch((err) =>
      console.error("headless-agent workflow drain:", (err as Error).message),
    );

    return {
      name: actionName,
      params,
      success: true,
      message: outcome.message,
      link: outcome.link,
    };
  } catch (err) {
    const message = isActionError(err) ? err.message : `Action failed: ${(err as Error).message}`;

    void caller.client.from("activity_logs").insert({
      tenant_id: caller.tenantId,
      user_id: caller.userId,
      user_name: caller.name,
      action_type: "ai",
      category: "api",
      description: `Headless agent couldn't ${actionName.replace(/_/g, " ")}: ${message}`,
      metadata: { action: actionName, params, via: "headless_agent" },
      status: "error",
    });

    return { name: actionName, params, success: false, message };
  }
}

/**
 * Run a headless agent conversation.
 *
 * @param caller - The BuddyCaller (typically a system caller)
 * @param agentName - The agent's display name (e.g., "Delivery Agent")
 * @param systemInstructions - Agent-specific system prompt additions
 * @param userPrompt - The initial user message (project context, what to analyze)
 * @param opts - Optional configuration
 */
export async function runHeadlessAgent(
  caller: BuddyCaller,
  agentName: string,
  systemInstructions: string,
  userPrompt: string,
  opts?: {
    conversationId?: string;
    autoExecuteActions?: boolean;
    origin?: string;
  },
): Promise<HeadlessResult> {
  const conversationId = opts?.conversationId || crypto.randomUUID();
  const autoExec = opts?.autoExecuteActions ?? false;
  const origin = opts?.origin || process.env["RAILWAY_PUBLIC_DOMAIN"]
    ? `https://${process.env["RAILWAY_PUBLIC_DOMAIN"]}`
    : "http://localhost:5173";
  const admin = adminClient();

  const settings = await loadBuddySettings(caller);
  const bulkLimit = settings.bulk_limit || DEFAULT_BULK_LIMIT;
  const disabledActions = new Set(settings.disabled_actions || []);
  const syntheticReq = buildSyntheticRequest(origin, caller.tenantId);

  const teamNames = await teamNameMap(caller).catch(() => ({} as Record<string, string>));
  const stageSlugs = [...Object.keys(teamNames), "completed"];
  const readTools = buildReadToolDefs(stageSlugs);

  const actionTools = autoExec
    ? ALL_ACTION_TOOL_DEFS.filter((t) => {
        const name = t.function.name as string;
        if (disabledActions.has(name)) return false;
        if (actionRequires(name) === "admin" && !caller.roles.includes("admin")) return false;
        if (caller.ownScopeOnly && actionIsPortfolioOnly(name)) return false;
        return true;
      })
    : [];

  const tools = [...readTools, ...actionTools];

  const anthropicTools: Anthropic.Tool[] = tools.map((t) => ({
    name: t.function.name as string,
    description: t.function.description as string,
    input_schema: t.function.parameters as Anthropic.Tool.InputSchema,
  }));

  const system = [
    `You are ${agentName}, a background agent inside Handover. Today is ${todayIso()}.`,
    `You run as a scheduled job, analyzing projects and taking actions.`,
    systemInstructions,
    `Use the read tools to gather data before making decisions. Be precise and factual.`,
    autoExec
      ? `You may execute actions directly. Only act when you are confident the change is correct. Each action runs immediately with no human approval step.`
      : `You are in read-only mode. Analyze and report findings but do not execute actions.`,
  ].filter(Boolean).join("\n");

  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: userPrompt },
  ];

  const executedActions: HeadlessActionResult[] = [];
  let summary = "";

  void admin.from("chat_messages").insert({
    user_id: "system",
    conversation_id: conversationId,
    role: "user",
    content: userPrompt,
    tenant_id: caller.tenantId,
    metadata: { agent: agentName, headless: true },
  });

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const response = await aiClient().messages.create({
      model: BACKGROUND_MODEL,
      max_tokens: 4096,
      system,
      messages,
      tools: anthropicTools,
      tool_choice: { type: "auto" },
    });

    const toolCalls = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
    );
    const textBlocks = response.content.filter(
      (b): b is Anthropic.TextBlock => b.type === "text",
    );

    if (textBlocks.length > 0) {
      summary = textBlocks.map((b) => b.text).join("\n");
    }

    void admin.from("chat_messages").insert({
      user_id: "system",
      conversation_id: conversationId,
      role: "assistant",
      content: summary || "(tool calls)",
      tenant_id: caller.tenantId,
      metadata: {
        agent: agentName,
        headless: true,
        tool_calls: toolCalls.map((tc) => ({ name: tc.name, id: tc.id })),
      },
    });

    if (toolCalls.length === 0 || response.stop_reason === "end_turn") break;

    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    for (const tc of toolCalls) {
      const args = tc.input as Record<string, any>;
      let result: string;

      if (READ_TOOL_NAMES.has(tc.name)) {
        const readResult = await runReadTool(caller, tc.name, args);
        result = JSON.stringify(readResult.data);
      } else if (autoExec && getAnyAction(tc.name)) {
        const actionResult = await executeAction(caller, tc.name, args, syntheticReq, bulkLimit);
        executedActions.push(actionResult);
        result = JSON.stringify({
          success: actionResult.success,
          message: actionResult.message,
          ...(actionResult.link ? { link: actionResult.link } : {}),
        });
      } else {
        result = JSON.stringify({ error: `Unknown tool: ${tc.name}` });
      }

      toolResults.push({ type: "tool_result", tool_use_id: tc.id, content: result });
    }

    messages.push({ role: "assistant", content: response.content });
    messages.push({ role: "user", content: toolResults });
  }

  void admin.from("chat_messages").insert({
    user_id: "system",
    conversation_id: conversationId,
    role: "assistant",
    content: `[Agent run complete] ${summary}`,
    tenant_id: caller.tenantId,
    metadata: {
      agent: agentName,
      headless: true,
      final: true,
      actions_executed: executedActions.length,
      actions_succeeded: executedActions.filter((a) => a.success).length,
    },
  });

  return { conversationId, actions: executedActions, summary };
}
