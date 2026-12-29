import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  MessageSquare,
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
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
};

export const ProposalDetail = ({ proposalId }: { proposalId: string }) => {
  const { currentUser } = useAuth();
  const { projects } = useProjects();
  const { teamLabels } = useLabels();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [dismissReason, setDismissReason] = useState("");
  const [showDismissForm, setShowDismissForm] = useState(false);

  const { data: proposal, isLoading } = useQuery({
    queryKey: ["proposal-detail", proposalId],
    enabled: !!currentUser,
    queryFn: async () => {
      const { data } = await supabase
        .from("proposals_v" as any)
        .select("*")
        .eq("id", proposalId)
        .maybeSingle();
      return data as unknown as Proposal | null;
    },
  });

  const resolve = useMutation({
    mutationFn: async ({ status }: { status: "applied" | "dismissed" }) => {
      let executionResult: Record<string, unknown> | null = null;

      if (status === "dismissed" && dismissReason) {
        executionResult = { dismiss_reason: dismissReason };
      }

      if (status === "applied" && proposal) {
        try {
          const params = { ...(proposal.action_params || {}) };
          delete params.changes;
          delete params.missing;
          const res = await fetch("/api/public/ai-actions", {
            method: "POST",
            headers: await apiAuthHeaders(),
            body: JSON.stringify({ mode: "execute", action: proposal.action_name, params }),
          });
          const result = await res.json();
          executionResult = { ...executionResult, ...result };
        } catch (err) {
          executionResult = { ...executionResult, error: String(err) };
        }
      }

      await supabase.rpc("resolve_proposal" as any, {
        p_id: proposalId,
        p_status: status,
        p_resolved_by: currentUser!.id,
        p_execution_result: executionResult,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["proposal-detail", proposalId] });
      queryClient.invalidateQueries({ queryKey: ["buddy-proposals"] });
    },
  });

  const project = proposal?.project_id
    ? projects.find((p) => p.id === proposal.project_id)
    : undefined;

  // Staleness check
  const staleReason = (() => {
    if (!proposal || proposal.status !== "open" || !proposal.project_id) return null;
    if (!project) return "Project no longer exists or is not in your scope.";
    if (proposal.action_name === "transfer_project" && proposal.before_label) {
      const currentStage = teamLabels[project.currentStage] || project.currentStage;
      if (currentStage !== proposal.before_label)
        return `Project stage changed from "${proposal.before_label}" to "${currentStage}" since this was created.`;
    }
    if (proposal.action_name === "assign_owner" && proposal.before_label) {
      const currentOwner = project.assignedOwnerName || "Unassigned";
      if (currentOwner !== proposal.before_label)
        return `Owner changed from "${proposal.before_label}" to "${currentOwner}" since this was created.`;
    }
    return null;
  })();

  const openInChat = () => {
    const prompt = `About proposal "${proposal?.title}" (id: ${proposalId}): tell me more and let me act on it`;
    try { sessionStorage.setItem("buddy:prefill", prompt); } catch {}
    navigate({ to: "/" });
    setTimeout(() => {
      try { localStorage.setItem("buddy:drawer-open", "1"); } catch {}
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "j", metaKey: true }));
    }, 300);
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!proposal) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <p className="text-muted-foreground">Proposal not found.</p>
      </div>
    );
  }

  const isOpen = proposal.status === "open";
  const isApplied = proposal.status === "applied";
  const agentColor = AGENT_COLORS[proposal.agent_name] || "bg-muted";
  const agentLabel = AGENT_LABELS[proposal.agent_name] || proposal.agent_name;

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl px-4 py-8">
        {/* Header */}
        <div className="mb-6 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate({ to: "/" })}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium text-white", agentColor)}>
            {agentLabel}
          </span>
          <span className="text-xs text-muted-foreground">{relativeTime(proposal.created_at)}</span>
        </div>

        {/* Title & detail */}
        <h1 className="text-xl font-semibold text-foreground">{proposal.title}</h1>
        {proposal.detail && (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{proposal.detail}</p>
        )}

        {/* Change preview */}
        {(proposal.before_label || proposal.after_label) && (
          <div className="mt-4 flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm">
            <span className="text-muted-foreground">{proposal.before_label || "—"}</span>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium text-foreground">{proposal.after_label || "—"}</span>
          </div>
        )}

        {/* Project link */}
        {project && (
          <button
            type="button"
            onClick={() => navigate({ to: "/projects/$projectId", params: { projectId: project.id } })}
            className="mt-3 text-sm text-primary hover:underline"
          >
            {project.merchantName} &rarr;
          </button>
        )}

        {/* Stale warning */}
        {staleReason && (
          <div className="mt-4 rounded-lg border border-yellow-600/30 bg-yellow-900/20 px-3 py-2 text-sm text-yellow-200">
            <strong>Stale:</strong> {staleReason}
          </div>
        )}

        {/* Actions */}
        <div className="mt-6 space-y-3">
          {isOpen ? (
            <>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ status: "applied" })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-green-800 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  Approve
                </button>
                <button
                  type="button"
                  onClick={openInChat}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Open in Chat
                </button>
                <div className="flex-1" />
                <button
                  type="button"
                  onClick={() => setShowDismissForm(!showDismissForm)}
                  className="text-sm font-medium text-destructive hover:underline"
                >
                  {showDismissForm ? "Cancel" : "Dismiss"}
                </button>
              </div>
              {showDismissForm && (
                <div className="flex items-center gap-2">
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
                    Approved {proposal.resolved_at && relativeTime(proposal.resolved_at)}
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 text-muted-foreground" />
                  <span className="text-muted-foreground">
                    Dismissed {proposal.resolved_at && relativeTime(proposal.resolved_at)}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Checks */}
        {proposal.checks?.length > 0 && (
          <div className="mt-6 rounded-lg border border-border bg-card p-4">
            <p className="mb-2 text-sm font-medium text-foreground">Checks</p>
            <div className="space-y-1">
              {proposal.checks.map((check, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  {check.status === "pass" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
                  ) : check.status === "fail" ? (
                    <XCircle className="h-3.5 w-3.5 text-destructive" />
                  ) : (
                    <div className="h-3.5 w-3.5 rounded-full border border-muted-foreground" />
                  )}
                  <span className="text-muted-foreground">{check.name}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
