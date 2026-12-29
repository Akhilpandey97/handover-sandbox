import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Copy,
  FileSpreadsheet,
  Loader2,
  Pencil,
  RotateCcw,
  SendHorizontal,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { ActionCard } from "./ActionCard";
import { Markdown } from "./Markdown";
import { ReportCard } from "./ReportCard";
import { actionTitle } from "./actionLabels";
import type { BuddyAction, BuddyMessage } from "./types";

interface Props {
  message: BuddyMessage;
  isLast: boolean;
  compact?: boolean;
  sessionAutoAllow?: Set<string>;
  onRetry: () => void;
  onFeedback: (value: "up" | "down") => void;
  onApprove: (callId: string, overrides?: Record<string, any>) => void;
  onCancel: (callId: string) => void;
  onUndo: (callId: string) => void;
  onEdit?: (text: string) => void;
  onAlwaysAllow?: (actionName: string) => void;
}

/* ── Thinking block ─────────────────────────────────────────────────── */

const ThinkingBlock = ({
  text,
  streaming,
}: {
  text: string;
  streaming?: boolean;
}) => {
  const [expanded, setExpanded] = useState(false);
  const lines = text.trim().split("\n").filter(Boolean);
  const preview = lines[0]?.slice(0, 80) || "Reasoning…";

  return (
    <button
      type="button"
      onClick={() => setExpanded(!expanded)}
      className="group flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left font-mono text-xs text-muted-foreground hover:bg-muted/50 transition-colors"
    >
      {streaming ? (
        <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin" />
      ) : (
        expanded ? (
          <ChevronDown className="mt-0.5 h-3 w-3 shrink-0" />
        ) : (
          <ChevronRight className="mt-0.5 h-3 w-3 shrink-0" />
        )
      )}
      <div className="min-w-0 flex-1">
        {expanded ? (
          <pre className="whitespace-pre-wrap break-words text-muted-foreground/80">
            {text.trim()}
          </pre>
        ) : (
          <span className="truncate">
            {streaming ? "Thinking…" : preview}
          </span>
        )}
      </div>
    </button>
  );
};

/* ── Tool-call row (read steps shown as compact log lines) ──────────── */

const ToolRow = ({
  label,
  done,
}: {
  label: string;
  done: boolean;
}) => (
  <div className="flex items-center gap-2 px-2 py-0.5 font-mono text-xs text-muted-foreground">
    {done ? (
      <Check className="h-3 w-3 shrink-0 text-success-strong" />
    ) : (
      <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
    )}
    <span className="min-w-0 truncate">{label}</span>
  </div>
);

/* ── Action row (completed auto-executed actions) ───────────────────── */

const CompletedAction = ({ action }: { action: BuddyAction }) => {
  const [showDiff, setShowDiff] = useState(false);
  const icon =
    action.status === "done" ? (
      <Check className="h-3 w-3 shrink-0 text-success-strong" />
    ) : action.status === "failed" ? (
      <span className="h-2 w-2 shrink-0 rounded-full bg-destructive" />
    ) : action.status === "executing" ? (
      <Loader2 className="h-3 w-3 shrink-0 animate-spin text-primary" />
    ) : (
      <span className="h-2 w-2 shrink-0 rounded-full bg-muted-foreground" />
    );

  const diffRows = action.preview?.rows.filter((r) => r.before !== undefined && r.before !== null) || [];

  return (
    <div className="px-2 py-0.5">
      <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
        {icon}
        <button
          type="button"
          onClick={diffRows.length ? () => setShowDiff(!showDiff) : undefined}
          className={cn("min-w-0 truncate text-left", diffRows.length && "hover:text-foreground cursor-pointer")}
        >
          {actionTitle(action)}
          {action.status === "done" && action.result?.message && (
            <span className="text-muted-foreground/60"> — {action.result.message}</span>
          )}
          {action.status === "failed" && action.error && (
            <span className="text-destructive/80"> — {action.error}</span>
          )}
        </button>
      </div>
      {showDiff && diffRows.length > 0 && (
        <div className="ml-5 mt-1 space-y-0.5 font-mono text-xs">
          {diffRows.map((r, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <span className="text-muted-foreground/60">{r.label}:</span>
              <span className="rounded-sm bg-red-500/10 px-1 text-red-600 line-through decoration-red-400/50 dark:text-red-400">{r.before}</span>
              <ArrowRight className="h-2.5 w-2.5 shrink-0 text-muted-foreground/40" />
              <span className="rounded-sm bg-emerald-500/10 px-1 text-emerald-700 dark:text-emerald-400">{r.after}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ── Permission prompt (Claude-style allow/deny for pending actions) ── */

const PermissionPrompt = ({
  action,
  onApprove,
  onCancel,
  onUndo,
  onEdit,
  onAlwaysAllow,
}: {
  action: BuddyAction;
  onApprove: (overrides?: Record<string, any>) => void;
  onCancel: () => void;
  onUndo: () => void;
  onEdit?: (text: string) => void;
  onAlwaysAllow?: () => void;
}) => {
  const [expanded, setExpanded] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const editRef = useRef<HTMLInputElement>(null);
  const p = action.preview;
  const hasDetail = p && (
    p.rows.length > 0 ||
    (p.items && p.items.length > 0) ||
    p.email ||
    p.warnings?.length
  );

  useEffect(() => {
    if (editing) editRef.current?.focus();
  }, [editing]);

  const submitEdit = () => {
    const text = editText.trim();
    if (!text || !onEdit) return;
    setEditing(false);
    setEditText("");
    onEdit(text);
  };

  if (action.status === "previewing") {
    return (
      <div className="flex items-center gap-2 px-2 py-1.5 font-mono text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" />
        <span>Preparing {actionTitle(action).toLowerCase()}…</span>
      </div>
    );
  }

  if (action.status === "done" || action.status === "cancelled" || action.status === "undone" || action.status === "failed") {
    return <CompletedAction action={action} />;
  }

  if (action.status === "executing") {
    return (
      <div className="flex items-center gap-2 px-2 py-1.5 font-mono text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin text-primary" />
        <span>{actionTitle(action)}…</span>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-card/80">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-primary/10 text-primary text-xs font-bold">
          ?
        </span>
        <span className="min-w-0 flex-1 font-medium text-foreground truncate">
          {actionTitle(action)}
        </span>
        {p?.target && (
          <span className="shrink-0 text-xs text-muted-foreground">
            {p.target.label}
          </span>
        )}
        {hasDetail && (
          expanded
            ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-border/50 px-3 pb-3">
          <ActionCard
            action={action}
            onApprove={onApprove}
            onCancel={onCancel}
            onUndo={onUndo}
            inline
          />
          <div className="flex items-center gap-2 mt-1">
            {onEdit && action.status === "pending" && !editing && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                <Pencil className="h-3 w-3" />
                Edit instructions
              </button>
            )}
            {onAlwaysAllow && action.status === "pending" && (
              <button
                type="button"
                onClick={() => { onAlwaysAllow(); onApprove(); }}
                className="text-xs text-muted-foreground/60 hover:text-muted-foreground transition-colors"
              >
                Always allow {action.name.replace(/_/g, " ")}
              </button>
            )}
          </div>
        </div>
      )}

      {!expanded && action.status === "pending" && (
        <div className="border-t border-border/50 px-3 py-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onApprove(); }}
              className="rounded-md bg-foreground px-3 py-1 text-xs font-medium text-background hover:bg-foreground/90 transition-colors"
            >
              Allow
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onCancel(); }}
              className="rounded-md px-3 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Deny
            </button>
            {onEdit && !editing && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setEditing(true); }}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                <Pencil className="h-3 w-3" />
                Edit
              </button>
            )}
          </div>
        </div>
      )}

      {/* Inline edit input */}
      {editing && action.status === "pending" && (
        <div className="border-t border-border/50 px-3 py-2">
          <div className="flex items-center gap-2">
            <input
              ref={editRef}
              type="text"
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitEdit();
                if (e.key === "Escape") { setEditing(false); setEditText(""); }
              }}
              placeholder="Tell Buddy what to change instead…"
              className="min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <button
              type="button"
              onClick={submitEdit}
              disabled={!editText.trim()}
              className="rounded-md bg-foreground p-1.5 text-background hover:bg-foreground/90 disabled:opacity-30 transition-colors"
            >
              <SendHorizontal className="h-3 w-3" />
            </button>
          </div>
          <p className="mt-1 text-2xs text-muted-foreground/60">
            Cancels this action and sends your instruction to Buddy
          </p>
        </div>
      )}
    </div>
  );
};

/* ── Main MessageView ───────────────────────────────────────────────── */

export const MessageView = ({
  message,
  isLast,
  compact,
  sessionAutoAllow,
  onRetry,
  onFeedback,
  onApprove,
  onCancel,
  onUndo,
  onEdit,
  onAlwaysAllow,
}: Props) => {
  const navigate = useNavigate();
  const [hovered, setHovered] = useState(false);

  if (message.hidden) return null;

  if (message.role === "user") {
    return (
      <div className="space-y-1">
        {message.attachments?.map((a) => (
          <span
            key={`${a.name}-${a.sheet}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-border/50 bg-muted/40 px-2.5 py-1.5 text-xs text-foreground"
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
        <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground font-medium">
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
  const completedOrAuto = actions.filter(
    (a) => a.status === "done" || a.status === "failed" || a.status === "cancelled" || a.status === "undone" || a.status === "executing",
  );
  const needsPermission = actions.filter((a) => a.status === "pending" || a.status === "previewing");

  // Auto-approve actions the user opted to always allow this session
  const pendingIds = pending.map((a) => a.callId).join(",");
  useEffect(() => {
    if (!sessionAutoAllow?.size || pending.length === 0) return;
    for (const a of pending) {
      if (sessionAutoAllow.has(a.name)) {
        onApprove(a.callId);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingIds, sessionAutoAllow]);

  // Keyboard shortcuts: y = allow all, n = deny all (only for the last message)
  useEffect(() => {
    if (!isLast || pending.length === 0) return;
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "y" || e.key === "Y") {
        e.preventDefault();
        pending.forEach((a) => onApprove(a.callId));
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        pending.forEach((a) => onCancel(a.callId));
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isLast, pending, onApprove, onCancel]);

  return (
    <div
      className="group relative"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="min-w-0 space-y-1">
        {/* Thinking block */}
        {message.thinking && (
          <div className="animate-in fade-in duration-300">
            <ThinkingBlock
              text={message.thinking}
              streaming={message.streaming && !message.content && steps.length === 0}
            />
          </div>
        )}

        {/* Streaming with nothing yet — show thinking indicator */}
        {message.streaming && empty && !message.thinking && (
          <div className="flex items-center gap-2 px-2 py-1.5 font-mono text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>Thinking…</span>
          </div>
        )}

        {/* Tool-call rows (read steps) */}
        {steps.map((s, i) => (
          <ToolRow key={i} label={s} done />
        ))}

        {/* Active streaming step */}
        {message.streaming && steps.length > 0 && !message.content && (
          <ToolRow label="Writing…" done={false} />
        )}

        {/* Completed auto-executed action rows */}
        {completedOrAuto.map((a) => (
          <CompletedAction key={a.callId} action={a} />
        ))}

        {/* Answer content with streaming cursor */}
        {message.content && (
          <div className="pl-0.5">
            <Markdown content={message.content} />
            {message.streaming && (
              <span className="inline-block w-[2px] h-4 bg-foreground animate-pulse ml-0.5 align-text-bottom" />
            )}
          </div>
        )}

        {/* Reports */}
        {message.reports?.map((r, i) => (
          <ReportCard key={i} report={r} />
        ))}

        {/* Permission prompts for pending actions */}
        {needsPermission.length > 0 && (
          <div className="space-y-2 pt-1">
            {needsPermission.map((a) => (
              <PermissionPrompt
                key={a.callId}
                action={a}
                onApprove={(o) => onApprove(a.callId, o)}
                onCancel={() => onCancel(a.callId)}
                onUndo={() => onUndo(a.callId)}
                onEdit={onEdit}
                onAlwaysAllow={onAlwaysAllow ? () => onAlwaysAllow(a.name) : undefined}
              />
            ))}
          </div>
        )}

        {/* Bulk allow/deny for multiple pending */}
        {pending.length >= 2 && (
          <div className="flex items-center gap-2 px-2 pt-1">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1 text-xs font-medium text-background hover:bg-foreground/90 transition-colors"
              onClick={() => pending.forEach((a) => onApprove(a.callId))}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Allow all {pending.length}
            </button>
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              onClick={() => pending.forEach((a) => onCancel(a.callId))}
            >
              Deny all
            </button>
            {isLast && (
              <span className="text-2xs text-muted-foreground/50 font-mono ml-1">
                y / n
              </span>
            )}
          </div>
        )}

        {/* Error */}
        {message.error && (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive-strong">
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
        {message.stopped && <p className="px-2 text-xs text-muted-foreground">Stopped.</p>}

        {/* Sources — subtle inline */}
        {done && (projectSources.length > 0 || dataSources.length > 0) && (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 px-0.5 pt-1 text-2xs text-muted-foreground/70">
            <span>Based on</span>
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
                className="inline-flex items-center gap-1 rounded-md border border-border/50 bg-card/50 px-1.5 py-0.5 font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-primary/60" />
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Feedback — hover only */}
      {done && message.content && (
        <div
          className={cn(
            "absolute -top-1 right-0 flex items-center gap-0.5 rounded-md border border-border bg-card px-1 py-0.5 shadow-sm transition-opacity",
            hovered || message.feedback ? "opacity-100" : "opacity-0 pointer-events-none",
          )}
        >
          <MicroButton
            label="Copy answer"
            onClick={() => {
              void navigator.clipboard?.writeText(message.content);
              toast.success("Copied");
            }}
          >
            <Copy className="h-3 w-3" />
          </MicroButton>
          {isLast && (
            <MicroButton label="Ask again" onClick={onRetry}>
              <RotateCcw className="h-3 w-3" />
            </MicroButton>
          )}
          <MicroButton
            label="Helpful"
            active={message.feedback === "up"}
            onClick={() => onFeedback("up")}
          >
            <ThumbsUp className="h-3 w-3" />
          </MicroButton>
          <MicroButton
            label="Not helpful"
            active={message.feedback === "down"}
            onClick={() => onFeedback("down")}
          >
            <ThumbsDown className="h-3 w-3" />
          </MicroButton>
        </div>
      )}
    </div>
  );
};

const MicroButton = ({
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
      "rounded p-1 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none",
      active ? "text-primary" : "text-muted-foreground",
    )}
  >
    {children}
  </button>
);
