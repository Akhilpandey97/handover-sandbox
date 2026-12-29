/**
 * LLM-powered agent reasoning for Buddy proposals.
 *
 * Instead of hardcoded switch/case triggers, this module calls Claude with
 * full project context and lets it reason about what's actually wrong and
 * what actions to take. The LLM returns structured tool calls that become
 * proposal candidates.
 *
 * Architecture:
 *   1. Cheap filter pass (caller) identifies projects that might need attention
 *   2. This module batches them into an LLM call with full context
 *   3. Claude reasons and returns propose_action tool calls
 *   4. Each tool call becomes a ProposalCandidate
 */
import { aiClient, BUDDY_MODEL, BACKGROUND_MODEL } from "@/lib/ai-gateway.server";
import type Anthropic from "@anthropic-ai/sdk";

export interface JiraTicketSummary {
  key: string;
  summary: string;
  status: string;
  priority: string;
  assignee: string | null;
}

export interface MeetingSummary {
  title: string;
  scheduledAt: string;
  status: string;
  hasTranscript: boolean;
}

export interface PortalActivity {
  recentComments: { author: string; content: string; date: string }[];
  lastVisitAt: string | null;
  visitCount: number;
}

export interface ProjectContext {
  id: string;
  name: string;
  state: string;
  team: string;
  teamLabel: string;
  ownerName: string | null;
  ownerId: string | null;
  arr: number;
  expectedGoLive: string | null;
  daysToGoLive: number | null;
  daysSinceActivity: number;
  lastActivityDate: string | null;
  checklistTotal: number;
  checklistDone: number;
  teamChecklistTotal: number;
  teamChecklistDone: number;
  overdueItems: number;
  riskLevel: string;
  riskFindings: string[];
  nextTeam: string | null;
  nextTeamLabel: string | null;
  suggestedOwnerId: string | null;
  suggestedOwnerName: string | null;
  jiraTickets: JiraTicketSummary[];
  meetings: MeetingSummary[];
  portal: PortalActivity | null;
  checklistComments: { author: string; comment: string; date: string }[];
  openTasks: { title: string; status: string; priority: string; dueDate: string | null }[];
  projectNotes: string | null;
  formResponses: { question: string; answer: string }[];
  recentActivity: { who: string; action: string; description: string; date: string }[];
}

export interface AgentIdentity {
  slug: string;
  name: string;
  instructions: string;
  allowedActions: string[];
}

export interface DismissedProposal {
  projectId: string;
  actionName: string;
  title: string;
  dismissedAt: string;
  reason?: string;
}

export interface ReasonedProposal {
  projectId: string;
  title: string;
  detail: string;
  actionName: string;
  actionParams: Record<string, unknown>;
  beforeLabel: string;
  afterLabel: string;
  autoExecute: boolean;
}

const PROPOSE_TOOL: Anthropic.Tool = {
  name: "propose_action",
  description:
    "Propose an action for a project. Call this once per distinct action you want to take. " +
    "For multi-step interventions (e.g. assign owner AND notify them), call this tool multiple times.",
  input_schema: {
    type: "object" as const,
    properties: {
      project_id: { type: "string", description: "The project ID" },
      title: {
        type: "string",
        description:
          "A specific, actionable title. Not 'Risk detected' but 'Notify Ravi about Oakline Homes being blocked on data mapping'",
      },
      detail: {
        type: "string",
        description:
          "2-3 sentences explaining what's wrong, why it matters, and exactly what this action will do. " +
          "Reference specific numbers, dates, and names. Never say 'issues found' without listing them.",
      },
      action_name: {
        type: "string",
        enum: [
          "send_notification",
          "assign_owner",
          "update_project_field",
          "transfer_project",
          "flag_risk",
          "add_checklist_comment",
          "send_email",
        ],
      },
      action_params: {
        type: "object",
        description: "Parameters for the action. Varies by action_name.",
      },
      before_label: {
        type: "string",
        description: "Current state label (e.g. 'Blocked', 'No owner', 'Go-live overdue')",
      },
      after_label: {
        type: "string",
        description: "What it will look like after (e.g. 'Owner notified', 'Assigned to Ravi')",
      },
      auto_execute: {
        type: "boolean",
        description:
          "true if this is low-risk and should execute immediately without human approval " +
          "(status check notifications, overdue reminders). false for state changes, transfers, assignments.",
      },
    },
    required: [
      "project_id",
      "title",
      "detail",
      "action_name",
      "action_params",
      "before_label",
      "after_label",
      "auto_execute",
    ],
  },
};

function buildSystemPrompt(agent: AgentIdentity): string {
  return `You are ${agent.name}, an AI agent that monitors projects and proposes real actions.

YOUR ROLE:
You look at projects that might need attention and decide what, if anything, should be done.
You propose concrete actions — not observations, not summaries. Every proposal must do something.

RULES:
1. Be specific. Never say "2 issues found" — name the issues. Never say "action needed" — say what action.
2. Reference actual data: names, dates, numbers, days overdue, checklist counts.
3. Only propose actions from your allowed list: ${agent.allowedActions.join(", ")}.
4. For send_notification: include project_id, user_ids (array of owner IDs), title, body, and also_email: true.
5. For assign_owner: include project_id and owner_id.
6. For update_project_field: include project_id, field, and value.
7. For transfer_project: include project_id, to_team, and optionally next_owner_id/next_owner_name.
8. Don't propose actions for projects that don't need them. Silence is fine.
9. If a project was recently dismissed for the same action, don't propose it again unless circumstances changed.
10. Set auto_execute: true only for notification-type actions where you're asking someone for a status update. Everything else is false.
11. When a project has an owner, prefer notifying them over assigning a new one.
12. When a project has no owner, propose assigning one before anything else — a project without accountability won't respond to notifications.
13. Use Jira ticket data to spot blocked dependencies (blocked tickets mean blocked projects) and stalled work.
14. Use meeting data to understand engagement — no meetings scheduled for a project nearing go-live is a red flag.
15. Use customer portal data to gauge merchant engagement — no portal visits or unanswered merchant comments signal risk.
16. Use checklist comments to understand recent conversations — unanswered questions, blockers mentioned in comments, or stale threads signal follow-up needed.
17. When referencing external data (Jira, portal comments, meetings, checklist threads), cite specifics in your detail — ticket keys, comment excerpts, meeting dates.

${agent.instructions ? `WORKSPACE-SPECIFIC INSTRUCTIONS:\n${agent.instructions}` : ""}

Analyze each project and call propose_action for each action you want to take. If a project doesn't need action, skip it entirely.`;
}

function buildProjectBlock(p: ProjectContext): string {
  const lines: string[] = [
    `## ${p.name} (${p.id})`,
    `State: ${p.state} | Team: ${p.teamLabel} | ARR: ₹${(p.arr / 10_000_000).toFixed(2)} Cr`,
  ];

  if (p.ownerName) lines.push(`Owner: ${p.ownerName} (${p.ownerId})`);
  else lines.push("Owner: NONE — no one is accountable for this project");

  if (p.expectedGoLive) {
    const goLiveLine = `Expected go-live: ${p.expectedGoLive}`;
    if (p.daysToGoLive !== null) {
      if (p.daysToGoLive < 0)
        lines.push(`${goLiveLine} — ${Math.abs(p.daysToGoLive)} days OVERDUE`);
      else if (p.daysToGoLive <= 7)
        lines.push(`${goLiveLine} — in ${p.daysToGoLive} days (THIS WEEK)`);
      else lines.push(`${goLiveLine} — in ${p.daysToGoLive} days`);
    } else {
      lines.push(goLiveLine);
    }
  } else {
    lines.push("Expected go-live: NOT SET");
  }

  lines.push(
    `Checklist: ${p.checklistDone}/${p.checklistTotal} done` +
      (p.overdueItems > 0 ? ` (${p.overdueItems} overdue)` : ""),
  );
  lines.push(
    `Team checklist (${p.teamLabel}): ${p.teamChecklistDone}/${p.teamChecklistTotal} done`,
  );
  lines.push(`Last activity: ${p.daysSinceActivity} days ago${p.lastActivityDate ? ` (${p.lastActivityDate})` : ""}`);

  if (p.riskLevel === "high") {
    lines.push(`Risk: HIGH — ${p.riskFindings.join("; ")}`);
  }

  if (p.nextTeam) lines.push(`Next team in pipeline: ${p.nextTeamLabel || p.nextTeam}`);
  if (p.suggestedOwnerName)
    lines.push(`Suggested owner (least loaded): ${p.suggestedOwnerName} (${p.suggestedOwnerId})`);

  // Jira tickets
  if (p.jiraTickets.length > 0) {
    lines.push(`\nJira tickets (${p.jiraTickets.length}):`);
    const open = p.jiraTickets.filter((t) => t.status !== "Done" && t.status !== "Closed");
    if (open.length > 0) {
      for (const t of open.slice(0, 5)) {
        lines.push(`  - ${t.key}: ${t.summary} [${t.status}/${t.priority}]${t.assignee ? ` → ${t.assignee}` : ""}`);
      }
      if (open.length > 5) lines.push(`  ... and ${open.length - 5} more open`);
    } else {
      lines.push("  All tickets resolved");
    }
  }

  // Meetings
  if (p.meetings.length > 0) {
    const upcoming = p.meetings.filter((m) => m.status === "scheduled");
    const completed = p.meetings.filter((m) => m.status === "completed");
    lines.push(`\nMeetings: ${completed.length} completed, ${upcoming.length} upcoming`);
    for (const m of upcoming.slice(0, 3)) {
      lines.push(`  - ${m.title} scheduled ${m.scheduledAt}`);
    }
  }

  // Open tasks
  if (p.openTasks.length > 0) {
    const blocked = p.openTasks.filter((t) => t.status === "blocked");
    lines.push(`\nOpen tasks: ${p.openTasks.length}${blocked.length > 0 ? ` (${blocked.length} BLOCKED)` : ""}`);
    for (const t of p.openTasks.slice(0, 5)) {
      lines.push(`  - [${t.status}/${t.priority}] ${t.title}${t.dueDate ? ` (due ${t.dueDate})` : ""}`);
    }
    if (p.openTasks.length > 5) lines.push(`  ... and ${p.openTasks.length - 5} more`);
  }

  // Project notes
  if (p.projectNotes) {
    const snippet = p.projectNotes.length > 300 ? p.projectNotes.slice(0, 300) + "..." : p.projectNotes;
    lines.push(`\nProject notes: ${snippet}`);
  }

  // Form responses (intake/onboarding data)
  if (p.formResponses.length > 0) {
    lines.push(`\nForm data (${p.formResponses.length} fields):`);
    for (const f of p.formResponses.slice(0, 8)) {
      const val = f.answer.length > 60 ? f.answer.slice(0, 60) + "..." : f.answer;
      lines.push(`  - ${f.question}: ${val}`);
    }
  }

  // Recent activity log
  if (p.recentActivity.length > 0) {
    lines.push(`\nRecent activity (${p.recentActivity.length}):`);
    for (const a of p.recentActivity.slice(0, 5)) {
      lines.push(`  - ${a.date}: ${a.who || "System"} — ${a.description}`);
    }
    if (p.recentActivity.length > 5) lines.push(`  ... and ${p.recentActivity.length - 5} more`);
  }

  // Checklist comments (recent conversation)
  if (p.checklistComments.length > 0) {
    lines.push(`\nRecent checklist comments (${p.checklistComments.length}):`);
    for (const c of p.checklistComments.slice(0, 5)) {
      const snippet = c.comment.length > 100 ? c.comment.slice(0, 100) + "..." : c.comment;
      lines.push(`  - ${c.author} (${c.date}): ${snippet}`);
    }
  }

  // Portal activity
  if (p.portal) {
    lines.push(`\nCustomer portal: ${p.portal.visitCount} visit${p.portal.visitCount === 1 ? "" : "s"}${p.portal.lastVisitAt ? `, last ${p.portal.lastVisitAt}` : ""}`);
    if (p.portal.recentComments.length > 0) {
      lines.push(`  Recent portal comments:`);
      for (const c of p.portal.recentComments.slice(0, 3)) {
        const snippet = c.content.length > 80 ? c.content.slice(0, 80) + "..." : c.content;
        lines.push(`  - ${c.author} (${c.date}): ${snippet}`);
      }
    }
  }

  return lines.join("\n");
}

/**
 * Call Claude to reason about a batch of flagged projects and produce proposals.
 *
 * Uses BACKGROUND_MODEL (Haiku) for cost efficiency — the system prompt and
 * structured tool output keep quality high without needing Opus.
 */
export async function reasonAboutProjects(
  agent: AgentIdentity,
  projects: ProjectContext[],
  dismissed: DismissedProposal[],
): Promise<ReasonedProposal[]> {
  if (projects.length === 0) return [];

  const projectBlocks = projects.map(buildProjectBlock).join("\n\n---\n\n");

  const dismissedBlock =
    dismissed.length > 0
      ? "\n\nRECENTLY DISMISSED (do not repeat unless circumstances changed):\n" +
        dismissed
          .map((d) => `- ${d.projectId}: "${d.title}" (${d.actionName}) dismissed ${d.dismissedAt}${d.reason ? ` — reason: ${d.reason}` : ""}`)
          .join("\n")
      : "";

  const userMessage = `Here are ${projects.length} project(s) that may need attention:\n\n${projectBlocks}${dismissedBlock}\n\nAnalyze each and propose actions where needed. Skip projects that are fine.`;

  const response = await aiClient().messages.create({
    model: BACKGROUND_MODEL,
    max_tokens: 4096,
    system: buildSystemPrompt(agent),
    messages: [{ role: "user", content: userMessage }],
    tools: [PROPOSE_TOOL],
    tool_choice: { type: "auto" },
  });

  const proposals: ReasonedProposal[] = [];
  for (const block of response.content) {
    if (block.type !== "tool_use" || block.name !== "propose_action") continue;
    const input = block.input as Record<string, unknown>;
    proposals.push({
      projectId: String(input.project_id || ""),
      title: String(input.title || ""),
      detail: String(input.detail || ""),
      actionName: String(input.action_name || ""),
      actionParams: (input.action_params as Record<string, unknown>) || {},
      beforeLabel: String(input.before_label || ""),
      afterLabel: String(input.after_label || ""),
      autoExecute: !!input.auto_execute,
    });
  }

  return proposals;
}
