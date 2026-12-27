import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  MessageSquare,
  Sparkles,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLabels } from "@/contexts/LabelsContext";
import { usePermissions } from "@/hooks/usePermissions";
import { apiAuthHeaders } from "@/lib/api-invoke";
import { logActivity } from "@/hooks/useActivityLogs";
import { cn } from "@/lib/utils";
import { BuddyAvatar } from "./BuddyAvatar";

type Tone = "bad" | "warn" | "info" | "ok";

interface Brief {
  enabled: boolean;
  date?: string;
  first_name?: string;
  scope_label?: string;
  counts?: {
    attention: number;
    blocked: number;
    go_lives_at_risk: number;
    overdue: number;
    flagged: number;
    ready_to_hand_over: number;
  };
  portfolio?: { projects: number; arr_cr: number; awaiting_acceptance: number } | null;
  items?: {
    tone: Tone;
    project_id: string;
    merchant: string;
    title: string;
    detail: string;
    action: { label: string; prompt: string; draft?: boolean };
  }[];
  more?: number;
  setup?: { set_up: number; total: number } | null;
}

interface Proposal {
  id: string;
  project_id: string | null;
  agent_name: string;
  title: string;
  detail: string | null;
  action_name: string;
  action_params: Record<string, unknown>;
  before_label: string | null;
  after_label: string | null;
  checks: { name: string; status: "pass" | "fail" | "pending"; detail?: string }[];
  status: "open" | "approved" | "dismissed" | "executed" | "failed";
  created_at: string;
}

const STRIPE: Record<Tone, string> = {
  bad: "bg-destructive",
  warn: "bg-warning",
  info: "bg-info",
  ok: "bg-success",
};

const AGENT_COLORS: Record<string, string> = {
  buddy_delivery: "bg-blue-700",
  buddy_intake: "bg-amber-700",
  buddy_quality: "bg-purple-700",
  buddy: "bg-primary",
};

const fetchBrief = async (): Promise<Brief> => {
  const res = await fetch("/api/public/buddy-brief", {
    method: "POST",
    headers: await apiAuthHeaders(),
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error("Couldn't load the brief");
  return (await res.json()) as Brief;
};

const relativeTime = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "yesterday";
  return `${days} days ago`;
};

const agentLabel = (name: string) => {
  const map: Record<string, string> = {
    buddy_delivery: "Buddy Delivery",
    buddy_intake: "Buddy Intake",
    buddy_quality: "Buddy Quality",
    buddy: "Buddy",
  };
  return map[name] || name;
};

export const BuddyDashboard = ({
  onOpenChat,
}: {
  onOpenChat: (prompt?: string) => void;
}) => {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const { getLabel } = useLabels();
  const queryClient = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);

  // Brief data
  const { data: brief, isLoading: briefLoading } = useQuery({
    queryKey: ["buddy-brief", currentUser?.id, currentUser?.tenantId, today],
    enabled: !!currentUser,
    staleTime: 5 * 60_000,
    queryFn: fetchBrief,
  });

  // Proposals
  const { data: proposals = [], isLoading: proposalsLoading } = useQuery({
    queryKey: ["buddy-proposals", currentUser?.tenantId],
    enabled: !!currentUser,
    staleTime: 30_000,
    queryFn: async () => {
      const { data } = await supabase
        .from("buddy_proposals" as any)
        .select("*")
        .eq("tenant_id", currentUser!.tenantId)
        .order("created_at", { ascending: false })
        .limit(50);
      return (data || []) as unknown as Proposal[];
    },
  });

  const resolveProposal = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "approved" | "dismissed" }) => {
      await supabase
        .from("buddy_proposals" as any)
        .update({
          status,
          resolved_by: currentUser!.id,
          resolved_at: new Date().toISOString(),
        } as any)
        .eq("id", id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["buddy-proposals"] });
    },
  });

  const [proposalTab, setProposalTab] = useState<"open" | "applied">("open");
  const openProposals = proposals.filter((p) => p.status === "open");
  const appliedProposals = proposals.filter((p) => p.status === "approved" || p.status === "executed");

  const counts = brief?.counts || {
    attention: 0,
    blocked: 0,
    go_lives_at_risk: 0,
    overdue: 0,
    flagged: 0,
    ready_to_hand_over: 0,
  };
  const items = brief?.items || [];
  const { flagged = 0, ready_to_hand_over: ready = 0 } = counts;
  const readyNote = ready ? `${ready} ${ready === 1 ? "is" : "are"} ready to hand over.` : "";
  const headline = flagged
    ? `${flagged} project${flagged === 1 ? " needs" : "s need"} you today.${readyNote ? ` ${readyNote}` : ""}`
    : readyNote || "Nothing urgent today.";
  const dateLabel = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  if (briefLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="h-40 w-full max-w-2xl animate-pulse rounded-xl border border-border bg-muted/40" />
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6">
        {/* ── Briefing header ─────────────────────────────────────── */}
        <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <div className="flex items-start justify-between gap-3 bg-hero px-5 py-4 text-hero-foreground">
            <div className="min-w-0">
              <p className="text-2xs opacity-75">
                {dateLabel}
                {brief?.portfolio && ` · ${brief.portfolio.projects} projects`}
              </p>
              <p className="text-base font-semibold mt-0.5">
                {brief?.first_name} &mdash; {headline}
              </p>
              {brief?.portfolio && (
                <p className="mt-0.5 text-2xs opacity-75">
                  Pipeline {getLabel("field_arr")}{" "}
                  {brief.portfolio.arr_cr % 1 === 0
                    ? brief.portfolio.arr_cr.toFixed(0)
                    : brief.portfolio.arr_cr.toFixed(1)}{" "}
                  Cr
                  {brief.portfolio.awaiting_acceptance > 0 &&
                    ` · ${brief.portfolio.awaiting_acceptance} handover${brief.portfolio.awaiting_acceptance === 1 ? "" : "s"} waiting to be accepted`}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onOpenChat()}
              className="shrink-0 rounded-lg bg-white/10 p-2 hover:bg-white/20"
              title="Open Buddy chat"
            >
              <MessageSquare className="h-4 w-4" />
            </button>
          </div>

          {/* KPI row */}
          <div className="grid grid-cols-2 border-b border-border sm:grid-cols-4">
            <KpiBox
              value={counts.attention}
              label="Need attention"
              tone={counts.attention ? "text-destructive-strong" : undefined}
              onClick={() => navigate({ to: "/dashboard" })}
            />
            <KpiBox
              value={counts.blocked}
              label="Blocked"
              tone={counts.blocked ? "text-warning-strong" : undefined}
              onClick={() => navigate({ to: "/dashboard" })}
            />
            <KpiBox
              value={counts.go_lives_at_risk}
              label="Go-lives at risk this week"
              tone={counts.go_lives_at_risk ? "text-warning-strong" : undefined}
              onClick={() => navigate({ to: "/dashboard" })}
            />
            <KpiBox
              value={counts.overdue}
              label="Overdue items"
              onClick={() => navigate({ to: "/dashboard" })}
            />
          </div>

          {/* Action items */}
          {items.length > 0 && (
            <ul className="divide-y divide-border">
              {items.map((it) => (
                <li
                  key={it.project_id}
                  className="grid grid-cols-[4px_minmax(0,1fr)_auto] items-center gap-3 py-3 pr-4"
                >
                  <span className={cn("h-full min-h-9 rounded-r", STRIPE[it.tone])} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{it.title}</p>
                    <p className="text-xs text-muted-foreground truncate">{it.detail}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void logActivity({
                        action_type: "ai",
                        category: "buddy_brief",
                        description: `Used daily brief item: ${it.action.label}`,
                        entity_type: "project",
                        entity_id: it.project_id,
                      });
                      onOpenChat(it.action.prompt);
                    }}
                    className="shrink-0 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/40 hover:bg-primary-soft whitespace-nowrap"
                  >
                    {it.action.label}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Handle all */}
          {items.length >= 2 && (
            <div className="border-t border-border px-5 py-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  void logActivity({
                    action_type: "ai",
                    category: "buddy_brief",
                    description: `Used daily brief: handle all ${items.length} items`,
                  });
                  const prompt = `Handle these ${items.length} projects that need attention today:\n${items.map((it, i) => `${i + 1}. ${it.merchant} — ${it.title.replace(it.merchant + ": ", "")}`).join("\n")}\nFor each one, propose the right action.`;
                  onOpenChat(prompt);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Let Buddy handle all {items.length}
              </button>
            </div>
          )}
        </section>

        {/* ── Changes for your review ─────────────────────────────── */}
        <section>
          <div className="mb-3">
            <h2 className="text-xl font-bold text-foreground">Changes for your review</h2>
            <p className="text-sm text-muted-foreground">
              Buddy&apos;s agents propose. Nothing is applied until you approve it.
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            {/* Tabs */}
            <div className="flex items-center gap-4 border-b border-border px-5 py-2.5">
              <button
                type="button"
                onClick={() => setProposalTab("open")}
                className={cn(
                  "text-sm font-semibold transition-colors",
                  proposalTab === "open"
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {openProposals.length} open
              </button>
              <button
                type="button"
                onClick={() => setProposalTab("applied")}
                className={cn(
                  "text-sm font-medium transition-colors",
                  proposalTab === "applied"
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {appliedProposals.length} applied
              </button>
            </div>

            {/* Proposal list */}
            {proposalTab === "open" && openProposals.length === 0 && (
              <div className="px-5 py-10 text-center">
                <BuddyAvatar className="mx-auto mb-3 h-10 w-10 opacity-40" />
                <p className="text-sm text-muted-foreground">
                  No pending proposals. Buddy will propose changes as it spots opportunities.
                </p>
              </div>
            )}
            {proposalTab === "applied" && appliedProposals.length === 0 && (
              <div className="px-5 py-10 text-center text-sm text-muted-foreground">
                No applied proposals yet.
              </div>
            )}

            <ul className="divide-y divide-border">
              {(proposalTab === "open" ? openProposals : appliedProposals).map((p) => (
                <ProposalRow
                  key={p.id}
                  proposal={p}
                  onApprove={() => resolveProposal.mutate({ id: p.id, status: "approved" })}
                  onDismiss={() => resolveProposal.mutate({ id: p.id, status: "dismissed" })}
                />
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
};

const KpiBox = ({
  value,
  label,
  tone,
  onClick,
}: {
  value: number;
  label: string;
  tone?: string;
  onClick: () => void;
}) => (
  <button
    type="button"
    onClick={onClick}
    title="Open the dashboard"
    className="border-border px-4 py-2.5 text-left transition-colors hover:bg-muted/40 [&:not(:first-child)]:border-l"
  >
    <p className={cn("text-xl font-semibold tabular-nums text-foreground", tone)}>{value}</p>
    <p className="text-2xs text-muted-foreground">{label}</p>
  </button>
);

const ProposalRow = ({
  proposal: p,
  onApprove,
  onDismiss,
}: {
  proposal: Proposal;
  onApprove: () => void;
  onDismiss: () => void;
}) => {
  const checksAll = p.checks.length > 0 && p.checks.every((c) => c.status === "pass");
  const checksFailing = p.checks.some((c) => c.status === "fail");
  const navigate = useNavigate();

  return (
    <li className="flex items-center gap-3 px-5 py-3.5 hover:bg-muted/30 transition-colors">
      {/* Agent avatar */}
      <div
        className={cn(
          "h-9 w-9 shrink-0 rounded-lg flex items-center justify-center",
          AGENT_COLORS[p.agent_name] || "bg-muted",
        )}
      >
        <MessageSquare className="h-4 w-4 text-white" />
      </div>

      {/* Title + meta */}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground truncate">{p.title}</p>
        <p className="text-xs text-muted-foreground truncate">
          #{p.id.slice(0, 4)} by {agentLabel(p.agent_name)}, {relativeTime(p.created_at)}
        </p>
      </div>

      {/* Checks badge */}
      {p.checks.length > 0 && (
        <span
          className={cn(
            "shrink-0 rounded-full px-2.5 py-1 text-2xs font-medium border",
            checksAll
              ? "bg-success-soft text-success-strong border-success/30"
              : checksFailing
                ? "bg-warning-soft text-warning-strong border-warning/30"
                : "bg-muted text-muted-foreground border-border",
          )}
        >
          {checksAll
            ? "All checks passed"
            : checksFailing
              ? `${p.checks.filter((c) => c.status === "fail").length} check needs you`
              : "Checks pending"}
        </span>
      )}

      {/* Before → After */}
      {p.before_label && p.after_label && (
        <div className="shrink-0 flex items-center gap-1.5 text-xs">
          <span className="text-muted-foreground line-through">{p.before_label}</span>
          <ArrowRight className="h-3 w-3 text-muted-foreground/60" />
          <span className="font-medium text-foreground">{p.after_label}</span>
        </div>
      )}

      {/* Actions (only for open) */}
      {p.status === "open" && (
        <div className="shrink-0 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onApprove}
            className="rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            Approve
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-md border border-border px-2.5 py-1 text-2xs font-medium text-muted-foreground hover:bg-muted"
          >
            Dismiss
          </button>
        </div>
      )}

      {p.status === "approved" || p.status === "executed" ? (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
      ) : null}
    </li>
  );
};
