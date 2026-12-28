import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  MessageSquare,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { apiAuthHeaders } from "@/lib/api-invoke";
import { cn } from "@/lib/utils";

interface BriefData {
  greeting: string;
  summary: string;
  day_label: string;
  meta: string;
  proposals: Proposal[];
  timeline: TimelineProject[];
  activity: ActivityItem[];
  project_count: number;
}

interface ProposalAction {
  action_name: string;
  action_params: Record<string, unknown>;
  label?: string;
}

interface Proposal {
  id: string;
  project_id: string | null;
  agent_name: string;
  title: string;
  detail: string | null;
  action_name: string;
  action_params: Record<string, unknown> | null;
  actions?: ProposalAction[];
  before_label: string | null;
  after_label: string | null;
  checks: { name: string; status: "pass" | "fail" | "pending"; detail?: string }[];
  status: string;
  created_at: string;
}

interface TimelineProject {
  id: string;
  name: string;
  state: string;
  state_label: string;
  go_live: string;
  days_until: number;
  progress_pct: number;
  owner_name: string | null;
  late: boolean;
}

interface ActivityItem {
  id: string;
  description: string;
  category: string;
  time: string;
  created_at: string;
  metadata: Record<string, unknown> | null;
}

const STATE_BADGE: Record<string, string> = {
  in_progress: "bg-muted text-foreground border-border",
  not_started: "bg-muted text-foreground border-border",
  blocked: "bg-destructive/10 text-destructive border-destructive/30",
  on_hold: "bg-warning/10 text-warning-strong border-warning/30",
};

const AGENT_COLORS: Record<string, string> = {
  buddy_delivery: "bg-blue-700",
  buddy_intake: "bg-amber-700",
  buddy_quality: "bg-purple-700",
  buddy: "bg-primary",
};

const shortDate = (d: string) =>
  new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export const BuddyBriefTab = ({
  onAsk,
}: {
  onAsk: (prompt: string) => void;
}) => {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const [askInput, setAskInput] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["buddy-brief-tab", currentUser?.tenantId],
    enabled: !!currentUser,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await fetch("/api/public/buddy-brief", {
        method: "POST",
        headers: await apiAuthHeaders(),
        body: JSON.stringify({ mode: "tab" }),
      });
      if (!res.ok) throw new Error("Couldn't load brief");
      return (await res.json()) as BriefData;
    },
  });

  const refresh = async () => {
    setRefreshing(true);
    try {
      await fetch("/api/public/buddy-propose?refresh=true", {
        method: "POST",
        headers: await apiAuthHeaders(),
      });
      await queryClient.invalidateQueries({ queryKey: ["buddy-brief-tab"] });
      await queryClient.invalidateQueries({ queryKey: ["buddy-proposals"] });
    } catch { /* best-effort */ }
    setRefreshing(false);
  };

  const approve = useMutation({
    mutationFn: async (proposal: Proposal) => {
      const headers = await apiAuthHeaders();
      const results: Record<string, unknown>[] = [];

      // Multi-action: execute all actions in sequence
      const actionList: { name: string; params: Record<string, unknown> }[] = [];
      const embeddedActions = (proposal.action_params as any)?._actions as ProposalAction[] | undefined;
      const multiActions = proposal.actions || embeddedActions;
      if (multiActions && multiActions.length > 0) {
        for (const a of multiActions) {
          const p = { ...a.action_params };
          delete (p as any).changes;
          delete (p as any).missing;
          actionList.push({ name: a.action_name, params: p });
        }
      } else {
        const p = { ...(proposal.action_params || {}) };
        delete (p as any).changes;
        delete (p as any).missing;
        actionList.push({ name: proposal.action_name, params: p });
      }

      for (const action of actionList) {
        const res = await fetch("/api/public/ai-actions", {
          method: "POST",
          headers,
          body: JSON.stringify({ mode: "execute", action: action.name, params: action.params }),
        });
        results.push(await res.json());
      }

      await supabase
        .from("buddy_proposals" as any)
        .update({
          status: "applied",
          resolved_by: currentUser!.id,
          resolved_at: new Date().toISOString(),
          execution_result: results.length === 1 ? results[0] : { actions: results },
        } as any)
        .eq("id", proposal.id);

      return results;
    },
    onSuccess: (_data, proposal) => {
      toast.success(`Applied: ${proposal.title}`);
      queryClient.invalidateQueries({ queryKey: ["buddy-brief-tab"] });
      queryClient.invalidateQueries({ queryKey: ["buddy-proposals"] });
    },
    onError: (_err, proposal) => {
      toast.error(`Couldn't apply: ${proposal.title}`);
    },
  });

  const dismiss = useMutation({
    mutationFn: async (proposal: Proposal) => {
      await supabase
        .from("buddy_proposals" as any)
        .update({
          status: "dismissed",
          resolved_by: currentUser!.id,
          resolved_at: new Date().toISOString(),
        } as any)
        .eq("id", proposal.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["buddy-brief-tab"] });
      queryClient.invalidateQueries({ queryKey: ["buddy-proposals"] });
    },
  });

  const handleAsk = () => {
    if (!askInput.trim()) return;
    onAsk(askInput.trim());
    setAskInput("");
  };

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background">
      <article className="mx-auto max-w-3xl px-5 py-8 space-y-10">
        {/* Header */}
        <header>
          <div className="flex items-start justify-between gap-4">
            <h1 className="text-4xl font-serif font-bold text-foreground tracking-tight">
              {data.day_label}
            </h1>
            <button
              type="button"
              onClick={refresh}
              disabled={refreshing}
              className="mt-1 flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
          <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
            <Sparkles className="h-4 w-4" />
            {data.meta}
          </p>
        </header>

        {/* Opening paragraph */}
        <section className="text-lg leading-relaxed text-foreground space-y-2">
          <p>
            {data.greeting} {data.summary}
          </p>
        </section>

        {/* Needs your answer */}
        {data.proposals.length > 0 && (
          <section className="space-y-5">
            <h2 className="text-xl font-bold text-foreground">Needs your answer</h2>
            {data.proposals.map((p) => (
              <ProposalCard
                key={p.id}
                proposal={p}
                onApprove={() => approve.mutate(p)}
                onDismiss={() => dismiss.mutate(p)}
                approving={approve.isPending && approve.variables?.id === p.id}
                navigate={navigate}
              />
            ))}
          </section>
        )}

        {/* What's coming up — timeline */}
        {data.timeline.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-foreground">What's coming up</h2>
            <TimelineChart projects={data.timeline} navigate={navigate} />
          </section>
        )}

        {/* What I did today */}
        {data.activity.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-foreground">What I did today</h2>
            <div className="divide-y divide-border">
              {data.activity.map((a) => (
                <ActivityRow key={a.id} item={a} />
              ))}
            </div>
          </section>
        )}

        {/* Ask input */}
        <div className="sticky bottom-4 flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 shadow-lg">
          <input
            type="text"
            value={askInput}
            onChange={(e) => setAskInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAsk()}
            placeholder="Ask, and Buddy adds the answer to this page"
            className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
          />
          <button
            type="button"
            onClick={handleAsk}
            disabled={!askInput.trim()}
            className="shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            Add
          </button>
        </div>

        {/* Refresh agent scan */}
        <div className="flex justify-center pb-4">
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            Re-run agents
          </button>
        </div>
      </article>
    </div>
  );
};

// ── Proposal card with inline approve/dismiss ────────────────────────────

const ACTION_VERB: Record<string, string> = {
  send_notification: "Send notification & email",
  assign_owner: "Assign owner",
  update_project_field: "Update project",
  transfer_project: "Transfer to next team",
  flag_risk: "Flag risk",
  add_checklist_comment: "Add note",
  complete_checklist_item: "Update checklist",
  archive_project: "Archive project",
};

const ProposalCard = ({
  proposal,
  onApprove,
  onDismiss,
  approving,
  navigate,
}: {
  proposal: Proposal;
  onApprove: () => void;
  onDismiss: () => void;
  approving: boolean;
  navigate: ReturnType<typeof useNavigate>;
}) => {
  // Find merchant name: look for known patterns in the detail text
  const params = proposal.action_params as Record<string, any> | null;
  const projectName = params?.project_name || null;

  // Strip "Agent guidance:" suffix from detail for display
  const rawDetail = proposal.detail || "";
  const cleanDetail = rawDetail.replace(/\n\nAgent guidance:.*$/s, "").trim();

  // Extract merchant name from title for the highlighted badge
  const titleParts = proposal.title.match(
    /^(?:Notify|Escalate|Ask|Nudge|Give|Assign|Hand|Move|Resume|Flag|Log)\s+(.+?)(?:\s+(?:to|about|for|—|:))/i,
  );
  const merchantInTitle = proposal.title.match(
    /(?:on|from)\s+(.+?)(?:\s*(?:—|:|\.|$))/i,
  );
  const merchantName = projectName || titleParts?.[1]?.trim() || merchantInTitle?.[1]?.trim();

  const embeddedActions = (proposal.action_params as any)?._actions as ProposalAction[] | undefined;
  const multiActions = proposal.actions || embeddedActions;
  const actionLabel = multiActions && multiActions.length > 1
    ? multiActions.map((a) => a.label || ACTION_VERB[a.action_name] || a.action_name.replace(/_/g, " ")).join(" + ")
    : ACTION_VERB[proposal.action_name] || proposal.action_name.replace(/_/g, " ");

  return (
    <div className="space-y-3">
      <p className="text-base leading-relaxed text-foreground">
        {merchantName && proposal.project_id && (
          <button
            type="button"
            onClick={() =>
              navigate({ to: "/projects/$projectId", params: { projectId: proposal.project_id! } })
            }
            className="mr-1.5 inline rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground hover:bg-muted/80"
          >
            {merchantName}
          </button>
        )}
        {cleanDetail || proposal.title}
      </p>
      <div className="flex items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{proposal.title}</p>
          <p className="text-xs text-muted-foreground">
            {proposal.before_label && proposal.after_label
              ? `${proposal.before_label} → ${proposal.after_label}`
              : actionLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={onApprove}
          disabled={approving}
          className="shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {approving ? "Applying…" : "Yes, do it"}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          No
        </button>
      </div>
    </div>
  );
};

// ── Timeline / Gantt chart ───────────────────────────────────────────────

const TimelineChart = ({
  projects,
  navigate,
}: {
  projects: TimelineProject[];
  navigate: ReturnType<typeof useNavigate>;
}) => {
  // Calculate date range: 2 months before today to 3 months after
  const now = new Date();
  const rangeStart = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  const rangeEnd = new Date(now.getFullYear(), now.getMonth() + 4, 0);
  const totalMs = rangeEnd.getTime() - rangeStart.getTime();

  const months: { label: string; left: number }[] = [];
  for (let d = new Date(rangeStart); d < rangeEnd; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const pct = ((d.getTime() - rangeStart.getTime()) / totalMs) * 100;
    months.push({
      label: d.toLocaleDateString("en-IN", { month: "short" }),
      left: pct,
    });
  }

  const todayPct = ((now.getTime() - rangeStart.getTime()) / totalMs) * 100;

  // Each bar: kickoff is estimated at go_live - 90 days (or rangeStart if earlier)
  const rows = projects.map((p) => {
    const goLive = new Date(p.go_live);
    const kickoff = new Date(goLive.getTime() - 90 * 86_400_000);
    const barStart = Math.max(0, ((Math.max(kickoff.getTime(), rangeStart.getTime()) - rangeStart.getTime()) / totalMs) * 100);
    const barEnd = Math.min(100, ((goLive.getTime() - rangeStart.getTime()) / totalMs) * 100);
    const barWidth = Math.max(2, barEnd - barStart);
    const filledWidth = (p.progress_pct / 100) * barWidth;

    return { ...p, barStart, barWidth, filledWidth, barEnd };
  });

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <div className="relative px-4 pt-3 pb-2">
        {/* Month labels */}
        <div className="relative h-6 text-xs text-muted-foreground">
          {months.map((m) => (
            <span key={m.label} className="absolute" style={{ left: `${m.left}%` }}>
              {m.label}
            </span>
          ))}
          {/* Today marker */}
          <span
            className="absolute -top-0.5 rounded bg-foreground px-1.5 py-0.5 text-2xs font-semibold text-background"
            style={{ left: `${todayPct}%`, transform: "translateX(-50%)" }}
          >
            Today
          </span>
        </div>
      </div>

      <div className="divide-y divide-border/50">
        {rows.map((r) => (
          <div
            key={r.id}
            className="grid grid-cols-[180px_minmax(0,1fr)_100px] items-center gap-2 px-4 py-2.5 hover:bg-muted/30 transition-colors"
          >
            {/* Project label */}
            <div className="min-w-0">
              <button
                type="button"
                onClick={() =>
                  navigate({ to: "/projects/$projectId", params: { projectId: r.id } })
                }
                className="block truncate text-sm font-semibold text-foreground hover:text-primary"
              >
                {r.name}
              </button>
              <p className={cn("text-2xs", r.late ? "text-destructive font-medium" : "text-muted-foreground")}>
                {shortDate(r.go_live)},{" "}
                {r.late
                  ? `${Math.abs(r.days_until)} day${Math.abs(r.days_until) === 1 ? "" : "s"} late`
                  : `in ${r.days_until} day${r.days_until === 1 ? "" : "s"}`}
              </p>
            </div>

            {/* Bar */}
            <div className="relative h-5">
              {/* Today line */}
              <div
                className="absolute top-0 bottom-0 w-px bg-border"
                style={{ left: `${todayPct}%` }}
              />
              {/* Background bar (remaining) */}
              <div
                className="absolute top-1 h-3 rounded-full bg-muted"
                style={{ left: `${r.barStart}%`, width: `${r.barWidth}%` }}
              />
              {/* Filled bar (progress) */}
              <div
                className={cn(
                  "absolute top-1 h-3 rounded-full",
                  r.late ? "bg-destructive" : r.state === "blocked" ? "bg-destructive" : "bg-primary",
                )}
                style={{ left: `${r.barStart}%`, width: `${r.filledWidth}%` }}
              />
            </div>

            {/* Status badge */}
            <div className="flex justify-end">
              <span
                className={cn(
                  "rounded-md border px-2 py-0.5 text-2xs font-medium capitalize",
                  STATE_BADGE[r.state] || STATE_BADGE.in_progress,
                )}
              >
                {r.state_label}
              </span>
            </div>
          </div>
        ))}
      </div>

      <p className="px-4 py-2.5 text-2xs text-muted-foreground border-t border-border">
        Each bar runs from kick-off to go-live. The solid part is checklist progress.
      </p>
    </div>
  );
};

// ── Activity row ─────────────────────────────────────────────────────────

const ActivityRow = ({ item }: { item: ActivityItem }) => {
  const [expanded, setExpanded] = useState(false);
  const details = item.metadata
    ? Object.entries(item.metadata)
        .filter(([k]) => k !== "action" && k !== "via" && k !== "log_category")
        .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    : [];

  return (
    <div className="py-3">
      <button
        type="button"
        onClick={() => details.length > 0 && setExpanded(!expanded)}
        className="flex w-full items-center gap-3 text-left"
      >
        {details.length > 0 ? (
          expanded ? (
            <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
          )
        ) : (
          <span className="h-3 w-3 shrink-0" />
        )}
        <span className="flex-1 text-sm text-foreground">{item.description}</span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{item.time}</span>
      </button>
      {expanded && details.length > 0 && (
        <div className="mt-1.5 ml-6 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground space-y-0.5">
          {details.map((d) => (
            <p key={d}>{d}</p>
          ))}
        </div>
      )}
    </div>
  );
};
