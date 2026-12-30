import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, Download, MessageSquare, RefreshCw, Sparkles, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLabels } from "@/contexts/LabelsContext";
import { usePermissions } from "@/hooks/usePermissions";
import { apiAuthHeaders } from "@/lib/api-invoke";
import { logActivity } from "@/hooks/useActivityLogs";
import { cn } from "@/lib/utils";
import { ONBOARDING_TEMPLATE_URL } from "@/data/onboardingTemplate";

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
  /** Managers and admins only: the KPI bar's headline. */
  portfolio?: { projects: number; arr_cr: number; awaiting_acceptance: number } | null;
  items?: {
    tone: Tone;
    project_id: string;
    merchant: string;
    title: string;
    detail: string;
    action: { label: string; prompt: string; draft?: boolean };
  }[];
  /** Flagged projects that didn't fit in the list. */
  more?: number;
  /** Workspace setup progress, for people who can change settings. */
  setup?: { set_up: number; total: number } | null;
}

interface ProjectHints {
  summary: string | null;
  suggestions: { label: string; prompt: string; draft?: boolean }[];
}

const fetchBrief = async <T,>(body: Record<string, unknown>): Promise<T> => {
  const res = await fetch("/api/public/buddy-brief", {
    method: "POST",
    headers: await apiAuthHeaders(),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Couldn't load the brief");
  return (await res.json()) as T;
};

const STRIPE: Record<Tone, string> = {
  bad: "bg-destructive",
  warn: "bg-warning",
  info: "bg-info",
  ok: "bg-success",
};

const storage = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  },
};

/**
 * Today's brief: what needs this person, each with one next step. Shown once a
 * day at the top of an empty Buddy chat; dismissing it hides it until tomorrow.
 */
export const DailyBrief = ({ onPick }: { onPick: (prompt: string, draft?: boolean) => void }) => {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const { getLabel } = useLabels();
  const { isSuperAdmin, isTenantAdmin } = usePermissions();
  const today = new Date().toISOString().slice(0, 10);
  const dismissKey = `buddy:brief-dismissed:${currentUser?.id}:${today}`;
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => setDismissed(storage.get(dismissKey) === "1"), [dismissKey]);

  const setupDismissKey = `buddy:setup-hidden:${currentUser?.id}`;
  const [setupHidden, setSetupHidden] = useState(false);
  useEffect(() => setSetupHidden(storage.get(setupDismissKey) === "1"), [setupDismissKey]);

  const { data, isLoading } = useQuery({
    queryKey: ["buddy-brief", currentUser?.id, currentUser?.tenantId, today],
    enabled: !!currentUser,
    staleTime: 5 * 60_000,
    queryFn: () => fetchBrief<Brief>({}),
  });

  useEffect(() => {
    if (!data?.enabled || !currentUser) return;
    const viewedKey = `buddy:brief-viewed:${currentUser.id}:${today}`;
    if (storage.get(viewedKey)) return;
    storage.set(viewedKey, "1");
    void logActivity({
      action_type: "ai",
      category: "buddy_brief",
      description: "Viewed the daily brief",
      metadata: { counts: data.counts, items: data.items?.length || 0 },
    });
  }, [data, currentUser, today]);

  // Browser fallback: the cron system (/api/public/cron?job=buddy-propose) is
  // the primary trigger. This fires as a best-effort fallback if the user opens
  // the app and cron hasn't run yet today.
  useEffect(() => {
    if (!currentUser) return;
    const runKey = `buddy:agents-ran:${currentUser.tenantId}:${today}`;
    if (storage.get(runKey) === "1") return;
    storage.set(runKey, "1");
    void (async () => {
      try {
        await fetch("/api/public/buddy-propose", {
          method: "POST",
          headers: await apiAuthHeaders(),
        });
      } catch { /* best-effort */ }
    })();
  }, [currentUser, today]);

  if (isLoading)
    return (
      <div
        className="h-40 animate-pulse rounded-xl border border-border bg-muted/40"
        aria-label="Loading today's brief"
      />
    );

  const setupNudge =
    (isSuperAdmin || isTenantAdmin) && !setupHidden && data?.setup && data.setup.set_up < data.setup.total ? (
      <div className="relative flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary-soft px-4 py-3">
        <button
          type="button"
          onClick={() => {
            setSetupHidden(true);
            storage.set(setupDismissKey, "1");
          }}
          className="absolute right-2 top-2 rounded-md p-0.5 text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
          title="Hide setup card"
        >
          <X className="h-3.5 w-3.5" />
        </button>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">Set up this workspace</p>
          <p className="text-xs text-muted-foreground">
            {data.setup.set_up} of {data.setup.total} areas set up. Answer Buddy's questions, or
            fill in the onboarding sheet and attach it.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <a
            href={ONBOARDING_TEMPLATE_URL}
            download
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Download className="h-3.5 w-3.5" /> Onboarding sheet
          </a>
          <button
            type="button"
            onClick={() => onPick("Onboard my account")}
            className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            Start
          </button>
        </div>
      </div>
    ) : null;

  if (!data?.enabled) return setupNudge;

  if (dismissed) {
    return (
      <div className="space-y-3">
        {setupNudge}
        <button
          type="button"
          onClick={() => {
            storage.set(dismissKey, "0");
            setDismissed(false);
          }}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
        >
          <Sparkles className="h-3.5 w-3.5" /> Show today's brief
        </button>
      </div>
    );
  }

  const counts = data.counts || {
    attention: 0,
    blocked: 0,
    go_lives_at_risk: 0,
    overdue: 0,
    flagged: 0,
    ready_to_hand_over: 0,
  };
  const items = data.items || [];
  const more = data.more || 0;
  const { flagged, ready_to_hand_over: ready } = counts;
  const readyNote = ready ? `${ready} ${ready === 1 ? "is" : "are"} ready to hand over.` : "";
  const headline = flagged
    ? `${flagged} project${flagged === 1 ? " needs" : "s need"} you today.${readyNote ? ` ${readyNote}` : ""}`
    : readyNote || "Nothing urgent today.";
  const dateLabel = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const openDashboard = () => navigate({ to: "/dashboard" });

  return (
    <div className="space-y-3">
      {setupNudge}
      <section
        className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
        aria-label="Today's brief"
      >
        <div className="flex items-start justify-between gap-3 bg-hero px-4 py-3.5 text-hero-foreground">
          <div className="min-w-0">
            <p className="text-2xs opacity-75">
              {dateLabel} · {data.scope_label}
            </p>
            <p className="heading-card mt-0.5">{`${data.first_name} — ${headline}`}</p>
            {data.portfolio && (
              <p className="mt-0.5 text-2xs opacity-75">
                Pipeline {getLabel("field_arr")}{" "}
                {data.portfolio.arr_cr % 1 === 0
                  ? data.portfolio.arr_cr.toFixed(0)
                  : data.portfolio.arr_cr.toFixed(1)}{" "}
                Cr
                {data.portfolio.awaiting_acceptance > 0 &&
                  ` · ${data.portfolio.awaiting_acceptance} handover${data.portfolio.awaiting_acceptance === 1 ? "" : "s"} waiting to be accepted`}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Dismiss today's brief"
            title="Dismiss until tomorrow"
            onClick={() => {
              storage.set(dismissKey, "1");
              setDismissed(true);
            }}
            className="rounded-md p-1 opacity-70 hover:bg-white/10 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid grid-cols-2 border-b border-border sm:grid-cols-4">
          <Count
            value={counts.attention}
            label="Need attention"
            tone={counts.attention ? "text-destructive-strong" : undefined}
            onClick={openDashboard}
          />
          <Count
            value={counts.blocked}
            label="Blocked"
            tone={counts.blocked ? "text-warning-strong" : undefined}
            onClick={openDashboard}
          />
          <Count
            value={counts.go_lives_at_risk}
            label="Go-lives at risk this week"
            tone={counts.go_lives_at_risk ? "text-warning-strong" : undefined}
            onClick={openDashboard}
          />
          <Count value={counts.overdue} label="Overdue items" onClick={openDashboard} />
        </div>
        {items.length > 0 && (
          <ul className="divide-y divide-border">
            {items.map((it) => (
              <li
                key={it.project_id}
                className="grid grid-cols-[4px_minmax(0,1fr)_auto] items-center gap-3 py-2.5 pr-3"
              >
                <span className={cn("h-full min-h-9 rounded-r", STRIPE[it.tone])} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{it.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{it.detail}</p>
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
                    onPick(it.action.prompt, it.action.draft);
                  }}
                  className="shrink-0 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:border-primary/40 hover:bg-primary-soft"
                >
                  {it.action.label}
                </button>
              </li>
            ))}
          </ul>
        )}
        {items.length >= 2 && (
          <div className="border-t border-border px-4 py-2.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                void logActivity({
                  action_type: "ai",
                  category: "buddy_brief",
                  description: `Used daily brief: handle all ${items.length} items`,
                });
                const prompt = `Handle these ${items.length} projects that need attention today:\n${items.map((it, i) => `${i + 1}. ${it.merchant} — ${it.title.replace(it.merchant + ": ", "")}`).join("\n")}\nFor each one, propose the right action.`;
                onPick(prompt);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Let Buddy handle all {items.length}
            </button>
            {more > 0 && (
              <button
                type="button"
                onClick={openDashboard}
                className="text-xs font-medium text-primary hover:underline"
              >
                +{more} more on dashboard
              </button>
            )}
          </div>
        )}
        {more > 0 && items.length < 2 && (
          <button
            type="button"
            onClick={openDashboard}
            className="w-full border-t border-border px-4 py-2 text-left text-xs font-medium text-primary hover:bg-primary-soft"
          >
            And {more} more on the dashboard
          </button>
        )}
      </section>
      <ProposalsList />
    </div>
  );
};

const ProposalsSummary = () => {
  const { currentUser } = useAuth();
  const { data: count = 0 } = useQuery({
    queryKey: ["buddy-proposals-count", currentUser?.tenantId],
    enabled: !!currentUser,
    staleTime: 30_000,
    queryFn: async () => {
      const { count } = await supabase
        .from("proposals_v" as any)
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", currentUser!.tenantId)
        .eq("status", "open");
      return count || 0;
    },
  });

  if (count === 0) return null;

  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm">
      <Sparkles className="h-4 w-4 shrink-0 text-primary" />
      <span className="text-foreground">
        <strong>{count}</strong> agent proposal{count === 1 ? "" : "s"} waiting for your review.
        {" "}Ask Buddy to show them, or click one from the list above.
      </span>
    </div>
  );
};

/** One-line status and next-step suggestions for the project Buddy is opened on. */
export const ProjectSuggestions = ({
  projectId,
  onPick,
}: {
  projectId: string;
  onPick: (prompt: string, draft?: boolean) => void;
}) => {
  const { data, isLoading } = useQuery({
    queryKey: ["buddy-project-hints", projectId],
    staleTime: 2 * 60_000,
    queryFn: () => fetchBrief<ProjectHints>({ project_id: projectId }),
  });
  if (isLoading) return <div className="h-16 animate-pulse rounded-lg bg-muted/50" />;
  if (!data) return null;
  return (
    <div className="space-y-2">
      {data.summary && <p className="text-sm text-muted-foreground">{data.summary}</p>}
      <p className="eyebrow">Suggested</p>
      <div className="flex flex-wrap gap-2">
        {data.suggestions.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => onPick(s.prompt, s.draft)}
            className="rounded-full border border-info/30 bg-info-soft px-3 py-1.5 text-xs font-medium text-info-strong transition-colors hover:border-info/60"
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
};

const Count = ({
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

const greeting = () => {
  const h = Number(
    new Date().toLocaleString("en-IN", {
      hour: "numeric",
      hour12: false,
      timeZone: "Asia/Kolkata",
    }),
  );
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
};

interface Proposal {
  id: string;
  project_id: string | null;
  agent_name: string;
  title: string;
  detail: string | null;
  action_name: string;
  before_label: string | null;
  after_label: string | null;
  checks: { name: string; status: "pass" | "fail" | "pending"; detail?: string }[];
  status: string;
  created_at: string;
}

const AGENT_COLORS: Record<string, string> = {
  buddy_delivery: "bg-blue-700",
  buddy_intake: "bg-amber-700",
  buddy_quality: "bg-purple-700",
  buddy: "bg-primary",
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

const relativeTime = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "yesterday";
  return `${days}d ago`;
};

export const ProposalsList = () => {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"open" | "applied">("open");
  const [refreshing, setRefreshing] = useState(false);

  const { data: proposals = [] } = useQuery({
    queryKey: ["buddy-proposals", currentUser?.tenantId],
    enabled: !!currentUser,
    staleTime: 30_000,
    queryFn: async () => {
      const { data } = await supabase
        .from("proposals_v" as any)
        .select("*")
        .eq("tenant_id", currentUser!.tenantId)
        .order("created_at", { ascending: false })
        .limit(50);
      return (data || []) as unknown as Proposal[];
    },
  });

  const refresh = async () => {
    setRefreshing(true);
    try {
      await fetch("/api/public/buddy-propose?refresh=true", {
        method: "POST",
        headers: await apiAuthHeaders(),
      });
      await queryClient.invalidateQueries({ queryKey: ["buddy-proposals"] });
      await queryClient.invalidateQueries({ queryKey: ["buddy-proposals-by-agent"] });
    } catch { /* best-effort */ }
    setRefreshing(false);
  };

  const openP = proposals.filter((p) => p.status === "open");
  const appliedP = proposals.filter((p) => p.status === "approved" || p.status === "executed");
  const display = tab === "open" ? openP : appliedP;

  if (proposals.length === 0) return null;

  const openProposal = (id: string) =>
    navigate({ to: "/changes/$proposalId", params: { proposalId: id } });

  return (
    <section className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-border">
        <div className="flex-1">
          <p className="text-sm font-semibold text-foreground">Changes for your review</p>
          <p className="text-2xs text-muted-foreground">
            Buddy&apos;s agents propose. Nothing is applied until you approve it.
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          title="Re-run agents and refresh proposals"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
        </button>
      </div>
      <div className="flex items-center gap-4 border-b border-border px-4 py-2">
        <button
          type="button"
          onClick={() => setTab("open")}
          className={cn(
            "text-xs font-semibold transition-colors",
            tab === "open" ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {openP.length} open
        </button>
        <button
          type="button"
          onClick={() => setTab("applied")}
          className={cn(
            "text-xs font-medium transition-colors",
            tab === "applied" ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {appliedP.length} applied
        </button>
      </div>
      {display.length === 0 ? (
        <div className="px-4 py-6 text-center text-xs text-muted-foreground">
          {tab === "open" ? "No pending proposals." : "No applied proposals yet."}
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {display.map((p) => {
            const checksAll = p.checks.length > 0 && p.checks.every((c) => c.status === "pass");
            const checksFailing = p.checks.some((c) => c.status === "fail");
            return (
              <li
                key={p.id}
                role="button"
                tabIndex={0}
                onClick={() => openProposal(p.id)}
                onKeyDown={(e) => e.key === "Enter" && openProposal(p.id)}
                className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-muted/30 transition-colors"
              >
                <div
                  className={cn(
                    "h-8 w-8 shrink-0 rounded-lg flex items-center justify-center",
                    AGENT_COLORS[p.agent_name] || "bg-muted",
                  )}
                >
                  <MessageSquare className="h-3.5 w-3.5 text-white" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-foreground truncate">{p.title}</p>
                  <p className="text-2xs text-muted-foreground truncate">
                    #{p.id.slice(0, 8)} by {agentLabel(p.agent_name)}, {relativeTime(p.created_at)}
                  </p>
                </div>
                {p.checks.length > 0 && (
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium border",
                      checksAll
                        ? "bg-success-soft text-success-strong border-success/30"
                        : checksFailing
                          ? "bg-warning-soft text-warning-strong border-warning/30"
                          : "bg-muted text-muted-foreground border-border",
                    )}
                  >
                    {checksAll
                      ? "All checks passed"
                      : `${p.checks.filter((c) => c.status === "fail").length} check needs you`}
                  </span>
                )}
                {p.before_label && p.after_label && (
                  <div className="shrink-0 hidden sm:flex items-center gap-1 text-2xs">
                    <span className="text-muted-foreground line-through">{p.before_label}</span>
                    <ArrowRight className="h-2.5 w-2.5 text-muted-foreground/60" />
                    <span className="font-medium text-foreground">{p.after_label}</span>
                  </div>
                )}
                {p.status === "open" && (
                  <span className="shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-2xs font-semibold text-green-800 dark:bg-green-900/40 dark:text-green-300">
                    Open
                  </span>
                )}
                {(p.status === "approved" || p.status === "executed") && (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
