import type { ActionDef } from "@/lib/buddy/actions.server";
import { fail } from "@/lib/buddy/actions.server";
import type { BuddyCaller } from "@/lib/buddy/scope.server";

/**
 * Buddy actions for managing agent proposals from within chat.
 * Lets the user approve or dismiss proposals without leaving the conversation.
 */

async function loadProposal(c: BuddyCaller, id: string) {
  if (!id) fail("No proposal id was given.");
  const { data, error } = await c.client
    .from("buddy_proposals" as any)
    .select("id, tenant_id, project_id, agent_name, title, detail, action_name, action_params, before_label, after_label, checks, status")
    .eq("tenant_id", c.tenantId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) fail("That proposal doesn't exist in this workspace.");
  return data as any;
}

const PROPOSAL_ACTIONS: Record<string, ActionDef> = {
  approve_proposal: {
    label: "Approve proposal",
    async preview(c, p) {
      const proposal = await loadProposal(c, p.proposal_id);
      if (proposal.status !== "open") {
        return {
          action: "approve_proposal",
          title: "Approve proposal",
          target: { id: proposal.id, label: proposal.title },
          rows: [],
          warnings: [`This proposal is already ${proposal.status}.`],
          undoable: false,
        };
      }
      return {
        action: "approve_proposal",
        title: `Approve: ${proposal.title}`,
        target: { id: proposal.id, label: proposal.title },
        rows: [
          { label: "Agent", after: proposal.agent_name },
          { label: "Action", after: proposal.action_name },
          ...(proposal.before_label
            ? [{ label: "Before", before: proposal.before_label, after: proposal.after_label }]
            : [{ label: "Change", after: proposal.after_label || proposal.detail }]),
        ],
        undoable: false,
      };
    },
    async execute(c, p, ctx) {
      const proposal = await loadProposal(c, p.proposal_id);
      if (proposal.status !== "open") fail(`Proposal is already ${proposal.status}.`);

      let executionResult: Record<string, unknown> = {};
      try {
        const params = { ...(proposal.action_params || {}) };
        delete params._actions;
        delete params.changes;
        delete params.missing;

        const origin = new URL(ctx.req.url).origin;
        const auth = ctx.req.headers.get("authorization");
        const res = await fetch(`${origin}/api/public/ai-actions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(auth ? { Authorization: auth } : {}),
          },
          body: JSON.stringify({ mode: "execute", action: proposal.action_name, params }),
        });
        executionResult = await res.json();
      } catch (err) {
        executionResult = { error: String(err) };
      }

      await c.client
        .from("buddy_proposals" as any)
        .update({
          status: "applied",
          resolved_by: c.userId,
          resolved_at: new Date().toISOString(),
          execution_result: executionResult,
        } as any)
        .eq("id", proposal.id);

      return {
        message: `Approved and executed: "${proposal.title}"`,
        link: proposal.project_id
          ? { label: "Open project", href: `/projects/${proposal.project_id}` }
          : undefined,
        log: {
          description: `Approved agent proposal "${proposal.title}" (${proposal.action_name})`,
          category: "agent_proposal",
          entityType: "project",
          entityId: proposal.project_id || proposal.id,
        },
      };
    },
  },

  dismiss_proposal: {
    label: "Dismiss proposal",
    async preview(c, p) {
      const proposal = await loadProposal(c, p.proposal_id);
      if (proposal.status !== "open") {
        return {
          action: "dismiss_proposal",
          title: "Dismiss proposal",
          target: { id: proposal.id, label: proposal.title },
          rows: [],
          warnings: [`This proposal is already ${proposal.status}.`],
          undoable: false,
        };
      }
      return {
        action: "dismiss_proposal",
        title: `Dismiss: ${proposal.title}`,
        target: { id: proposal.id, label: proposal.title },
        rows: [
          { label: "Agent", after: proposal.agent_name },
          { label: "Suggestion", after: proposal.detail || proposal.title },
          ...(p.reason ? [{ label: "Reason", after: String(p.reason) }] : []),
        ],
        undoable: false,
      };
    },
    async execute(c, p) {
      const proposal = await loadProposal(c, p.proposal_id);
      if (proposal.status !== "open") fail(`Proposal is already ${proposal.status}.`);

      const reason = p.reason ? String(p.reason) : null;

      await c.client
        .from("buddy_proposals" as any)
        .update({
          status: "dismissed",
          resolved_by: c.userId,
          resolved_at: new Date().toISOString(),
          execution_result: reason ? { dismiss_reason: reason } : null,
        } as any)
        .eq("id", proposal.id);

      return {
        message: `Dismissed: "${proposal.title}"${reason ? ` — ${reason}` : ""}`,
        log: {
          description: `Dismissed agent proposal "${proposal.title}"${reason ? `: ${reason}` : ""}`,
          category: "agent_proposal",
          entityType: "project",
          entityId: proposal.project_id || proposal.id,
        },
      };
    },
  },
};

const PROPOSAL_TOOL_DEFS: any[] = [
  {
    type: "function" as const,
    function: {
      name: "approve_proposal",
      description:
        "Approve and execute a pending agent proposal. Use list_proposals first to get the proposal id.",
      parameters: {
        type: "object",
        properties: {
          proposal_id: { type: "string", description: "The proposal id to approve" },
        },
        required: ["proposal_id"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "dismiss_proposal",
      description:
        "Dismiss a pending agent proposal the user doesn't want to act on. Include a reason when given.",
      parameters: {
        type: "object",
        properties: {
          proposal_id: { type: "string", description: "The proposal id to dismiss" },
          reason: { type: "string", description: "Why the proposal was dismissed (helps agents learn)" },
        },
        required: ["proposal_id"],
      },
    },
  },
];

export { PROPOSAL_ACTIONS, PROPOSAL_TOOL_DEFS };
