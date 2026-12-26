import { useState, useEffect, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Project } from "@/data/projectsData";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { Loader2, MessageSquare, Send } from "lucide-react";

interface ChatMessage {
  id: string;
  author_name: string;
  author_type: string;
  field_name: string | null;
  content: string;
  created_at: string;
}

const timeLabel = (iso: string) => {
  const d = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

export function WorkspacePortalChatPanel({ project }: { project: Project }) {
  const { currentUser } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const fetchMessages = useCallback(async () => {
    const { data } = await supabase
      .from("project_comment_logs")
      .select("id, author_name, author_type, field_name, content, created_at")
      .eq("project_id", project.id)
      .order("created_at", { ascending: true })
      .limit(500);
    setMessages((data as ChatMessage[]) || []);
    setLoading(false);
  }, [project.id]);

  useEffect(() => {
    fetchMessages();
    const interval = setInterval(fetchMessages, 8000);
    return () => clearInterval(interval);
  }, [fetchMessages]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = async () => {
    if (!message.trim() || !currentUser) return;
    setSending(true);
    try {
      const { error } = await supabase.from("project_comment_logs").insert({
        project_id: project.id,
        author_name: currentUser.name,
        author_type: "internal",
        field_name: "Portal Chat",
        content: message.trim(),
        tenant_id: currentUser.tenantId,
      });
      if (error) throw error;
      setMessage("");
      await fetchMessages();
    } catch (err: any) {
      console.error("Failed to send:", err);
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const chatMessages = messages.filter(
    (m) => m.author_type === "merchant" || m.author_type === "internal" || m.field_name === "Portal Chat" || m.field_name === "Customer Portal Note",
  );

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-border/60 bg-card/80">
        <h3 className="text-sm font-semibold text-foreground">Portal Chat</h3>
        <p className="text-xs text-muted-foreground">
          Messages between you and {project.merchantName}'s team.
        </p>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
        {chatMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
            <MessageSquare className="w-10 h-10 mb-3 opacity-20" />
            <p className="text-sm">No messages yet.</p>
            <p className="text-xs mt-1">Messages from the customer portal will appear here.</p>
          </div>
        ) : (
          chatMessages.map((msg) => {
            const isMerchant = msg.author_type === "merchant";
            return (
              <div key={msg.id} className={cn("flex", isMerchant ? "justify-start" : "justify-end")}>
                <div
                  className={cn(
                    "max-w-[70%] rounded-xl px-4 py-2.5 text-sm",
                    isMerchant
                      ? "bg-muted rounded-bl-sm"
                      : "bg-primary text-primary-foreground rounded-br-sm",
                  )}
                >
                  <p className={cn("text-xs font-semibold mb-1", isMerchant ? "text-foreground" : "text-primary-foreground/80")}>
                    {msg.author_name}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                  <p className={cn("text-2xs mt-1", isMerchant ? "text-muted-foreground" : "text-primary-foreground/60")}>
                    {timeLabel(msg.created_at)}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-border/60 p-3 flex gap-2 items-end bg-card/80">
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
          }}
          placeholder="Reply to customer…"
          rows={1}
          className="flex-1 text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-ring/30 resize-none"
        />
        <button
          onClick={handleSend}
          disabled={sending || !message.trim()}
          className="flex items-center justify-center w-9 h-9 rounded-lg bg-primary text-primary-foreground disabled:opacity-50 transition-opacity"
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}
