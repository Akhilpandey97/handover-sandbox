import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  Loader2,
  RotateCcw,
  Undo2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { actionTitle } from "./actionLabels";
import type { BuddyAction } from "./types";

const useNow = (active: boolean) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [active]);
  return now;
};

const countdown = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

interface Props {
  action: BuddyAction;
  onApprove: (overrides?: Record<string, any>) => void;
  onCancel: () => void;
  onUndo: () => void;
  inline?: boolean;
}

export const ActionCard = ({ action, onApprove, onCancel, onUndo, inline }: Props) => {
  const navigate = useNavigate();
  const p = action.preview;
  const [typed, setTyped] = useState("");
  const [subject, setSubject] = useState(p?.email?.subject || "");
  const [body, setBody] = useState(p?.email?.body || "");
  useEffect(() => {
    if (p?.email) {
      setSubject(p.email.subject);
      setBody(p.email.body);
    }
  }, [p?.email]);

  const undoUntil = action.result?.undoUntil ? new Date(action.result.undoUntil).getTime() : 0;
  const now = useNow(
    action.status === "done" && !!action.result?.undoable && undoUntil > Date.now(),
  );
  const canUndo = action.status === "done" && !!action.result?.undoable && undoUntil > now;
  const goTo = (href: string) =>
    /^https?:\/\//.test(href)
      ? window.open(href, "_blank", "noopener,noreferrer")
      : navigate({ to: href } as never);

  if (action.status === "previewing") {
    return (
      <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground font-mono">
        <Loader2 className="h-3 w-3 animate-spin" /> Preparing {actionTitle(action).toLowerCase()}…
      </div>
    );
  }

  const confirmNeeded = !!p?.requiresTypedConfirm && action.status === "pending";
  const confirmOk = !confirmNeeded || Number(typed) === p?.count;

  /* ── Preview details (shared between inline and standalone) ──── */
  const previewContent = p &&
    (action.status === "pending" || action.status === "executing" || action.status === "failed") && (
      <>
        {p.rows.length > 0 && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm font-mono">
            {p.rows.map((r, i) => (
              <div key={i} className="contents">
                <dt className="text-muted-foreground text-xs">{r.label}</dt>
                <dd className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                  {r.before !== undefined && r.before !== null && (
                    <>
                      <span className="rounded-sm bg-red-500/10 px-1 text-red-600 line-through decoration-red-400/50 dark:text-red-400">
                        {r.before}
                      </span>
                      <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                    </>
                  )}
                  <span className="break-words rounded-sm bg-emerald-500/10 px-1 font-medium text-emerald-700 dark:text-emerald-400">{r.after}</span>
                </dd>
              </div>
            ))}
          </dl>
        )}

        {p.items && p.items.length > 0 && (
          <ul className="divide-y divide-border/50 overflow-hidden rounded-md border border-border/50">
            {p.items.map((it, i) => (
              <li
                key={i}
                className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs"
              >
                <span className="min-w-0 truncate text-foreground">{it.label}</span>
                {it.detail && (
                  <span className="shrink-0 text-muted-foreground">{it.detail}</span>
                )}
              </li>
            ))}
            {p.count !== undefined && p.count > p.items.length && (
              <li className="px-3 py-1.5 text-center text-xs text-muted-foreground">
                + {p.count - p.items.length} more
              </li>
            )}
          </ul>
        )}

        {p.email && (
          <div className="space-y-2 rounded-md border border-border/50 bg-muted/30 p-3">
            <p className="text-xs text-muted-foreground">
              To <span className="font-medium text-foreground">{p.email.to.join(", ")}</span>
              {p.email.cc?.length ? <> · cc {p.email.cc.join(", ")}</> : null}
            </p>
            <Input
              id={`buddy-email-subject-${action.callId}`}
              aria-label="Email subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              disabled={action.status !== "pending"}
              className="h-8 rounded-md bg-card text-sm"
            />
            <Textarea
              id={`buddy-email-body-${action.callId}`}
              aria-label="Email body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={action.status !== "pending"}
              rows={Math.min(12, Math.max(5, body.split("\n").length + 1))}
              className="rounded-md bg-card text-sm"
            />
            <p className="text-2xs text-muted-foreground">
              Edit before sending. Nothing is sent until you allow it.
            </p>
          </div>
        )}

        {p.notes?.map((n, i) => (
          <p key={i} className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            {n}
          </p>
        ))}
        {p.warnings?.map((w, i) => (
          <p
            key={i}
            className="flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-xs text-warning-strong"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {w}
          </p>
        ))}

        {confirmNeeded && (
          <label
            className="block text-xs text-muted-foreground"
            htmlFor={`buddy-confirm-${action.callId}`}
          >
            Type <span className="font-semibold text-foreground">{p.count}</span> to confirm
            <Input
              id={`buddy-confirm-${action.callId}`}
              inputMode="numeric"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="mt-1 h-8 w-28 rounded-md"
            />
          </label>
        )}
      </>
    );

  /* ── Action buttons ──────────────────────────────────────────── */
  const actionButtons = (
    <>
      {action.status === "pending" && (
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={!confirmOk}
            onClick={() =>
              onApprove({
                ...(p?.email ? { subject, body } : {}),
                ...(confirmNeeded ? { confirm_count: Number(typed) } : {}),
              })
            }
            className="rounded-md bg-foreground px-3 py-1 text-xs font-medium text-background hover:bg-foreground/90 disabled:opacity-40 transition-colors"
          >
            {p?.email
              ? "Send"
              : p?.count && p.count > 1
                ? `Allow ${p.count} changes`
                : "Allow"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md px-3 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            Deny
          </button>
        </div>
      )}

      {action.status === "executing" && (
        <p className="flex items-center gap-2 py-1 font-mono text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" /> Working…
        </p>
      )}

      {action.status === "failed" && p && (
        <button
          type="button"
          onClick={() => onApprove()}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          <RotateCcw className="h-3 w-3" /> Try again
        </button>
      )}

      {action.status === "done" && (action.result?.link || canUndo) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {action.result?.link && (
            <button
              type="button"
              onClick={() => goTo(action.result!.link!.href)}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              {action.result.link.label}
            </button>
          )}
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <Undo2 className="h-3 w-3" /> Undo · {countdown(undoUntil - now)}
            </button>
          )}
        </div>
      )}
    </>
  );

  /* ── Inline mode (used inside PermissionPrompt) ──────────────── */
  if (inline) {
    return (
      <div className="space-y-2.5 pt-2 text-sm">
        {action.status === "done" && action.result && (
          <p className="font-mono text-xs text-foreground">{action.result.message}</p>
        )}
        {action.status === "failed" && action.error && (
          <p className="font-mono text-xs text-destructive-strong">{action.error}</p>
        )}
        {previewContent}
        {actionButtons}
      </div>
    );
  }

  /* ── Standalone card (rarely used now — kept for backwards compat) ── */
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border/50 px-3 py-2">
        <span className="truncate text-sm font-medium text-foreground">
          {actionTitle(action)}
        </span>
        {p?.target && (
          <button
            type="button"
            onClick={() => goTo(`/projects/${p.target!.id}`)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border/50 px-2 py-0.5 text-2xs font-medium text-muted-foreground hover:text-foreground"
          >
            {p.target.label}
          </button>
        )}
      </div>
      <div className="space-y-2.5 px-3 py-2.5 text-sm">
        {action.status === "done" && action.result && (
          <p className="text-foreground">{action.result.message}</p>
        )}
        {action.status === "failed" && action.error && (
          <p className="text-destructive-strong">{action.error}</p>
        )}
        {previewContent}
        {actionButtons}
      </div>
    </div>
  );
};
