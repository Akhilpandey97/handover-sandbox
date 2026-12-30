import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FileText, History, MessageCircle, Plus, Volume2, VolumeX, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLabels } from "@/contexts/LabelsContext";
import { useProjects } from "@/contexts/ProjectContext";
import { tenantScope } from "@/lib/tenant-scope";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BuddyAvatar } from "./BuddyAvatar";
import { DailyBrief, ProjectSuggestions } from "./BuddyBrief";
import { BuddyBriefTab } from "./BuddyBriefTab";
import { Composer, type ComposerHandle } from "./Composer";
import { MessageView } from "./MessageView";
import { ThreadList } from "./ThreadList";
import { useBuddyChat } from "./useBuddyChat";
import { useVoice } from "./useVoice";
import { ACTION_ROLES, PORTFOLIO_ROLES, type BuddyPage, type Mention } from "./types";

interface Props {
  variant: "page" | "drawer";
  page: BuddyPage;
  onClose?: () => void;
}

interface Starter {
  label: string;
  prompt: string;
  acts?: boolean;
  /** Put in the composer to finish, rather than sending. */
  draft?: boolean;
}

export const BuddyChat = ({ variant, page, onClose }: Props) => {
  const { currentUser } = useAuth();
  const { projects } = useProjects();
  const { teamLabels } = useLabels();
  const navigate = useNavigate();
  const composerRef = useRef<ComposerHandle>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [people, setPeople] = useState<Mention[]>([]);
  const [buddyTab, setBuddyTab] = useState<"brief" | "chat">("brief");
  const drawer = variant === "drawer";

  const { data: briefTabEnabled = true } = useQuery({
    queryKey: ["buddy-brief-tab-enabled", currentUser?.tenantId],
    enabled: !!currentUser?.tenantId && !drawer,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data } = await supabase
        .from("app_settings")
        .select("value")
        .eq("tenant_id", tenantScope(currentUser?.tenantId))
        .eq("key", "buddy_settings")
        .maybeSingle();
      try {
        const v = data?.value ? JSON.parse((data as { value: string }).value) : {};
        return v.brief_tab_enabled !== false;
      } catch { return true; }
    },
  });

  const team = currentUser?.team || "";
  const canAct = ACTION_ROLES.has(team);
  const portfolio = PORTFOLIO_ROLES.has(team);

  const scoped = useMemo(
    () =>
      (portfolio ? projects : projects.filter((p) => p.assignedOwner === currentUser?.id)).filter(
        (p) => !p.archived,
      ),
    [projects, portfolio, currentUser?.id],
  );
  const pageProject = page.projectId ? projects.find((p) => p.id === page.projectId) : undefined;

  const voice = useVoice((text) => void chat.send(text));
  // The Buddy tab opens on a new chat; the drawer keeps the conversation you were having.
  const chat = useBuddyChat({
    page,
    onAnswer: (text) => voice.autoSpeak && voice.speak(text),
    startFresh: !drawer,
  });

  useEffect(() => {
    let cancelled = false;
    supabase
      .from("profiles")
      .select("id, name, team")
      .eq("tenant_id", tenantScope(currentUser?.tenantId))
      .order("name")
      .then(({ data }) => {
        if (cancelled) return;
        setPeople(
          ((data || []) as { id: string; name: string; team: string }[]).map((p) => ({
            kind: "person" as const,
            id: p.id,
            name: p.name,
            sub: teamLabels[p.team] || p.team,
          })),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.tenantId, teamLabels]);

  const mentionables = useMemo<Mention[]>(
    () => [
      ...scoped.map((p) => ({
        kind: "project" as const,
        id: p.id,
        name: p.merchantName,
        sub: p.mid,
      })),
      ...people,
    ],
    [scoped, people],
  );

  // Checklist items per project, for tagging with @ once a project is open or mentioned.
  const itemsByProject = useMemo(() => {
    const map = new Map<string, Mention[]>();
    for (const p of pageProject && !scoped.includes(pageProject)
      ? [...scoped, pageProject]
      : scoped) {
      map.set(
        p.id,
        (p.checklist || []).map((c) => ({
          kind: "item" as const,
          id: c.id,
          name: c.title,
          sub: p.merchantName,
        })),
      );
    }
    return map;
  }, [scoped, pageProject]);

  // Keep the newest message in view while an answer streams in.
  const last = chat.messages[chat.messages.length - 1];
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.messages.length, last?.content, last?.actions?.length, last?.steps?.length]);

  // Pick up prefilled prompt from "Ask for changes" on ProposalDetail
  useEffect(() => {
    try {
      const prefill = sessionStorage.getItem("buddy:prefill");
      if (prefill) {
        sessionStorage.removeItem("buddy:prefill");
        composerRef.current?.setText(prefill, true);
      }
    } catch {}
  }, []);

  const starters: { ask: Starter[]; act: Starter[] } = pageProject
    ? {
        ask: [
          {
            label: "Why is this slipping?",
            prompt: "Why is this project slipping, and what should I do today?",
          },
          { label: "Summarise this project", prompt: "Summarise this project." },
          {
            label: "What's overdue here?",
            prompt: "What's overdue on this project, and who holds each item?",
          },
        ],
        act: [
          {
            label: "Assign an owner",
            prompt: `Assign ${pageProject.merchantName} to @`,
            acts: true,
            draft: true,
          },
          {
            label: "Change the state",
            prompt: `Change the state of ${pageProject.merchantName} to `,
            acts: true,
            draft: true,
          },
          {
            label: "Add a note",
            prompt: `Add a note to ${pageProject.merchantName}: `,
            acts: true,
            draft: true,
          },
        ],
      }
    : {
        ask: [
          {
            label: "What needs my attention today?",
            prompt: "What needs my attention today across my projects?",
          },
          { label: "Projects at risk", prompt: "Which projects are at risk and why?" },
          {
            label: "Go-lives in the next 30 days",
            prompt:
              "Which projects are expected to go live in the next 30 days, and are any at risk?",
          },
        ],
        act: [
          { label: "Assign an owner", prompt: "Assign @ to @", acts: true, draft: true },
          {
            label: "Put a project on hold",
            prompt: "Put @ on hold because ",
            acts: true,
            draft: true,
          },
          { label: "Create a project", prompt: "Create a project for ", acts: true, draft: true },
        ],
      };

  const runStarter = (s: Starter) =>
    s.draft ? composerRef.current?.setText(s.prompt) : void chat.send(s.prompt);

  const scopeLabel = pageProject
    ? pageProject.merchantName
    : portfolio
      ? `All ${scoped.length} projects`
      : `Your ${scoped.length} assigned project${scoped.length === 1 ? "" : "s"}`;

  const empty = chat.historyLoaded && chat.messages.length === 0;

  const threadList = (
    <ThreadList
      threads={chat.threads}
      pins={chat.pins}
      activeId={chat.conversationId}
      onOpen={(id) => void chat.openThread(id)}
      onNew={chat.startNewChat}
      onDelete={chat.deleteThread}
      onTogglePin={chat.togglePin}
    />
  );

  const conversation = (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {!drawer && (
        <div className="absolute right-3 top-3 z-10">
          <HeaderButton
            label={voice.autoSpeak ? "Stop reading answers aloud" : "Read answers aloud"}
            onClick={() => voice.setAutoSpeak(!voice.autoSpeak)}
          >
            {voice.autoSpeak ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </HeaderButton>
        </div>
      )}

      {/* Header */}
      {drawer && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <BuddyAvatar size={22} className="text-primary" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">Buddy</p>
            </div>
          </div>
          <div className="flex items-center gap-0.5">
            <kbd className="mr-1 hidden rounded border border-b-2 border-border px-1.5 py-0.5 font-mono text-2xs text-muted-foreground sm:inline">
              ⌘J
            </kbd>
            <HeaderButton
              label={voice.autoSpeak ? "Stop reading answers aloud" : "Read answers aloud"}
              onClick={() => voice.setAutoSpeak(!voice.autoSpeak)}
            >
              {voice.autoSpeak ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </HeaderButton>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  title="Chat history"
                  aria-label="Chat history"
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <History className="h-4 w-4" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="flex h-96 w-72 flex-col p-0">
                {threadList}
              </PopoverContent>
            </Popover>
            <HeaderButton label="New chat" onClick={chat.startNewChat}>
              <Plus className="h-4 w-4" />
            </HeaderButton>
            {onClose && (
              <HeaderButton label="Close Buddy" onClick={onClose}>
                <X className="h-4 w-4" />
              </HeaderButton>
            )}
          </div>
        </div>
      )}

      {drawer && (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-muted/50 px-3 py-1.5 text-2xs text-muted-foreground">
          <span>Looking at</span>
          {pageProject ? (
            <button
              type="button"
              onClick={() =>
                navigate({ to: "/projects/$projectId", params: { projectId: pageProject.id } })
              }
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-1.5 py-0.5 font-medium text-foreground"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              {pageProject.merchantName}
            </button>
          ) : (
            <span className="font-medium text-foreground">{scopeLabel}</span>
          )}
        </div>
      )}

      {/* Messages */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto bg-background">
        <div
          className={cn("mx-auto w-full space-y-3", drawer ? "px-3 py-4" : "max-w-3xl px-5 py-6")}
        >
          {empty && (
            <div className="flex min-h-[50%] flex-col items-center justify-center gap-6 py-8">
              <div className="text-center">
                <p className="text-lg font-semibold text-foreground">
                  {pageProject
                    ? pageProject.merchantName
                    : currentUser?.name
                      ? `Hi, ${currentUser.name.split(" ")[0]}`
                      : "Buddy"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {pageProject
                    ? "Ask anything about this project, or tell me what to change."
                    : "Ask about your projects, or tell me what to do."}
                </p>
              </div>
              {!pageProject && (
                <DailyBrief
                  onPick={(prompt, draft) => runStarter({ label: prompt, prompt, draft })}
                />
              )}
              {pageProject && (
                <ProjectSuggestions
                  projectId={pageProject.id}
                  onPick={(prompt, draft) => runStarter({ label: prompt, prompt, draft })}
                />
              )}
              <div className="flex flex-wrap justify-center gap-2">
                {[...starters.ask, ...(canAct ? starters.act : [])].map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => runStarter(s)}
                    className="rounded-md border border-border/50 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-border hover:text-foreground hover:bg-muted/50"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {chat.messages.map((m, i) => (
            <MessageView
              key={m.id}
              message={m}
              compact={drawer}
              isLast={i === chat.messages.length - 1}
              sessionAutoAllow={chat.sessionAutoAllow}
              onRetry={() => chat.retry(m.id)}
              onFeedback={(v) => chat.setFeedback(m.id, v)}
              onApprove={(callId, o) => void chat.approve(m.id, callId, o)}
              onCancel={(callId) => chat.cancel(m.id, callId)}
              onUndo={(callId) => void chat.undo(m.id, callId)}
              onEdit={(text) => {
                const pending = m.actions?.filter((a) => a.status === "pending" || a.status === "previewing") || [];
                pending.forEach((a) => chat.cancel(m.id, a.callId));
                void chat.send(text);
              }}
              onAlwaysAllow={chat.alwaysAllow}
            />
          ))}
        </div>
      </div>

      <Composer
        ref={composerRef}
        compact={drawer}
        isLoading={chat.isLoading}
        canAct={canAct}
        projectName={pageProject?.merchantName}
        projectId={pageProject?.id}
        mentionables={mentionables}
        itemsByProject={itemsByProject}
        listening={voice.listening}
        transcript={voice.transcript}
        voiceSupported={voice.supported}
        onSend={(text, mentions, attachments) => void chat.send(text, mentions, attachments)}
        onStop={chat.stop}
        onVoice={voice.listening ? voice.stop : voice.start}
      />
    </div>
  );

  if (drawer) return <div className="flex h-full min-h-0 flex-col bg-card">{conversation}</div>;

  const switchToChat = (prompt?: string) => {
    setBuddyTab("chat");
    if (prompt) {
      setTimeout(() => composerRef.current?.setText(prompt, true), 100);
    }
  };

  return (
    <div className="grid min-h-0 flex-1 overflow-hidden bg-card md:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="hidden min-h-0 flex-col border-r border-border bg-muted/30 md:flex">
        {briefTabEnabled && (
          <div className="flex border-b border-border">
            <button
              type="button"
              onClick={() => setBuddyTab("brief")}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors",
                buddyTab === "brief"
                  ? "border-b-2 border-primary text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <FileText className="h-3.5 w-3.5" />
              Brief
            </button>
            <button
              type="button"
              onClick={() => setBuddyTab("chat")}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors",
                buddyTab === "chat"
                  ? "border-b-2 border-primary text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Chat
            </button>
          </div>
        )}
        {threadList}
      </aside>
      {buddyTab === "brief" && briefTabEnabled ? (
        <BuddyBriefTab onAsk={(prompt) => switchToChat(prompt)} />
      ) : (
        conversation
      )}
    </div>
  );
};

const HeaderButton = ({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    aria-label={label}
    className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  >
    {children}
  </button>
);

