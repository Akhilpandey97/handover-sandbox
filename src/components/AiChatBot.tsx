import { useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { BuddyChat } from "@/components/buddy/BuddyChat";
import { BuddyDashboard } from "@/components/buddy/BuddyDashboard";

export const AiChatBot = () => {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [chatOpen, setChatOpen] = useState(false);
  const [initialPrompt, setInitialPrompt] = useState<string | undefined>();

  if (chatOpen) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 flex items-center gap-2 px-4 py-2 border-b border-border">
          <button
            type="button"
            onClick={() => setChatOpen(false)}
            className="text-xs font-medium text-primary hover:underline"
          >
            &larr; Back to dashboard
          </button>
        </div>
        <BuddyChat variant="page" page={{ path: pathname }} initialPrompt={initialPrompt} />
      </div>
    );
  }

  return (
    <BuddyDashboard
      onOpenChat={(prompt) => {
        setInitialPrompt(prompt);
        setChatOpen(true);
      }}
    />
  );
};
