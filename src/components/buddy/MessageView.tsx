import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ActionCard } from "./ActionCard";
import { BuddyAvatar } from "./BuddyAvatar";
import { Markdown } from "./Markdown";
import { ReportCard } from "./ReportCard";
import { actionTitle } from "./actionLabels";
import type { BuddyAction, BuddyMessage } from "./types";

interface Props {
  message: BuddyMessage;
  isLast: boolean;
  compact?: boolean;
  onRetry: () => void;
  onFeedback: (value: "up" | "down") => void;
  onApprove: (callId: string, overrides?: Record<string, any>) => void;
  onCancel: (callId: string) => void;
  onUndo: (callId: string) => void;
}

const statusIcon = (action: BuddyAction) => {
  if (action.status === "done") return <Check className="h-3 w-3 text-success-strong" />;
  if (action.status === "failed") return <span className="h-1.5 w-1.5 rounded-full bg-destructive" />;
  if (action.status === "cancelled" || action.status === "undone")
    return <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />;
  if (action.status === "executing") return <Loader2 className="h-3 w-3 animate-spin text-primary" />;
  return <span className="h-1.5 w-1.5 rounded-full bg-primary" />;
};

const statusLabel = (action: BuddyAction) => {
  if (action.status === "done") return "Done";
  if (action.status === "failed") return "Failed";
  if (action.status === "cancelled") return "Cancelled";
  if (action.status === "undone") return "Undone";
  if (action.status === "executing") return "Working…";
  return null;
};

const InlineAction = ({
  action,
  onApprove,
  onCancel,
  onUndo,
}: {
  action: BuddyAction;
  onApprove: (overrides?: Record<string, any>) => void;
  onCancel: () => void;
  onUndo: () => void;
}) => {
  const [expanded, setExpanded] = useState(false);
  const needsAttention = action.status === "pending";
  const isDone = action.status === "done" || action.status === "cancelled" || action.status === "undone";
  const hasDetail = action.preview && (
    action.preview.rows.length > 0 ||
    (action.preview.items && action.preview.items.length > 0) ||
    action.preview.email ||
    action.preview.warnings?.length
  );

  return (
    <div className={cn(
      "rounded-lg border transition-colors",
      needsAttention ? "border-primary/30 bg-primary/[0.03]" : "border-border/60 bg-card/50",
    )}>
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
      >
        {statusIcon(action)}
        <span className={cn(
          "min-w-0 flex-1 truncate",
          needsAttention ? "font-medium text-foreground" : "text-foreground/80",
        )}>
          {actionTitle(action)}
        </span>
        {action.preview?.target && (
          <span className="shrink-0 text-2xs text-muted-foreground">
            {action.preview.target.label}
          </span>
        )}
        {statusLabel(action) && (
          <span className={cn(
            "shrink-0 text-2xs font-medium",
            action.status === "done" && "text-success-strong",
            action.status === "failed" && "text-destructive",
            (action.status === "cancelled" || action.status === "undone") && "text-muted-foreground",
            action.status === "executing" && "text-primary",
          )}>
            {statusLabel(action)}
          </span>
        )}
        {hasDetail && (
          expanded
            ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
        {!hasDetail && needsAttention && (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onApprove(); }}
              className="rounded-md bg-primary px-2 py-0.5 text-2xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Approve
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onCancel(); }}
              className="rounded-md px-2 py-0.5 text-2xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Skip
            </button>
          </div>
        )}
      </button>

      {expanded && (
        <div className="border-t border-border/40 px-3 pb-2.5">
          <ActionCard
            action={action}
            onApprove={onApprove}
            onCancel={onCancel}
            onUndo={onUndo}
            inline
          />
        </div>
      )}
    </div>
  );
};

export const MessageView = ({
  message,
  isLast,
  compact,
  onRetry,
  onFeedback,
  onApprove,
  onCancel,
  onUndo,
}: Props) => {
  const navigate = useNavigate();

  if (message.role === "user") {
    return (
      <div className="flex flex-col items-end gap-1.5">
        {message.attachments?.map((a) => (
          <span
            key={`${a.name}-${a.sheet}`}
            className="inline-flex max-w-[85%] items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">
              {message.attachments!.length > 1 ? `${a.name} · ${a.sheet}` : a.name}
            </span>
            <span className="shrink-0 text-muted-foreground">
              {a.rows} row{a.rows === 1 ? "" : "s"}
            </span>
          </span>
        ))}
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm leading-relaxed text-primary-foreground">
          {message.content}
        </div>
      </div>
    );
  }

  const steps = message.steps || [];
  const projectSources = (message.sources || []).filter((s) => s.kind === "project" && s.id);
  const dataSources = (message.sources || []).filter((s) => s.kind === "data");
  const done = !message.streaming;
  const empty = !message.content && !message.actions?.length && !message.error;
  const actions = message.actions || [];
  const pending = actions.filter((a) => a.status === "pending");

  return (
    <div className="flex gap-3">
      {!compact && <BuddyAvatar size={24} className="mt-0.5 text-primary" />}
      <div className="min-w-0 flex-1 space-y-2.5">
        {(steps.length > 0 || (message.streaming && empty)) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-2xs text-muted-foreground">
            {steps.map((s, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                <Check className="h-3 w-3 text-success-strong" />
                {s}
              </span>
            ))}
            {message.streaming && (
              <span className="inline-flex items-center gap-1">
                <Loader2 className="h-3 w-3 animate-spin" />
                {steps.length ? "Writing" : "Thinking"}
              </span>
            )}
          </div>
        )}

        {message.content && <Markdown content={message.content} />}

        {message.reports?.map((r, i) => (
          <ReportCard key={i} report={r} />
        ))}

        {actions.length > 0 && (
          <div className="space-y-1.5">
            {actions.map((a) => (
              <InlineAction
                key={a.callId}
                action={a}
                onApprove={(o) => onApprove(a.callId, o)}
                onCancel={() => onCancel(a.callId)}
                onUndo={() => onUndo(a.callId)}
              />
            ))}
          </div>
        )}

        {pending.length >= 2 && (
          <div className="flex items-center gap-2 pl-0.5">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
              onClick={() => pending.forEach((a) => onApprove(a.callId))}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Approve all {pending.length}
            </button>
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              onClick={() => pending.forEach((a) => onCancel(a.callId))}
            >
              Skip all
            </button>
          </div>
        )}

        {message.error && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive-strong">
            <span className="min-w-0 flex-1">{message.error}</span>
            {isLast && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 text-xs font-semibold underline-offset-2 hover:underline"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Try again
              </button>
            )}
          </div>
        )}
        {message.stopped && <p className="text-xs text-muted-foreground">Stopped.</p>}

        {done && (!!message.content || !!message.sources?.length) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-border pt-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
              {(projectSources.length > 0 || dataSources.length > 0) && <span>Based on</span>}
              {dataSources.slice(0, 2).map((s, i) => (
                <span key={`d${i}`}>{s.label}</span>
              ))}
              {projectSources.slice(0, 6).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    navigate({ to: "/projects/$projectId", params: { projectId: s.id! } })
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-1.5 py-0.5 font-medium text-foreground hover:bg-muted"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                  {s.label}
                </button>
              ))}
            </div>
            {message.content && (
              <div className="flex items-center gap-0.5 text-muted-foreground">
                <IconButton
                  label="Copy answer"
                  onClick={() => {
                    void navigator.clipboard?.writeText(message.content);
                    toast.success("Copied");
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                </IconButton>
                {isLast && (
                  <IconButton label="Ask again" onClick={onRetry}>
                    <RotateCcw className="h-3.5 w-3.5" />
                  </IconButton>
                )}
                <IconButton
                  label="Helpful"
                  active={message.feedback === "up"}
                  onClick={() => onFeedback("up")}
                >
                  <ThumbsUp className="h-3.5 w-3.5" />
                </IconButton>
                <IconButton
                  label="Not helpful"
                  active={message.feedback === "down"}
                  onClick={() => onFeedback("down")}
                >
                  <ThumbsDown className="h-3.5 w-3.5" />
                </IconButton>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const IconButton = ({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    aria-label={label}
    aria-pressed={active}
    className={cn(
      "rounded-md p-1.5 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      active && "bg-primary-soft text-primary",
    )}
  >
    {children}
  </button>
);
