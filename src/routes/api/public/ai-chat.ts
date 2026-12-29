import { createFileRoute } from "@tanstack/react-router";
import {
  buddyCaller,
  corsHeaders,
  json,
  STAGE_LABELS,
  STATE_LABELS,
  todayIso,
} from "@/lib/buddy/scope.server";
import {
  buildReadToolDefs,
  READ_TOOL_NAMES,
  runReadTool,
  type BuddySource,
} from "@/lib/buddy/read-tools.server";
import { buildReportToolDef, runReportTool } from "@/lib/buddy/report-tool.server";
import {
  ALL_ACTION_TOOL_DEFS as ACTION_TOOL_DEFS,
  actionRequires,
  actionIsPortfolioOnly,
  getAnyAction,
} from "@/lib/buddy/registry.server";
import { SETUP_TOOL_DEF, runSetupTool, teamNameMap } from "@/lib/buddy/setup-read.server";
import { hasRole } from "@/lib/buddy/setup-catalog.server";
import { DEFAULT_LABELS } from "@/data/defaultLabels";
import { loadBuddySettings } from "@/lib/buddy/settings.server";
import { drainQueue } from "@/lib/workflows.server";
import { UNDO_WINDOW_MS } from "@/lib/buddy/actions.server";
import { aiStream, BUDDY_MODEL } from "@/lib/ai-gateway.server";
import { checkAiLimit, isProductEnabled, recordUsage, getTenantAiModel } from "@/lib/ai-usage.server";
import Anthropic from "@anthropic-ai/sdk";

/**
 * Buddy's conversation endpoint.
 *
 * The model loop runs here. When the model asks to read data, the server runs
 * the read tool against the caller's workspace and loops; when it proposes a
 * change, the proposal goes back to the browser, which shows an approval card.
 * Nothing about scope or permissions is taken from the request body.
 *
 * Streams server-sent events, one JSON object per event:
 *   { type: "step", label }          what Buddy is doing ("Read Urban Threads")
 *   { type: "sources", items }       projects and data behind the answer
 *   { type: "report", report }       a table and chart built for the user
 *   { type: "delta", content }       answer text
 *   { type: "actions", calls }       proposed changes, for approval
 *   { type: "error", message }
 * followed by `data: [DONE]`.
 */

const MODEL = BUDDY_MODEL;
const MAX_ROUNDS = 15;
const TOOL_RESULT_LIMIT = 48_000;

interface ClientMessage {
  role: "user" | "assistant";
  content: string;
}

interface PageContext {
  path?: string;
  projectId?: string | null;
}

interface Mention {
  kind: "project" | "person" | "item";
  id: string;
  name: string;
}

const PAGE_NAMES: Record<string, string> = {
  dashboard: "the dashboard",
  projects: "the projects list",
  risks: "the risks page",
  reports: "reports",
  settings: "settings",
  "go-live": "the go-live tracker",
  emails: "emails",
  archived: "archived projects",
};

const isReadTool = (name: string) =>
  READ_TOOL_NAMES.has(name) ||
  name === "build_report" ||
  name === SETUP_TOOL_DEF.function.name;

/** Keys whose renamed values Buddy should use when it talks. */
const TERM_KEYS = [
  "org_name",
  "field_merchant_name",
  "field_mid",
  "field_arr",
  "field_platform",
  "field_category",
  "field_integration_type",
  "field_sales_spoc",
  "field_assigned_owner",
  "field_expected_go_live_date",
  "field_go_live_percent",
  "state_not_started",
  "state_on_hold",
  "state_in_progress",
  "state_live",
  "state_blocked",
  "stage_mint",
  "stage_integration",
  "stage_ms",
  "responsibility_internal",
  "responsibility_external",
];

/** How this workspace names things, so answers use its words rather than the defaults. */
async function terminologyLine(
  caller: NonNullable<Awaited<ReturnType<typeof buddyCaller>>>,
): Promise<string> {
  const [{ data }, teams] = await Promise.all([
    caller.client
      .from("app_settings")
      .select("key, value")
      .eq("tenant_id", caller.tenantId)
      .in("key", TERM_KEYS),
    teamNameMap(caller),
  ]);
  const renamed = ((data || []) as { key: string; value: string }[])
    .filter((r) => r.value && r.value !== DEFAULT_LABELS[r.key])
    .map((r) => `"${DEFAULT_LABELS[r.key] || r.key}" is called "${r.value}"`);
  const allSlugs = Object.keys(teams);
  const teamLine = `Teams, in handoff order: ${allSlugs.map((s) => teams[s]).join(" → ")}.`;
  return `This workspace's own words — use them in answers instead of the defaults. ${teamLine}${renamed.length ? ` ${renamed.join("; ")}.` : ""}`;
}

async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(req) });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405, corsHeaders(req));

  const caller = await buddyCaller(req);
  if (!caller) return json({ error: "Sign in again to use Buddy." }, 401, corsHeaders(req));

  // Product gate + AI usage limit + model selection
  const [buddyEnabled, aiLimit, tenantModel] = await Promise.all([
    isProductEnabled(caller.tenantId, "buddy"),
    checkAiLimit(caller.tenantId),
    getTenantAiModel(caller.tenantId),
  ]);
  if (!buddyEnabled)
    return json({ error: "Buddy is not enabled for this workspace. Contact your administrator." }, 403, corsHeaders(req));
  if (!aiLimit.allowed)
    return json({ error: aiLimit.reason }, 429, corsHeaders(req));
  const model = tenantModel || MODEL;

  const body = (await req.json().catch(() => ({}))) as {
    messages?: ClientMessage[];
    page?: PageContext;
    mentions?: Mention[];
  };
  const history = (body.messages || [])
    .filter(
      (m) =>
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim(),
    )
    .slice(-30);
  if (history.length === 0) return json({ error: "Ask Buddy something first." }, 400, corsHeaders(req));

  const settings = await loadBuddySettings(caller);

  // ── What the user is looking at, resolved here rather than trusted ──────
  let pageLine = "";
  const pageSources: BuddySource[] = [];
  if (body.page?.projectId) {
    const { data } = await caller.client
      .from("projects")
      .select("id, merchant_name, mid, project_state, current_stage, assigned_owner")
      .eq("tenant_id", caller.tenantId)
      .eq("id", body.page.projectId)
      .maybeSingle();
    const p = data as any;
    if (p && (caller.portfolio || p.assigned_owner === caller.userId)) {
      pageLine = `The user has project "${p.merchant_name}" (MID ${p.mid}, project_id=${p.id}, ${STATE_LABELS[p.project_state] || p.project_state}, ${STAGE_LABELS[p.current_stage] || p.current_stage}) open. Questions like "this project" or "why is it slipping" mean this one unless they name another.`;
      pageSources.push({ kind: "project", id: p.id, label: p.merchant_name });
    }
  } else if (body.page?.path) {
    const first = body.page.path.split("/").filter(Boolean)[0] || "dashboard";
    pageLine = `The user is on ${PAGE_NAMES[first] || "the dashboard"}.`;
  }

  const mentionLines = (body.mentions || [])
    .filter((m) => m && m.id && m.name)
    .slice(0, 10)
    .map((m) =>
      m.kind === "project"
        ? `- project "${m.name}" (project_id=${m.id})`
        : m.kind === "item"
          ? `- checklist item "${m.name}" (item_id=${m.id})`
          : `- person "${m.name}" (user_id=${m.id})`,
    );

  const isAdmin = hasRole(caller.roles, "admin");
  const allowedActions = caller.canAct
    ? ACTION_TOOL_DEFS.filter(
        (t) =>
          !settings.disabled_actions.includes(t.function.name) &&
          (actionRequires(t.function.name) !== "admin" || isAdmin) &&
          // Don't offer what the server would refuse: an own-queue role cannot
          // create projects, change them in bulk or hand ownership around.
          !(caller.ownScopeOnly && actionIsPortfolioOnly(t.function.name)),
      )
    : [];
  const [terms, teamNames, proposalContext] = await Promise.all([
    terminologyLine(caller).catch(() => ""),
    teamNameMap(caller).catch(() => ({} as Record<string, string>)),
    (async () => {
      const { data } = await caller.client
        .from("buddy_proposals" as any)
        .select("id, project_id, agent_name, title, action_name, action_params, before_label, after_label, checks, status")
        .eq("tenant_id", caller.tenantId)
        .eq("status", "open")
        .order("created_at", { ascending: false })
        .limit(10);
      const rows = (data || []) as any[];
      if (rows.length === 0) return "";
      const lines = rows.map((r: any) =>
        `- "${r.title}" (action: ${r.action_name}, project_id: ${r.project_id}${r.action_params?.owner_id ? `, suggested owner: ${r.action_params.owner_name} (${r.action_params.owner_id})` : ""}${r.action_params?.to_team ? `, to team: ${r.action_params.to_team}` : ""})`
      );
      return `\nBuddy's agents have ${rows.length} pending proposal${rows.length === 1 ? "" : "s"} waiting for review:\n${lines.join("\n")}\nWhen the user asks about pending changes, proposals, or what agents found, refer to these. When they ask to approve or act on one, use the matching action tool with the params above.`;
    })().catch(() => ""),
  ]);
  const stageSlugs = [...Object.keys(teamNames), "completed"];
  const tools = [...buildReadToolDefs(stageSlugs), SETUP_TOOL_DEF, buildReportToolDef(stageSlugs), ...allowedActions];
  const allowedToolNames = new Set<string>(tools.map((t) => t.function.name as string));
  // The tool definitions are written OpenAI-shaped; the Messages API wants name/input_schema.
  const anthropicTools: Anthropic.Tool[] = tools.map((t) => ({
    name: t.function.name as string,
    description: t.function.description as string,
    input_schema: t.function.parameters as Anthropic.Tool.InputSchema,
  }));

  const system = [
    `You are Buddy, the assistant inside Handover, a tool for tracking merchant onboarding and integration projects. Today is ${todayIso()}.`,
    `You're talking to ${caller.name}. Their scope is ${caller.portfolio ? "every project in their workspace" : "only the projects assigned to them"}.`,
    caller.ownScopeOnly
      ? "They can change the projects assigned to them, once they have accepted them. They cannot create projects, change projects in bulk, or reassign ownership — say so plainly if they ask."
      : "",
    terms,
    pageLine,
    mentionLines.length
      ? `They referred to these specifically; act on them unless they say otherwise:\n${mentionLines.join("\n")}`
      : "",
    settings.instructions ? `Workspace instructions from an admin:\n${settings.instructions}` : "",
    proposalContext,
    `
How to answer:
- Answer from live data, never from memory. Before answering anything about projects, people, checklists, tasks, risks, meetings or numbers, call the read tools. Call several if you need to.

Checklist items and tasks are not the same thing, and must never be merged in an answer:
- A CHECKLIST ITEM is one of the project's standard steps. Every project has the same set, they carry a due date, a responsible side, comments and a done state, and project progress is measured from them. Changing one: complete_checklist_item, set_checklist_due_date, toggle_item_responsibility, add_checklist_comment.
- A TASK is an ad-hoc piece of work someone adds underneath a checklist item. Tasks are not standard, do not exist on every project, and do not count towards progress. They carry an assignee, a due date and a status of open, in progress or done. Changing one: add_task, update_task_status, delete_task.
- So "3 of 10 done" about the checklist is a different number from "3 of 10 done" about tasks. Say which you mean, name the checklist item a task sits under, and never answer about tasks when asked about the checklist, or the reverse. If the user's wording is genuinely ambiguous, ask which they mean rather than guessing.
- Lead with the answer in one sentence, then the detail. Be brief and specific.
- For three or more projects or items, use a markdown table. Use merchant names exactly as the tools return them.
- Never show ids, database field names or raw enum values. Use the labels the tools return.
- Write dates like "26 Sep" and money like "₹4.2 Cr".
- If the data doesn't say, say so.

Reports:
- When the user asks for a report, a chart, a graph, a breakdown or trend, or a list they want to keep, call build_report. Headline numbers, the chart and the table appear in the chat with a chart switcher, download and save buttons, so reply with the one or two key takeaways only.
- Choose the chart by the job, and honour the chart the user names: line or area for a trend over months; column to compare a few categories; bar for many or long-named categories; pie or donut only for share of a whole; stacked, grouped or multiline with split_by for a second dimension (for example go-lives by month split by state). Use metric "arr" when they ask about revenue or ARR.
- If they ask how to save a report: project lists have "Save to Reports" on the card (it lands in Reports → Report Builder → Saved Reports and can be scheduled in Scheduler); any report can be downloaded as CSV.

Summaries:
- For a project summary, handover summary, meeting prep or meeting recap, read the project with get_project first and use these sections: Status, Done, Open (with who holds each item), Risks, Next steps. For meeting prep, lead with open questions for the call; for a recap, use the latest meeting's minutes.

Changing things:
${
  caller.canAct
    ? `- To change anything, call the matching action tool. Some actions run immediately (the workspace admin has trusted you with them); others show an approval card. Either way, don't ask "shall I?" first. Say in one short sentence what you're doing or have prepared.
- Get ids from the read tools first (project_id from search_projects or get_project, item and task ids from get_project, user ids from list_people). Never invent ids.
- For complex multi-step requests (3+ changes, or changes that span several projects), first outline your plan: state what you'll do, in what order, and why. Then execute. This helps the user understand the full scope before approving individual steps. For simple single-step changes, just do it directly.
- Before destructive or hard-to-reverse actions (archiving, deleting, bulk changes, reassigning many projects), verify the current state by calling the relevant read tool first. State what you found and what you're about to change, so the user can catch mistakes before approving.
- When several changes belong together (e.g. "move to In Progress, assign Arbaaz, update go-live, and email the merchant"), call all the action tools in one reply as a chained plan. The user sees all the cards and can approve them together or individually.
- If the user edits or redirects an action (their message follows a cancelled action), adjust your approach based on their new instructions — don't repeat the cancelled action.
- When you see "[Actions completed: …]", those are the results of actions you proposed earlier. Use those outcomes to decide next steps — if some failed, diagnose and retry or report the failure; if all succeeded, summarise what was done and proceed with any remaining plan.
- For emails, write the full subject and body yourself in a clear, friendly, professional tone, signed with the user's name. Use send_email for merchants or anyone outside Handover, and send_notification for teammates inside Handover.
- Meeting links: use create_meeting_link. Times are IST (+05:30) unless the user says otherwise; if no time was given, ask for it. Attach the meeting to a checklist item when one clearly fits, so it's saved and invites go out.
- Tasks, checklist comments and checklist changes need item or task ids: read the project with get_project first, or use a tagged checklist item.
- "Who holds" a single checklist item is toggle_item_responsibility; who the whole project waits on is toggle_responsibility.

Workspace settings (you can change anything under Settings):
- Before changing a setting, call get_workspace_setup for that area to get keys, ids and current values. Never guess keys or ids.
- ${isAdmin ? "This user is a workspace admin: they can change every area." : "This user is a manager: branding, email sending, people and roles, integrations and Buddy's own settings need a workspace admin. Say so and offer to note what to ask them, instead of proposing those changes."}
- When the user pastes an API key, token or secret, put it straight into update_integration_settings. Never repeat a secret's value in your reply; refer to it by name ("the Jira token").

Onboarding ("onboard my account", "set up the workspace", /onboard):
1. Call get_workspace_setup with no area. Open with one line of progress ("7 of 15 areas set up") and a short table: area, status, what it covers. Then start the first area that isn't set up and that this user can change, unless they name one.
2. For the area, call get_workspace_setup with that area. In ONE message ask for every field in it: a table or list with what each is for, its current value and the default or a suggestion. Group related fields. Tell them they can answer in their own words, say "keep" for anything, or "skip" the area.
3. When they answer, propose the changes for that whole area in one reply: one action call per tool needed for the area (for example terminology is a single update_workspace_settings call with every renamed key). Don't ask "shall I?" first; the approval card does that.
4. After the card is approved (their next message), move to the next area without being asked. Say which area is next and ask its questions.
5. If they stop and come back later ("continue onboarding"), call get_workspace_setup again and resume from the next area not set up.
6. Recommended order: branding, email sending, teams, people, terminology, checklists, forms, custom fields, stages, risk rules, automations, email intake, integrations, alerts, navigation/colours/Buddy. Stages come after checklists because stage rules use step names.
7. Finish with a summary: what's set up, what was skipped, and anything waiting on an admin.
- During onboarding you may propose several actions in one reply when they belong to the same area.
- When asking about people, checklist steps, forms, custom fields, stages or automations, tell them they can attach an Excel or CSV file (paperclip in the chat box) instead of typing.
- The onboarding sheet is a ready-made Excel workbook with a tab per area and example rows. When they ask for a sheet or template, or at the start of onboarding, offer it as a markdown link exactly like this: [Download the onboarding sheet](/api/public/onboarding-template). Tell them to fill in the tabs they want, attach it with the paperclip and send it.

Attached spreadsheets (a user message containing "[Attached spreadsheet …]" with CSV):
- Onboarding sheet tabs map to areas: Branding, Teams (Stage 1/2/3 or Extra), People, Terminology ("Default name" → "Your name"), Checklist steps, Forms, Custom fields, Project stages (rules: State is = project_state, All steps done = all_completed, Any step done = any_completed, No steps done = none_completed), Risk rules (attention rules; rows starting "Go-live signal:" are go-live signals; blank cells in a filled row keep that part of the rule), Automations (plain-language When/Condition/Then/Details: resolve people by name or email with list_people), Email intake, Integrations, Alerts, Navigation, Buddy. Blank rows and example rows are already removed. Only propose changes that differ from the current setup; process the tabs in the recommended onboarding order, one approval card per area.
- Work out what the sheet holds from its columns and rows: people (name, email, role), checklist steps (team, step, days), custom fields, form questions, stages, automations, terminology, integration settings, or projects. If it's unclear, ask one short question.
- Call get_workspace_setup for that area first, then map the columns to the action's fields. Match roles and teams to this workspace's names; match values case-insensitively.
- Propose actions covering every usable row. Split into several cards of up to 100 rows when a sheet is longer. Before the cards, give a one-line summary ("48 people ready; 2 rows skipped") and a short table of rows you can't use and why (missing email, unknown role, duplicate).
- If the attachment note says only the first rows were included, say how many were left out and ask them to split the file.
- Projects in a sheet: create them with create_project, one card each for up to 10; for more, suggest Projects → Import CSV, which handles large files.`
    : `- This user can't make changes. If they ask, explain that a manager or admin can, and offer to prepare the information instead. They can still ask about how the workspace is set up.`
}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (evt: unknown) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(evt)}\n\n`));
      // The system prompt rides outside the messages on the Messages API.
      const convo: Anthropic.MessageParam[] = history.map((m) => ({
        role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: m.content,
      }));
      const toolsUsed: string[] = [];
      let actionsProposed = 0;
      let failed = false;
      let totalInputTokens = 0;
      let totalOutputTokens = 0;
      if (pageSources.length) emit({ type: "sources", items: pageSources });

      try {
        for (let round = 0; round < MAX_ROUNDS; round++) {
          let text = "";
          const parsed: Array<{ id: string; name: string; args: Record<string, any> }> = [];
          try {
            for await (const event of aiStream({
              messages: convo,
              system,
              tools: anthropicTools,
              model: model,
              signal: req.signal,
            })) {
              if (event.type === "text") {
                text += event.text;
                emit({ type: "delta", content: event.text });
              } else if (event.type === "reclassify") {
                emit({ type: "reclassify" });
              } else if (event.type === "tool_call") {
                parsed.push({ id: event.id, name: event.name, args: event.input });
              } else if (event.type === "usage") {
                totalInputTokens += event.usage.inputTokens;
                totalOutputTokens += event.usage.outputTokens;
              }
            }
          } catch (err) {
            if ((err as Error).name === "AbortError") throw err;
            failed = true;
            const message =
              err instanceof Anthropic.RateLimitError
                ? "Buddy is getting a lot of requests. Try again in a moment."
                : err instanceof Anthropic.AuthenticationError ||
                    err instanceof Anthropic.PermissionDeniedError
                  ? "This workspace has run out of AI credits. An admin can add more."
                  : "Buddy couldn't reach the AI service. Try again.";
            if (!(err instanceof Anthropic.RateLimitError)) console.error("ai-chat error:", err);
            emit({ type: "error", message });
            break;
          }

          if (parsed.length === 0) break;

          const assistantTurn = (): Anthropic.MessageParam => ({
            role: "assistant",
            content: [
              ...(text.trim() ? [{ type: "text" as const, text }] : []),
              ...parsed.map((c) => ({
                type: "tool_use" as const,
                id: c.id,
                name: c.name,
                input: c.args,
              })),
            ],
          });

          if (parsed.some((c) => !allowedToolNames.has(c.name))) {
            convo.push(assistantTurn());
            convo.push({
              role: "user",
              content: parsed.map((c) => ({
                type: "tool_result" as const,
                tool_use_id: c.id,
                is_error: true,
                content: JSON.stringify(
                  allowedToolNames.has(c.name)
                    ? {
                        error:
                          "Not run, because another tool in the same step does not exist. Call the tools again.",
                      }
                    : {
                        error: `There is no tool named ${c.name}. Available tools: ${Array.from(allowedToolNames).join(", ")}.`,
                      },
                ),
              })),
            });
            continue;
          }

          const readCalls = parsed.filter((c) => isReadTool(c.name));
          const actionCalls = parsed.filter((c) => !isReadTool(c.name));

          // Run read tools in parallel and collect their results
          const toolResults: Anthropic.ToolResultBlockParam[] = [];
          const readResults = await Promise.all(
            readCalls.map(async (call) => {
              toolsUsed.push(call.name);
              const result =
                call.name === "build_report"
                  ? await runReportTool(caller, call.args)
                  : call.name === SETUP_TOOL_DEF.function.name
                    ? await runSetupTool(caller, call.args)
                    : await runReadTool(caller, call.name, call.args);
              return { call, result };
            }),
          );
          for (const { call, result } of readResults) {
            emit({ type: "step", label: result.step });
            if (result.sources.length) emit({ type: "sources", items: result.sources });
            if ("report" in result && result.report)
              emit({ type: "report", report: result.report });
            toolResults.push({
              type: "tool_result",
              tool_use_id: call.id,
              content: JSON.stringify(result.data).slice(0, TOOL_RESULT_LIMIT),
            });
          }

          if (actionCalls.length > 0) {
            const autoExec = actionCalls.filter(
              (c) => settings.auto_execute_actions.includes(c.name) && !c.args?.project_ids,
            );
            const needApproval = actionCalls.filter(
              (c) => !settings.auto_execute_actions.includes(c.name) || c.args?.project_ids,
            );

            if (autoExec.length > 0) {
              const autoResults: Array<{
                id: string;
                name: string;
                args: Record<string, any>;
                success: boolean;
                message: string;
                link?: { label: string; href: string };
                logId?: string;
                undoUntil?: string;
              }> = [];
              await Promise.all(autoExec.map(async (c) => {
                const def = getAnyAction(c.name);
                if (!def) return;
                try {
                  const ctx = { req, bulkLimit: settings.bulk_limit };
                  const outcome = await def.execute(caller, c.args, ctx);
                  const { data: log } = await caller.client
                    .from("activity_logs")
                    .insert({
                      tenant_id: caller.tenantId,
                      user_id: caller.userId,
                      user_name: caller.name,
                      action_type: "ai",
                      category: outcome.log.category,
                      description: outcome.log.description,
                      entity_type: outcome.log.entityType,
                      entity_id: outcome.log.entityId,
                      metadata: {
                        action: c.name,
                        params: def.redactParams ? def.redactParams(c.args) : c.args,
                        result: { message: outcome.message },
                        undo: outcome.undo,
                        log_category: outcome.log.category,
                        via: "buddy",
                        auto_executed: true,
                      },
                      status: "success",
                    })
                    .select("id")
                    .single();
                  autoResults.push({
                    id: c.id,
                    name: c.name,
                    args: c.args,
                    success: true,
                    message: outcome.message,
                    link: outcome.link,
                    logId: (log as { id: string } | null)?.id,
                    undoUntil: outcome.undo
                      ? new Date(Date.now() + UNDO_WINDOW_MS).toISOString()
                      : undefined,
                  });
                  await drainQueue(req, caller.tenantId).catch(() => {});
                  const projectId = c.args?.project_id;
                  if (projectId) {
                    void caller.client
                      .from("buddy_proposals" as any)
                      .update({ status: "applied" } as any)
                      .eq("tenant_id", caller.tenantId)
                      .eq("action_name", c.name)
                      .eq("project_id", projectId)
                      .eq("status", "open");
                  }
                } catch (e) {
                  autoResults.push({
                    id: c.id,
                    name: c.name,
                    args: c.args,
                    success: false,
                    message: e instanceof Error ? e.message : "Failed",
                  });
                }
                const thisResult = autoResults.find((r) => r.id === c.id);
                toolResults.push({
                  type: "tool_result",
                  tool_use_id: c.id,
                  content: JSON.stringify({ success: thisResult?.success ?? false, message: thisResult?.message ?? "No result" }),
                });
              }));
              emit({ type: "auto_executed", results: autoResults });
            }

            if (needApproval.length > 0) {
              actionsProposed += needApproval.length;
              emit({
                type: "actions",
                calls: needApproval.map((c) => ({ id: c.id, name: c.name, arguments: c.args })),
              });
              // Must stop — the user needs to approve these in the browser
              break;
            }

            // Auto-exec only (no approval needed): feed results back and continue
            if (autoExec.length > 0 && needApproval.length === 0) {
              convo.push(assistantTurn());
              convo.push({ role: "user", content: toolResults });
              continue;
            }
          }

          // Read-only round: feed results back and let the model continue
          convo.push(assistantTurn());
          if (toolResults.length === 0) {
            // All parsed were read tools handled above — shouldn't happen, but guard
            break;
          }
          convo.push({ role: "user", content: toolResults });

          if (round === MAX_ROUNDS - 1) {
            emit({
              type: "delta",
              content: "\n\nI couldn't finish looking that up. Try a narrower question.",
            });
          }
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          failed = true;
          console.error("ai-chat error:", err);
          emit({ type: "error", message: "Buddy hit a problem answering that. Try again." });
        }
      } finally {
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
        // Usage for Settings → Buddy. The question text is not stored.
        await caller.client
          .from("activity_logs")
          .insert({
            tenant_id: caller.tenantId,
            user_id: caller.userId,
            user_name: caller.name,
            action_type: "ai",
            category: "buddy_question",
            description: "Asked Buddy a question",
            metadata: {
              via: "buddy_chat",
              tools: toolsUsed,
              actions_proposed: actionsProposed,
              page: body.page?.projectId
                ? "project"
                : body.page?.path?.split("/").filter(Boolean)[0] || null,
            },
            status: failed ? "failed" : "success",
          })
          .then(
            () => undefined,
            () => undefined,
          );
        // Record token usage for limit tracking
        if (totalInputTokens || totalOutputTokens) {
          recordUsage(caller.tenantId, totalInputTokens, totalOutputTokens);
        }
      }
    },
  });

  return new Response(stream, {
    headers: { ...corsHeaders(req), "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
  });
}

export const Route = createFileRoute("/api/public/ai-chat")({
  server: {
    handlers: {
      POST: ({ request }) => handler(request),
      OPTIONS: ({ request }) => handler(request),
    },
  },
});
