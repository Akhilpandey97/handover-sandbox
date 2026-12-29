import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  MessageSquare,
  Minus,
  Plus,
  X,
  XCircle,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useProjects } from "@/contexts/ProjectContext";
import { useLabels } from "@/contexts/LabelsContext";
import { apiAuthHeaders } from "@/lib/api-invoke";
import { cn } from "@/lib/utils";

interface Proposal {
  id: string;
  tenant_id: string;
  project_id: string | null;
  agent_name: string;
  title: string;
  detail: string | null;
  action_name: string;
  action_params: Record<string, unknown> | null;
  before_label: string | null;
  after_label: string | null;
  checks: { name: string; status: "pass" | "fail" | "pending"; detail?: string }[];
  status: string;
  resolved_by: string | null;
  resolved_at: string | null;
  execution_result: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

interface Change {
  field: string;
  before: string;
  after: string;
}

const AGENT_COLORS: Record<string, string> = {
  buddy_delivery: "bg-blue-700",
  buddy_intake: "bg-amber-700",
  buddy_quality: "bg-purple-700",
  buddy: "bg-primary",
};

const AGENT_LABELS: Record<string, string> = {
  buddy_delivery: "Buddy Delivery",
  buddy_intake: "Buddy Intake",
  buddy_quality: "Buddy Quality",
  buddy: "Buddy",
};

const relativeTime = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "yesterday";
  return `${days} days ago`;
};

function deriveChanges(p: Proposal): Change[] {
  const params = p.action_params || {};
  if (Array.isArray(params.changes)) return params.changes as Change[];

  if (p.action_name === "transfer_project") {
    const changes: Change[] = [];
    if (p.before_label && p.after_label) {
      changes.push({ field: "Team", before: p.before_label, after: p.after_label });
    }
    return changes;
  }

  if (p.action_name === "assign_owner" && p.before_label && p.after_label) {
    return [{ field: "Owner", before: p.before_label || "Unassigned", after: p.after_label }];
  }

  if (p.action_name === "flag_risk" && p.after_label) {
    return [{ field: "Risk level", before: p.before_label || "None", after: p.after_label }];
  }

  if (p.before_label || p.after_label) {
    return [{ field: "Value", before: p.before_label || "—", after: p.after_label || "—" }];
  }

  return [];
}

export const ProposalDetail = ({ proposalId }: { proposalId: string }) => {
  const { currentUser } = useAuth();
  const { projects } = useProjects();
  const { teamLabels } = useLabels();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [reviewNote, setReviewNote] = useState("");
  const [dismissReason, setDismissReason] = useState("");
  const [showDismissForm, setShowDismissForm] = useState(false);

  const { data: proposal, isLoading } = useQuery({
    queryKey: ["proposal-detail", proposalId],
    enabled: !!currentUser,
    queryFn: async () => {
      const { data } = await supabase
        .from("buddy_proposals" as any)
        .select("*")
        .eq("id", proposalId)
        .maybeSingle();
      return data as unknown as Proposal | null;
    },
  });

  // Re-validate: check if the project state has changed since the proposal was created
  const staleReason = (() => {
    if (!proposal || proposal.status !== "open" || !proposal.project_id) return null;
    const proj = projects.find((p) => p.id === proposal.project_id);
    if (!proj) return "Project no longer exists or is not in your scope.";
    if (proposal.action_name === "transfer_project" && proposal.before_label) {
      const currentStage = teamLabels[proj.currentStage] || proj.currentStage;
      if (currentStage !== proposal.before_label)
        return `Project stage has changed from "${proposal.before_label}" to "${currentStage}" since this proposal was created.`;
    }
    if (proposal.action_name === "assign_owner" && proposal.before_label) {
      const currentOwner = proj.assignedOwnerName || "Unassigned";
      if (currentOwner !== proposal.before_label)
        return `Project owner has changed from "${proposal.before_label}" to "${currentOwner}" since this proposal was created.`;
    }
    if (proposal.action_name === "update_field" && proposal.action_params?.field === "project_state" && proposal.before_label) {
      const currentState = proj.projectState;
      if (currentState && currentState !== proposal.action_params?.from)
        return `Project state has changed since this proposal was created.`;
    }
    return null;
  })();

  const resolve = useMutation({
    mutationFn: async ({ status }: { status: "applied" | "dismissed" }) => {
      let executionResult: Record<string, unknown> | null = reviewNote
        ? { review_note: reviewNote }
        : null;

      if (status === "dismissed" && dismissReason) {
        executionResult = { ...executionResult, dismiss_reason: dismissReason };
      }

      // Execute the action when approving
      if (status === "applied" && proposal) {
        try {
          const params = { ...(proposal.action_params || {}) };
          // Remove UI-only fields from the action params
          delete params.changes;
          delete params.missing;

          const res = await fetch("/api/public/ai-actions", {
            method: "POST",
            headers: await apiAuthHeaders(),
            body: JSON.stringify({
              mode: "execute",
              action: proposal.action_name,
              params,
            }),
          });
          const result = await res.json();
          executionResult = { ...executionResult, ...result };
        } catch (err) {
          executionResult = { ...executionResult, error: String(err) };
        }
      }

      await supabase
        .from("buddy_proposals" as any)
        .update({
          status,
          resolved_by: currentUser!.id,
          resolved_at: new Date().toISOString(),
          execution_result: executionResult,
        } as any)
        .eq("id", proposalId);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["proposal-detail", proposalId] });
      queryClient.invalidateQueries({ queryKey: ["buddy-proposals"] });
    },
  });

  const project = proposal?.project_id
    ? projects.find((p) => p.id === proposal.project_id)
    : undefined;

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!proposal) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background">
        <p className="text-sm text-muted-foreground">Proposal not found.</p>
        <button
          type="button"
          onClick={() => navigate({ to: "/hi-there" })}
          className="text-sm font-medium text-primary hover:underline"
        >
          Back to Buddy
        </button>
      </div>
    );
  }

  const agentName = AGENT_LABELS[proposal.agent_name] || proposal.agent_name;
  const agentColor = AGENT_COLORS[proposal.agent_name] || "bg-muted";
  const changes = deriveChanges(proposal);
  const checksAll = proposal.checks.length > 0 && proposal.checks.every((c) => c.status === "pass");
  const checksFailing = proposal.checks.some((c) => c.status === "fail");
  const isOpen = proposal.status === "open";
  const isApplied = proposal.status === "applied" || proposal.status === "approved";
  const shortId = proposal.id.slice(0, 8);
  const goLiveDate = project?.dates?.expectedGoLiveDate;
  const goLiveDays = goLiveDate
    ? Math.ceil((new Date(goLiveDate).getTime() - Date.now()) / 86_400_000)
    : null;

  return (
    <div className="min-h-screen bg-background">
      {/* Top bar */}
      <div className="sticky top-0 z-10 border-b border-border bg-card/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-6 py-3">
          <button
            type="button"
            onClick={() => navigate({ to: "/hi-there" })}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <nav className="flex items-center gap-1 text-sm text-muted-foreground">
            <button
              type="button"
              onClick={() => navigate({ to: "/hi-there" })}
              className="hover:text-foreground"
            >
              Changes
            </button>
            <span>/</span>
            <span className="font-medium text-foreground">#{shortId}</span>
          </nav>
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-6 py-8">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
          {/* Main content */}
          <div className="min-w-0 space-y-6">
            {/* Title + status */}
            <div>
              <h1 className="text-2xl font-bold text-foreground">
                {proposal.title}{" "}
                <span className="font-normal text-muted-foreground">#{shortId}</span>
              </h1>
              <div className="mt-2 flex items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    isOpen
                      ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300"
                      : isApplied
                        ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {isOpen ? "Open" : isApplied ? "Applied" : "Closed"}
                </span>
                <span className="text-sm text-muted-foreground">
                  <strong className="font-medium text-foreground">{agentName}</strong> wants to
                  update{" "}
                  {project ? (
                    <button
                      type="button"
                      onClick={() =>
                        navigate({
                          to: "/projects/$projectId",
                          params: { projectId: project.id },
                        })
                      }
                      className="font-medium text-primary hover:underline"
                    >
                      {project.merchantName}
                    </button>
                  ) : (
                    "a project"
                  )}
                </span>
              </div>
            </div>

            {/* Agent comment */}
            <div className="flex gap-3">
              <div
                className={cn(
                  "mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                  agentColor,
                )}
              >
                <MessageSquare className="h-4 w-4 text-white" />
              </div>
              <div className="min-w-0 flex-1 rounded-xl border border-border bg-card">
                <div className="border-b border-border px-4 py-2.5">
                  <span className="text-sm font-semibold text-foreground">{agentName}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {relativeTime(proposal.created_at)}
                  </span>
                </div>
                <div className="space-y-2 px-4 py-3">
                  <p className="text-sm text-foreground">{proposal.detail || proposal.title}</p>
                  {proposal.detail && proposal.detail !== proposal.title && (
                    <p className="text-xs text-muted-foreground">
                      Based on {proposal.action_name.replace(/_/g, " ")}.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* What changes */}
            {changes.length > 0 && (
              <section className="overflow-hidden rounded-xl border border-border">
                <div className="border-b border-border bg-card px-4 py-2.5">
                  <p className="text-sm font-semibold text-foreground">What changes</p>
                </div>
                <div className="divide-y divide-border">
                  {changes.map((c, i) => (
                    <div key={i}>
                      <div className="flex items-center gap-3 bg-red-50 px-4 py-2.5 dark:bg-red-950/20">
                        <Minus className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
                        <span className="w-24 shrink-0 text-sm text-foreground">{c.field}</span>
                        <span className="text-sm font-medium text-foreground line-through">
                          {c.before}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 bg-green-50 px-4 py-2.5 dark:bg-green-950/20">
                        <Plus className="h-3.5 w-3.5 shrink-0 text-green-600 dark:text-green-400" />
                        <span className="w-24 shrink-0 text-sm text-foreground">{c.field}</span>
                        <span className="text-sm font-semibold text-foreground">{c.after}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Checks */}
            {proposal.checks.length > 0 && (
              <section className="overflow-hidden rounded-xl border border-border">
                <div
                  className={cn(
                    "flex items-center gap-2 border-b px-4 py-2.5",
                    checksAll
                      ? "border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/30"
                      : checksFailing
                        ? "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30"
                        : "border-border bg-card",
                  )}
                >
                  <div
                    className={cn(
                      "h-1 w-1 rounded-full",
                      checksAll ? "bg-green-500" : checksFailing ? "bg-amber-500" : "bg-muted-foreground",
                    )}
                  />
                  <p className="text-sm font-semibold text-foreground">
                    {checksAll
                      ? "All checks passed"
                      : checksFailing
                        ? `${proposal.checks.filter((c) => c.status === "fail").length} check${proposal.checks.filter((c) => c.status === "fail").length === 1 ? "" : "s"} need attention`
                        : "Checks"}
                  </p>
                </div>
                <ul className="divide-y divide-border bg-card">
                  {proposal.checks.map((c, i) => (
                    <li key={i} className="flex items-center justify-between px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        {c.status === "pass" ? (
                          <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400" />
                        ) : c.status === "fail" ? (
                          <XCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <div className="h-4 w-4 rounded-full border-2 border-muted-foreground" />
                        )}
                        <span className="text-sm text-foreground">{c.name}</span>
                      </div>
                      {c.detail && (
                        <span className="text-xs text-muted-foreground">{c.detail}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Review section */}
            <section className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="border-b border-border px-4 py-2.5">
                <p className="text-sm font-semibold text-foreground">Your review</p>
              </div>
              <div className="p-4">
                {isOpen ? (
                  <>
                    <textarea
                      value={reviewNote}
                      onChange={(e) => setReviewNote(e.target.value)}
                      placeholder="Say what Buddy should change, for example a later date"
                      rows={4}
                      className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                    {staleReason && (
                      <div className="mt-2 rounded-lg border border-yellow-600/30 bg-yellow-900/20 px-3 py-2 text-sm text-yellow-200">
                        <strong>Stale:</strong> {staleReason} Review before approving.
                      </div>
                    )}
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={resolve.isPending}
                        onClick={() => resolve.mutate({ status: "applied" })}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-green-800 px-3.5 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve and apply
                      </button>
                      {reviewNote.trim() && (
                        <button
                          type="button"
                          disabled={resolve.isPending}
                          onClick={async () => {
                            await supabase
                              .from("buddy_proposals" as any)
                              .update({
                                status: "changes_requested",
                                execution_result: { review_note: reviewNote },
                              } as any)
                              .eq("id", proposalId);
                            queryClient.invalidateQueries({ queryKey: ["proposal-detail", proposalId] });
                            queryClient.invalidateQueries({ queryKey: ["buddy-proposals"] });
                            const prompt = `About proposal "${proposal?.title}": ${reviewNote}`;
                            try { sessionStorage.setItem("buddy:prefill", prompt); } catch {}
                            navigate({ to: "/" });
                            setTimeout(() => {
                              try { localStorage.setItem("buddy:drawer-open", "1"); } catch {}
                              window.dispatchEvent(new KeyboardEvent("keydown", { key: "j", metaKey: true }));
                            }, 300);
                          }}
                          className="rounded-lg border border-border px-3.5 py-2 text-sm font-medium text-foreground hover:bg-muted"
                        >
                          Ask for changes
                        </button>
                      )}
                      <div className="flex-1" />
                      <button
                        type="button"
                        disabled={resolve.isPending}
                        onClick={() => setShowDismissForm(!showDismissForm)}
                        className="text-sm font-medium text-destructive hover:underline"
                      >
                        {showDismissForm ? "Cancel" : "Dismiss"}
                      </button>
                    </div>
                    {showDismissForm && (
                      <div className="mt-3 flex items-center gap-2">
                        <input
                          type="text"
                          value={dismissReason}
                          onChange={(e) => setDismissReason(e.target.value)}
                          placeholder="Why dismiss? (helps agents learn)"
                          className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                        <button
                          type="button"
                          disabled={resolve.isPending}
                          onClick={() => resolve.mutate({ status: "dismissed" })}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-destructive px-3.5 py-2 text-sm font-medium text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" />
                          Dismiss
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex items-center gap-2 text-sm">
                    {isApplied ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-green-600" />
                        <span className="text-foreground">
                          Approved{" "}
                          {proposal.resolved_at && relativeTime(proposal.resolved_at)}
                        </span>
                      </>
                    ) : (
                      <>
                        <XCircle className="h-4 w-4 text-muted-foreground" />
                        <span className="text-muted-foreground">
                          Closed{" "}
                          {proposal.resolved_at && relativeTime(proposal.resolved_at)}
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Sidebar */}
          <aside className="space-y-5">
            {project && (
              <section className="rounded-xl border border-border bg-card">
                <div className="border-b border-border px-4 py-2.5">
                  <p className="text-sm font-semibold text-foreground">Project</p>
                </div>
                <dl className="divide-y divide-border text-sm">
                  {project.assignedOwnerName && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <dt className="text-muted-foreground">Owner</dt>
                      <dd className="flex items-center gap-2 font-medium text-foreground">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-2xs font-semibold text-primary-foreground">
                          {project.assignedOwnerName
                            .split(" ")
                            .map((w) => w[0])
                            .join("")
                            .slice(0, 2)
                            .toUpperCase()}
                        </span>
                        {project.assignedOwnerName}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <dt className="text-muted-foreground">Stage</dt>
                    <dd className="font-medium text-foreground">
                      {teamLabels[project.currentOwnerTeam] || project.currentOwnerTeam}
                    </dd>
                  </div>
                  {goLiveDate && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <dt className="text-muted-foreground">Go-live</dt>
                      <dd className="text-right font-medium text-foreground">
                        {new Date(goLiveDate).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                        })}
                        {goLiveDays !== null && (
                          <span className="ml-1 text-xs text-muted-foreground">
                            {goLiveDays > 0
                              ? `, in ${goLiveDays} day${goLiveDays === 1 ? "" : "s"}`
                              : goLiveDays === 0
                                ? ", today"
                                : `, ${Math.abs(goLiveDays)} day${Math.abs(goLiveDays) === 1 ? "" : "s"} ago`}
                          </span>
                        )}
                      </dd>
                    </div>
                  )}
                  {project.arr != null && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <dt className="text-muted-foreground">MRR</dt>
                      <dd className="font-medium text-foreground">
                        {new Intl.NumberFormat("en-IN", {
                          style: "currency",
                          currency: "INR",
                          notation: "compact",
                          maximumFractionDigits: 0,
                        }).format(project.arr / 12)}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>
            )}

            <section className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground space-y-2">
              <p>
                <strong className="text-foreground">Action:</strong>{" "}
                {proposal.action_name.replace(/_/g, " ")}
              </p>
              <p>
                <strong className="text-foreground">Agent:</strong> {agentName}
              </p>
              <p>
                <strong className="text-foreground">Created:</strong>{" "}
                {new Date(proposal.created_at).toLocaleString("en-IN", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </p>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
};
