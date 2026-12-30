import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { toast } from "sonner";
import { useSearchParams, useParams } from "@/lib/router-compat";
import {
  CheckCircle2,
  Loader2,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  FileText,
  HelpCircle,
  Moon,
  Sun,
  Lock,
  Zap,
  Search,
  AlertTriangle,
  Copy,
  Check,
  Upload,
  Image,
  Download,
  X,
  Eye,
  EyeOff,
  ExternalLink,
  BookOpen,
  ListChecks,
  MessageCircle,
  Send,
  Bot,
  ChevronDown,
  KeyRound,
  Code,
  LogOut,
  Trash2,
  Pencil,
  ClipboardList,
  Bell,
  CheckCheck,
  Folder,
  ListTodo,
  MessageSquare,
  FileBox,
  FilePen,
  Plus,
  PenLine,
  Home,
  Calendar,
  Video,
  ArrowRight,
  CircleDot,
  CalendarPlus,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatArrCr } from "@/lib/arr";
import { GuidedTour, type TourStep } from "@/components/GuidedTour";

const API_URL = `/api/public/merchant-portal-data`;
const API_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

// Portal accents. Primary and accent stay hex: they are Handover navy
// (--color-navy) and some styles append a two-digit alpha to them.
// Status colours come from the theme so they match the app and switch with dark mode.
const BRAND = {
  primary: "#0074F8",
  primaryLight: "#3f7fb0",
  primarySoft: "#e8f1f7",
  accent: "#3f7fb0",
  logoKwik: "#0074F8",
  green: "hsl(var(--success))",
  greenLight: "hsl(var(--success-soft))",
  amber: "hsl(var(--warning))",
  amberLight: "hsl(var(--warning-soft))",
};

interface PortalUpload {
  id: string;
  upload_type: string;
  file_name: string;
  file_url: string;
  uploaded_by: string;
  created_at: string;
}

interface MerchantNote {
  text: string;
  timestamp: string;
}

interface PortalFaq {
  id?: string;
  question: string;
  answer: string;
  updatedAt?: string;
}

const POSTMAN_COLLECTION_URL =
  "https://documenter.getpostman.com/view/53067515/2sBXqQFxdo#3df70d23-774a-4599-945a-21f28ef6b6c4";

interface PortalData {
  project: {
    id: string;
    merchant_name: string;
    mid: string;
    platform: string;
    category: string;
    integration_type: string;
    current_stage: string;
    project_state: string;
    go_live_percent: number;
    current_responsibility: string;
    kick_off_date: string | null;
    expected_go_live_date: string | null;
    go_live_date: string | null;
    brand_url: string | null;
    brd_link: string | null;
    sow_link: string | null;
    jira_link: string | null;
    mint_checklist_link: string | null;
    integration_checklist_link: string | null;
    contact_email: string | null;
    arr: number | null;
    config_id: string | null;
    faq_help: PortalFaq[];
    payment_simulator_link: string | null;
  };
  owner: { name: string; email: string; team: string } | null;
  checklist_progress: { completed: number; total: number; percent: number };
  checklist: {
    title: string;
    completed: boolean;
    completed_at: string | null;
    stage: string;
    owner_team: string;
    due_date: string | null;
    start_date: string | null;
    current_responsibility: string | null;
  }[];
  custom_fields: { key: string; label: string; type: string; value: string | null }[];
  recent_activity: {
    description: string;
    category: string;
    action_type?: string;
    created_at: string;
    user_name: string;
    metadata?: Record<string, unknown>;
  }[];
  branding: Record<string, string>;
  labels?: Record<string, string>;
  credentials: {
    sandbox: {
      mid?: string;
      app_id?: string;
      app_secret?: string;
      base_url?: string;
      config_id?: string;
    };
    production: {
      mid?: string;
      app_id?: string;
      app_secret?: string;
      base_url?: string;
      config_id?: string;
    };
  } | null;
  uploads: PortalUpload[];
  brd_configured?: boolean;
  brd_progress?: { answered: number; total: number; percent: number; status: string | null };
  tasks: {
    id: string;
    title: string;
    description: string | null;
    status: string;
    due_date: string | null;
    checklist_item_id: string;
    assigned_to_ext: string | null;
  }[];
  task_comments: {
    id: string;
    checklist_task_id: string;
    user_name: string;
    user_id: string | null;
    comment: string;
    created_at: string;
  }[];
  chat_messages: {
    id: string;
    author_name: string;
    author_type: string;
    content: string;
    created_at: string;
  }[];
  meetings?: {
    id: string;
    title: string;
    agenda: string | null;
    provider: string | null;
    join_url: string | null;
    scheduled_at: string;
    duration_minutes: number | null;
    attendees: { name?: string; email?: string }[] | null;
    status: string;
    created_at: string;
  }[];
}

// STAGES are dynamically derived from the checklist items (MINT checklist)
function buildStagesFromChecklist(
  checklist: PortalData["checklist"],
): { num: number; label: string }[] {
  if (!checklist || checklist.length === 0) {
    return [{ num: 1, label: "No Items" }];
  }
  return checklist.map((item, i) => ({
    num: i + 1,
    label: item.title,
  }));
}

function formatArr(arr: number | null): string {
  if (!arr) return "—";
  return formatArrCr(arr);
}

function formatDate(d: string | null) {
  if (!d) return "—";
  return d;
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function deriveCurrentStage(data: PortalData): number {
  const checklist = data.checklist;
  if (!checklist || checklist.length === 0) return 1;
  // Current stage = first incomplete item index + 1, or total if all done
  const firstIncomplete = checklist.findIndex((c) => !c.completed);
  if (firstIncomplete === -1) return checklist.length;
  return firstIncomplete + 1;
}

type NavPage =
  "home" | "integration" | "credentials" | "tasks" | "chat" | "documents" | "sow" | "meetings" | "faq" | "simulator" | "brd";

// ========== COPY BUTTON ==========
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
      className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-all
        border-border text-muted-foreground hover:text-foreground hover:bg-muted"
    >
      {copied ? <Check className="w-3 h-3 text-success-strong" /> : <Copy className="w-3 h-3" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

// ========== KWIKASSIST LOGO ==========
function KwikAssistLogo({
  size = "md",
  onClick,
}: {
  size?: "sm" | "md" | "lg";
  onClick?: () => void;
}) {
  const sizes = { sm: "text-sm", md: "text-lg", lg: "text-2xl" };
  return (
    <button onClick={onClick} className={cn("font-bold tracking-tight", sizes[size])}>
      <span style={{ color: BRAND.logoKwik }} className="dark:text-white">
        Handover
      </span>
      <span className="text-2xs text-muted-foreground ml-1 font-medium">Portal</span>
    </button>
  );
}

// ========== AI CHATBOT ==========
function AiChatWidget({
  merchantName,
  token,
  faqs = [],
}: {
  merchantName: string;
  token: string;
  faqs?: PortalFaq[];
}) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([
    {
      role: "assistant",
      content: `Hi! I'm Handover Assist 🤖\n\nI can help you with:\n• API integration questions\n• Debugging common errors\n• Validator guidance\n• Setup & configuration\n\nHow can I help you today?`,
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, open]);

  const sendMessage = async () => {
    if (!input.trim() || loading) return;
    const userMsg = input.trim();
    setInput("");
    const newMsgs = [...messages, { role: "user" as const, content: userMsg }];
    setMessages(newMsgs);
    setLoading(true);

    try {
      const res = await fetch(`/api/public/kwikassist-ai-chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: API_KEY,
          Authorization: `Bearer ${API_KEY}`,
        },
        body: JSON.stringify({
          messages: newMsgs.slice(-10).map((m) => ({ role: m.role, content: m.content })),
          merchant_name: merchantName,
          token,
          faqs: faqs.filter((f) => f.question.trim() && f.answer.trim()).slice(0, 25),
        }),
      });

      if (!res.ok) {
        throw new Error("Failed");
      }

      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.reply || "I'm sorry, I couldn't process that. Please try again.",
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content:
            "I'm having trouble connecting right now. Here are some quick tips:\n\n• Check your API credentials in the Credentials section\n• Use the tools in the Documents section to test your integration\n• Review the FAQ section for common questions\n• Contact your SE for specific issues",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        data-tour="tour-ai"
        className="fixed bottom-5 right-5 z-50 w-14 h-14 rounded-full shadow-2xl flex items-center justify-center text-white transition-all hover:scale-110 active:scale-95"
        style={{ background: `linear-gradient(135deg, ${BRAND.primary}, ${BRAND.accent})` }}
        title="Handover Assist Chat"
      >
        <MessageCircle className="w-6 h-6" />
      </button>
    );
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 w-[380px] max-w-[calc(100vw-2.5rem)] max-h-[560px] rounded-2xl shadow-2xl border border-border bg-card flex flex-col overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center gap-3 px-4 py-3 border-b border-border"
        style={{ background: BRAND.primary }}
      >
        <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
          <Bot className="w-5 h-5 text-white" />
        </div>
        <div className="flex-1">
          <p className="text-sm font-bold text-white">Handover Assist</p>
          <p className="text-2xs text-white/70">Integration Support</p>
        </div>
        <button
          onClick={() => setOpen(false)}
          className="text-white/70 hover:text-white transition-colors"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[380px]">
        {messages.map((msg, i) => (
          <div
            key={i}
            className={cn("flex", msg.role === "user" ? "justify-end" : "justify-start")}
          >
            <div
              className={cn(
                "max-w-[85%] px-3.5 py-2.5 rounded-2xl text-sm whitespace-pre-wrap leading-relaxed",
                msg.role === "user"
                  ? "text-white rounded-br-sm"
                  : "bg-muted text-foreground rounded-bl-sm",
              )}
              style={msg.role === "user" ? { background: BRAND.primary } : {}}
            >
              {msg.content}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-muted px-4 py-3 rounded-2xl rounded-bl-sm">
              <div className="flex gap-1.5">
                <div
                  className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce"
                  style={{ animationDelay: "0ms" }}
                />
                <div
                  className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce"
                  style={{ animationDelay: "150ms" }}
                />
                <div
                  className="w-2 h-2 bg-muted-foreground rounded-full animate-bounce"
                  style={{ animationDelay: "300ms" }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Input */}
      <div className="p-3 border-t border-border">
        <div className="flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder="Ask about your integration..."
            className="flex-1 px-3.5 py-2.5 rounded-xl text-sm bg-muted/40 border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
          <button
            onClick={sendMessage}
            disabled={!input.trim() || loading}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-white transition-all disabled:opacity-40"
            style={{ background: BRAND.primary }}
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

// ========== MAIN COMPONENT ==========
export default function MerchantPortal() {
  const [searchParams] = useSearchParams();
  const params = useParams();
  const midFromPath = params.mid || null;
  const tokenFromQuery = searchParams.get("token");
  const isMagicLink = searchParams.get("ml") === "1";
  const [resolvedToken, setResolvedToken] = useState<string | null>(tokenFromQuery);
  const [resolvingMid, setResolvingMid] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [magicAuthLoading, setMagicAuthLoading] = useState(false);
  const token = resolvedToken;

  // Resolve /portal/:mid -> portal token via edge function (for direct CE access).
  // Re-runs whenever the :mid in the URL changes, so switching MIDs swaps merchants.
  useEffect(() => {
    if (tokenFromQuery) {
      setResolvedToken(tokenFromQuery);
      return;
    }
    if (!midFromPath) return;
    // Shared portal links use a 64-char hex token in the path; treat those as tokens.
    if (/^[a-f0-9]{64}$/i.test(midFromPath)) {
      setResolvedToken(midFromPath);
      setResolvingMid(false);
      setResolveError(null);
      return;
    }
    setResolvedToken(null); // force data refetch for the new merchant
    setResolvingMid(true);
    setResolveError(null);
    fetch(`${API_URL}/resolve-mid?mid=${encodeURIComponent(midFromPath)}`, {
      headers: { apikey: API_KEY, "Content-Type": "application/json" },
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.token) {
          setResolvedToken(d.token);
          try {
            localStorage.setItem(`portal_mid_${d.token}`, midFromPath);
          } catch {}
        } else {
          setResolveError(d.error || "Unable to open portal for that MID");
        }
      })
      .catch(() => setResolveError("Unable to open portal for that MID"))
      .finally(() => setResolvingMid(false));
  }, [midFromPath, tokenFromQuery]);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [midInput, setMidInput] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [merchantEmail, setMerchantEmail] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [merchantNamePreview, setMerchantNamePreview] = useState<string | null>(null);

  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [activePage, setActivePage] = useState<NavPage>("home");
  const [darkMode, setDarkMode] = useState(false);

  // Notes with timestamps
  const [noteText, setNoteText] = useState("");
  const [savedNotes, setSavedNotes] = useState<MerchantNote[]>([]);

  // Task completion state (task id → status string, synced to DB via PATCH)
  const [taskStatuses, setTaskStatuses] = useState<Record<string, string>>({});
  // Task comments per task id (augmented optimistically)
  const [taskComments, setTaskComments] = useState<PortalData["task_comments"]>([]);

  // Shell state — mirrors the signed-in dashboard shell
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [accountOpen, setAccountOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(new Set());
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) setSidebarCollapsed(true);
  }, []);

  useEffect(() => {
    if (darkMode) document.documentElement.classList.add("dark");
    else document.documentElement.classList.remove("dark");
  }, [darkMode]);

  useEffect(() => {
    if (token) {
      const stored =
        localStorage.getItem(`portal_auth_${token}`) ||
        sessionStorage.getItem(`portal_auth_${token}`);
      let lastCredentials: { appId?: string; email?: string } = {};
      try {
        lastCredentials = JSON.parse(localStorage.getItem("portal_last_credentials") || "{}");
      } catch {}
      const storedEmail =
        localStorage.getItem(`portal_email_${token}`) ||
        sessionStorage.getItem(`portal_email_${token}`) ||
        lastCredentials.email;
      const storedMid =
        localStorage.getItem(`portal_mid_${token}`) ||
        localStorage.getItem(`portal_app_id_${token}`) ||
        lastCredentials.appId;
      if (stored) setIsAuthenticated(true);
      if (storedEmail) {
        setMerchantEmail(storedEmail);
        setEmailInput(storedEmail);
      }
      if (storedMid) setMidInput(storedMid);
      // Load saved notes
      const notesKey = `portal_notes_${token}`;
      const storedNotes = localStorage.getItem(notesKey);
      if (storedNotes) {
        try {
          setSavedNotes(JSON.parse(storedNotes));
        } catch {}
      }
      // Task status is now server-driven; nothing to load from localStorage
    }
  }, [token]);

  // Magic-link auto-authentication: if URL has ?ml=1&token=..., skip MID gate
  useEffect(() => {
    if (!token || !isMagicLink || isAuthenticated) return;
    setMagicAuthLoading(true);
    fetch(`${API_URL}/magic-auth`, {
      method: "POST",
      headers: { apikey: API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.success) {
          localStorage.setItem(`portal_auth_${token}`, d.session_token || "1");
          localStorage.setItem(`portal_email_${token}`, d.email);
          if (d.mid) localStorage.setItem(`portal_mid_${token}`, d.mid);
          setMerchantEmail(d.email);
          setMerchantNamePreview(d.merchant_name);
          setIsAuthenticated(true);
        } else {
          setLoginError(d.error || "Magic link is invalid or expired");
        }
      })
      .catch(() => setLoginError("Unable to authenticate via magic link"))
      .finally(() => setMagicAuthLoading(false));
  }, [token, isMagicLink, isAuthenticated]);

  // First-visit guided tour
  const [showTour, setShowTour] = useState(false);
  useEffect(() => {
    if (!token || !isAuthenticated) return;
    const seen = localStorage.getItem(`portal_tour_seen_${token}`);
    if (!seen) {
      // small delay so layout settles
      const t = setTimeout(() => setShowTour(true), 350);
      return () => clearTimeout(t);
    }
  }, [token, isAuthenticated]);
  const dismissTour = () => {
    if (token) localStorage.setItem(`portal_tour_seen_${token}`, "1");
    setShowTour(false);
  };

  const tourSteps: TourStep[] = useMemo(() => {
    const proj = data?.project;
    const steps: TourStep[] = [
      {
        title: `Welcome to Handover Assist${proj ? `, ${proj.merchant_name}` : ""}`,
        body: "Your one-stop workspace to go live faster. This quick tour shows what each section does — takes under a minute.",
      },
      {
        target: '[data-tour="tour-integration"]',
        title: "My Integration",
        body: "Your live integration status: current stage, owner, milestones, and next steps — always in sync with your Handover team.",
        placement: "right",
      },
      {
        target: '[data-tour="tour-credentials"]',
        title: "Credentials",
        body: "Your sandbox & production API keys. Hidden by default — reveal or copy with one click when you need them.",
        placement: "right",
      },
      {
        target: '[data-tour="tour-documents"]',
        title: "Documents",
        body: "BRD, SOW, mandatory APIs, KwikPass & MCP integration guides — all linked from one place.",
        placement: "right",
      },
      {
        target: '[data-tour="tour-faq"]',
        title: "FAQ & Help",
        body: "Common questions answered. Check here first before reaching out — most blockers have a known fix.",
        placement: "right",
      },
    ];
    if (proj?.payment_simulator_link) {
      steps.push({
        target: '[data-tour="tour-simulator"]',
        title: "Payment Simulator",
        body: "Trigger test payments to verify your checkout flow before going live.",
        placement: "right",
      });
    }
    steps.push({
      target: '[data-tour="tour-ai"]',
      title: "Handover Assist",
      body: "Stuck? Ask the AI anything about your integration — it's trained on your project's context and the FAQs.",
      placement: "top",
    });
    steps.push({
      title: "You're all set!",
      body: "You can re-open this tour any time by clearing your browser data. Happy integrating!",
    });
    return steps;
  }, [data?.project]);

  // Track page visits
  useEffect(() => {
    if (!isAuthenticated || !token || !merchantEmail) return;
    fetch(`${API_URL}/track`, {
      method: "POST",
      headers: { apikey: API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ token, email: merchantEmail, page: activePage }),
    }).catch(() => {});
  }, [activePage, isAuthenticated, token, merchantEmail]);

  const saveNote = () => {
    if (!noteText.trim() || !token) return;
    const text = noteText.trim();
    const newNote: MerchantNote = { text, timestamp: new Date().toISOString() };
    const updated = [newNote, ...savedNotes];
    setSavedNotes(updated);
    localStorage.setItem(`portal_notes_${token}`, JSON.stringify(updated));
    setNoteText("");
    // Log to project activity history and notify the internal team
    fetch(`${API_URL}/note`, {
      method: "POST",
      headers: { apikey: API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ token, email: merchantEmail, note: text }),
    }).catch(() => {});
  };

  const editNote = (idx: number, newText: string) => {
    if (!token) return;
    const updated = savedNotes.map((n, i) =>
      i === idx ? { ...n, text: newText, timestamp: new Date().toISOString() } : n,
    );
    setSavedNotes(updated);
    localStorage.setItem(`portal_notes_${token}`, JSON.stringify(updated));
  };

  const deleteNote = (idx: number) => {
    if (!token) return;
    const updated = savedNotes.filter((_, i) => i !== idx);
    setSavedNotes(updated);
    localStorage.setItem(`portal_notes_${token}`, JSON.stringify(updated));
  };

  const handleLogout = () => {
    if (!token) return;
    sessionStorage.removeItem(`portal_auth_${token}`);
    sessionStorage.removeItem(`portal_email_${token}`);
    localStorage.removeItem(`portal_auth_${token}`);
    setIsAuthenticated(false);
    setMerchantEmail(null);
    let lastCredentials: { appId?: string; email?: string } = {};
    try {
      lastCredentials = JSON.parse(localStorage.getItem("portal_last_credentials") || "{}");
    } catch {}
    const storedEmail = localStorage.getItem(`portal_email_${token}`) || lastCredentials.email;
    const storedMid =
      localStorage.getItem(`portal_mid_${token}`) ||
      localStorage.getItem(`portal_app_id_${token}`) ||
      lastCredentials.appId;
    setMidInput(storedMid || "");
    setEmailInput(storedEmail || "");
  };

  const toggleTask = async (taskId: string) => {
    if (!token) return;
    const current = taskStatuses[taskId] ?? "todo";
    const action = current === "done" ? "uncomplete" : "complete";
    // Optimistic update
    setTaskStatuses((prev) => ({ ...prev, [taskId]: action === "complete" ? "done" : "todo" }));
    const customerName =
      (typeof window !== "undefined" && localStorage.getItem(`portal_email_${token}`)) ||
      "Customer";
    try {
      const res = await fetch(API_URL, {
        method: "PATCH",
        headers: { apikey: API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ token, task_id: taskId, action, customer_name: customerName }),
      });
      const json = await res.json();
      if (json.error) {
        // Revert on failure
        setTaskStatuses((prev) => ({ ...prev, [taskId]: current }));
      } else {
        // Add the auto-comment to local state
        if (json.comment) {
          setTaskComments((prev) => [...prev, json.comment]);
        }
        // Refresh to get the auto-comment that was added server-side
        refreshData();
      }
    } catch {
      setTaskStatuses((prev) => ({ ...prev, [taskId]: current }));
    }
  };

  const setTaskStatus = async (taskId: string, newStatus: string) => {
    if (!token) return;
    const current = taskStatuses[taskId] ?? "todo";
    setTaskStatuses((prev) => ({ ...prev, [taskId]: newStatus }));
    const customerName =
      (typeof window !== "undefined" && localStorage.getItem(`portal_email_${token}`)) ||
      "Customer";
    try {
      const res = await fetch(API_URL, {
        method: "PATCH",
        headers: { apikey: API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ token, task_id: taskId, action: "set_status", status: newStatus, customer_name: customerName }),
      });
      const json = await res.json();
      if (json.error) {
        setTaskStatuses((prev) => ({ ...prev, [taskId]: current }));
        toast.error(json.error);
      }
    } catch {
      setTaskStatuses((prev) => ({ ...prev, [taskId]: current }));
    }
  };

  const submitTaskComment = async (taskId: string, comment: string) => {
    if (!token || !comment.trim()) return;
    const customerName =
      (typeof window !== "undefined" && localStorage.getItem(`portal_email_${token}`)) ||
      "Customer";
    const res = await fetch(API_URL, {
      method: "PATCH",
      headers: { apikey: API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        task_id: taskId,
        action: "comment",
        comment,
        customer_name: customerName,
      }),
    });
    const json = await res.json();
    if (!json.error && json.comment) {
      setTaskComments((prev) => [...prev, json.comment]);
    }
    return json;
  };

  const handleMidLogin = async () => {
    if (!token) return;
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLoginError("Please enter a valid work email address");
      return;
    }
    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await fetch(`${API_URL}/verify`, {
        method: "POST",
        headers: { apikey: API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ token, mid: midInput.trim(), email: cleanEmail }),
      });
      const result = await res.json();
      if (result.success) {
        localStorage.setItem(`portal_auth_${token}`, result.session_token || "1");
        localStorage.setItem(`portal_email_${token}`, cleanEmail);
        localStorage.setItem(`portal_mid_${token}`, midInput.trim());
        localStorage.setItem(`portal_app_id_${token}`, midInput.trim());
        localStorage.setItem(
          "portal_last_credentials",
          JSON.stringify({ appId: midInput.trim(), email: cleanEmail }),
        );
        setMerchantEmail(cleanEmail);
        setMerchantNamePreview(result.merchant_name);
        setIsAuthenticated(true);
      } else {
        setLoginError(result.error || "Authentication failed");
      }
    } catch {
      setLoginError("Unable to verify. Please try again.");
    } finally {
      setLoginLoading(false);
    }
  };

  const refreshData = useCallback(() => {
    if (!token || !isAuthenticated) return;
    setLoading(true);
    fetch(`${API_URL}?token=${encodeURIComponent(token)}`, {
      headers: { apikey: API_KEY, "Content-Type": "application/json" },
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        else {
          setData({ tasks: [], task_comments: [], ...d });
          const statuses: Record<string, string> = {};
          (d.tasks || []).forEach((t: any) => { statuses[t.id] = t.status; });
          setTaskStatuses(statuses);
          setTaskComments(d.task_comments || []);
        }
      })
      .catch(() => setError("Failed to load data."))
      .finally(() => setLoading(false));
  }, [token, isAuthenticated]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Poll every 60s and show a toast when new tasks arrive
  const prevTaskIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!token || !isAuthenticated) return;
    const poll = setInterval(() => {
      fetch(`${API_URL}?token=${encodeURIComponent(token)}`, {
        headers: { apikey: API_KEY, "Content-Type": "application/json" },
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.error) return;
          const freshTasks: { id: string; title: string }[] = d.tasks || [];
          if (prevTaskIdsRef.current === null) {
            prevTaskIdsRef.current = new Set(freshTasks.map((t) => t.id));
            return;
          }
          const newTasks = freshTasks.filter((t) => !prevTaskIdsRef.current!.has(t.id));
          if (newTasks.length > 0) {
            prevTaskIdsRef.current = new Set(freshTasks.map((t) => t.id));
            setData({ tasks: [], task_comments: [], ...d });
            const statuses: Record<string, string> = {};
            (d.tasks || []).forEach((t: any) => { statuses[t.id] = t.status; });
            setTaskStatuses(statuses);
            setTaskComments(d.task_comments || []);
            toast.custom(
              (id) => (
                <div
                  className="pointer-events-auto flex w-full max-w-md gap-4 rounded-2xl bg-white p-5 shadow-2xl ring-1 ring-black/10 dark:bg-zinc-900 dark:ring-white/10"
                  style={{ minWidth: 340 }}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                    <Bell className="h-5 w-5 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-foreground">New task assigned to you</p>
                    <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                      {newTasks.map((t) => t.title).join(", ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toast.dismiss(id)}
                    className="shrink-0 text-muted-foreground/60 hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ),
              { duration: 8000, position: "top-center" },
            );
          }
        })
        .catch(() => {});
    }, 60_000);
    // Seed the ref after first data load
    if (data && prevTaskIdsRef.current === null) {
      prevTaskIdsRef.current = new Set((data.tasks || []).map((t) => t.id));
    }
    return () => clearInterval(poll);
  }, [token, isAuthenticated, data]);

  const currentStage = useMemo(() => (data ? deriveCurrentStage(data) : 1), [data]);
  const orgName = data?.branding?.org_name || "Handover";
  const orgLogoUrl = data?.branding?.org_logo_url || data?.branding?.logo_url || "";

  // ===== NO TOKEN =====
  if (!token) {
    if (resolvingMid) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background">
          <div className="text-center">
            <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3 text-muted-foreground" />
            <p className="text-muted-foreground text-sm">Opening portal for {midFromPath}…</p>
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <div className="text-center max-w-md">
          <div className="w-16 h-16 rounded-2xl mx-auto mb-5 flex items-center justify-center bg-destructive-soft">
            <ShieldAlert className="w-8 h-8 text-destructive-strong" />
          </div>
          <h1 className="heading-section text-foreground mb-2">Access Denied</h1>
          <p className="text-muted-foreground text-sm">
            {resolveError ||
              "No access token provided. Please use the link shared by your integration team."}
          </p>
        </div>
      </div>
    );
  }

  // ===== MAGIC LINK AUTH LOADING =====
  if (isMagicLink && !isAuthenticated && magicAuthLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3 text-muted-foreground" />
          <p className="text-muted-foreground text-sm">Signing you in via secure link…</p>
        </div>
      </div>
    );
  }

  // ===== MID LOGIN GATE =====
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 bg-gradient-to-br from-background via-muted/40 to-background">
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage: "radial-gradient(circle at 1px 1px, #0074F8 1px, transparent 0)",
            backgroundSize: "40px 40px",
          }}
        />
        <div className="w-full max-w-md relative z-10">
          <div className="bg-card rounded-2xl shadow-xl shadow-[var(--shadow-soft)] p-8 border border-border">
            <div className="text-center mb-8">
              <div
                className="w-14 h-14 rounded-xl flex items-center justify-center mx-auto mb-4 shadow-md"
                style={{ background: BRAND.primary }}
              >
                <Zap className="w-7 h-7 text-white" fill="white" />
              </div>
              <h1 className="heading-page">
                <span style={{ color: BRAND.logoKwik }} className="dark:text-white">
                  Handover
                </span>
                <span className="text-xs font-medium text-muted-foreground ml-1">Portal</span>
              </h1>
              <p className="text-muted-foreground text-sm mt-2 font-medium">
                Your Complete Merchant Integration Workspace
              </p>
            </div>

            <div className="space-y-5">
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">
                  Work Email
                </label>
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    setLoginError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleMidLogin();
                  }}
                  placeholder="you@company.com"
                  className="w-full px-4 py-3 rounded-xl border border-border bg-muted/40 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40 focus:border-primary transition-all text-sm"
                />
                <p className="text-2xs text-muted-foreground mt-1.5">
                  We use this to track your integration progress.
                </p>
              </div>

              {loginError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-destructive-soft border border-destructive/30">
                  <AlertTriangle className="w-4 h-4 text-destructive-strong mt-0.5 flex-shrink-0" />
                  <p className="text-sm text-destructive-strong">{loginError}</p>
                </div>
              )}

              <button
                onClick={handleMidLogin}
                disabled={loginLoading || !emailInput.trim()}
                className="w-full py-3 px-4 rounded-xl font-semibold text-white text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] shadow-lg hover:shadow-xl"
                style={{
                  background: BRAND.primary,
                  boxShadow: `0 8px 24px -4px ${BRAND.primary}40`,
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = BRAND.primaryLight)}
                onMouseLeave={(e) => (e.currentTarget.style.background = BRAND.primary)}
              >
                {loginLoading ? (
                  <span className="flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Verifying...
                  </span>
                ) : (
                  "Login to Portal"
                )}
              </button>
            </div>

            <div className="mt-6 pt-5 border-t border-border">
              <p className="text-center text-2xs text-muted-foreground">
                Use the work email shared with your Handover integration team.
                <br />
                Contact your project manager if you need assistance.
              </p>
            </div>
          </div>
          <p className="text-center text-2xs text-muted-foreground mt-4">Powered by Handover</p>
        </div>
      </div>
    );
  }

  // ===== LOADING DATA =====
  if (loading || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div
            className="w-12 h-12 rounded-xl mx-auto mb-4 flex items-center justify-center"
            style={{ background: BRAND.primary }}
          >
            <Loader2 className="w-6 h-6 animate-spin text-white" />
          </div>
          <p className="text-muted-foreground text-sm">Loading your integration workspace...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <div className="text-center max-w-md">
          <ShieldAlert className="w-12 h-12 mx-auto mb-4 text-destructive-strong" />
          <h1 className="heading-section text-foreground mb-2">Access Denied</h1>
          <p className="text-muted-foreground text-sm">{error}</p>
        </div>
      </div>
    );
  }

  const { project, owner, checklist_progress } = data;

  // Only customer-assigned tasks count as "pending actions" for the customer
  const pendingItems = (data.tasks || []).filter((t) => t.status !== "done");
  const unreadNotifCount = pendingItems.filter((t) => !readNotifIds.has(t.id)).length;

  const navItems = ([
    { key: "home", label: "Home", icon: Home, tour: "tour-home" },
    {
      key: "integration",
      label: "My Integration",
      icon: LayoutDashboard,
      tour: "tour-integration",
    },
    { key: "tasks", label: "Tasks", icon: ListTodo, tour: "tour-tasks" },
    { key: "chat", label: "Chat", icon: MessageSquare, tour: "tour-chat" },
    { key: "documents", label: "Documents", icon: FileBox, tour: "tour-documents" },
    { key: "sow", label: "Document Sign Off", icon: FilePen, tour: "tour-sow" },
    ...((data.meetings ?? []).length > 0
      ? [{ key: "meetings" as NavPage, label: "Meetings", icon: Calendar, tour: "tour-meetings" }]
      : []),
    ...(data.brd_configured
      ? [
          {
            key: "brd" as NavPage,
            label: `BRD Form${data.brd_progress && data.brd_progress.total ? ` · ${data.brd_progress.percent}%` : ""}`,
            icon: ClipboardList,
            tour: "tour-brd",
          },
        ]
      : []),
    { key: "faq", label: "FAQ & Help", icon: HelpCircle, tour: "tour-faq" },
    // Legacy: credentials and simulator still work if tab visibility enables them
    { key: "credentials", label: "Credentials", icon: Lock, tour: "tour-credentials" },
    ...(project.payment_simulator_link
      ? [
          {
            key: "simulator" as NavPage,
            label: "Payment Simulator",
            icon: Zap,
            tour: "tour-simulator",
          },
        ]
      : []),
  ] as { key: NavPage; label: string; icon: any; tour: string }[]).filter((item) => {
    if (item.key === "home" || item.key === "integration") return true;
    // Credentials and simulator hidden by default unless explicitly enabled
    if (item.key === "credentials" || item.key === "simulator") {
      try {
        const saved = data?.labels?.portal_tab_visibility;
        if (saved) {
          const vis = JSON.parse(saved) as Record<string, boolean>;
          return vis[item.key] === true;
        }
      } catch {}
      return false;
    }
    try {
      const saved = data?.labels?.portal_tab_visibility;
      if (saved) {
        const vis = JSON.parse(saved) as Record<string, boolean>;
        return vis[item.key] !== false;
      }
    } catch {}
    return true;
  }) as { key: NavPage; label: string; icon: any; tour: string }[];

  return (
    <div className="flex h-screen overflow-hidden bg-[hsl(var(--surface-2))] text-foreground">
      {/* SIDEBAR — matches the signed-in dashboard shell */}
      <aside
        className={cn(
          "relative flex shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-all duration-300",
          sidebarCollapsed ? "w-16" : "w-[212px]",
        )}
      >
        <div className="px-4 py-4">
          <div className="flex items-center gap-3">
            {orgLogoUrl ? (
              <img
                src={orgLogoUrl}
                alt={`${orgName} logo`}
                className={cn(
                  "shrink-0 rounded-xl bg-sidebar-accent object-contain shadow-[var(--shadow-soft)]",
                  sidebarCollapsed ? "h-8 w-8" : "h-11 w-11",
                )}
              />
            ) : (
              <span
                className={cn(
                  "flex shrink-0 items-center justify-center rounded-xl gradient-primary shadow-[var(--shadow-soft)]",
                  sidebarCollapsed ? "h-8 w-8" : "h-11 w-11",
                )}
              >
                <Zap
                  className={cn(
                    "text-primary-foreground",
                    sidebarCollapsed ? "h-4 w-4" : "h-5 w-5",
                  )}
                  fill="currentColor"
                />
              </span>
            )}
            {!sidebarCollapsed && (
              <>
                <div className="min-w-0 flex-1" />
                <div className="flex shrink-0 items-center gap-0.5">
                  <Popover open={notifOpen} onOpenChange={setNotifOpen}>
                    <PopoverTrigger asChild>
                      <button
                        title="Pending actions"
                        className="relative flex h-7 w-7 items-center justify-center rounded-md text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
                      >
                        <Bell className="h-4 w-4" />
                        {unreadNotifCount > 0 && (
                          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-2xs font-bold text-destructive-foreground">
                            {unreadNotifCount > 9 ? "9+" : unreadNotifCount}
                          </span>
                        )}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent side="right" align="start" sideOffset={12} collisionPadding={12} className="w-[440px] p-0">
                      <div className="flex items-center justify-between border-b border-border px-5 py-4">
                        <div>
                          <p className="text-base font-semibold">Your Action Items</p>
                          <p className="text-xs text-muted-foreground">{pendingItems.length} pending</p>
                        </div>
                        {unreadNotifCount > 0 && (
                          <button
                            onClick={() => {
                              setReadNotifIds((prev) => new Set([...prev, ...pendingItems.map((t) => t.id)]));
                              setNotifOpen(false);
                            }}
                            className="flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                          >
                            <CheckCheck className="h-3.5 w-3.5" />
                            Mark all read
                          </button>
                        )}
                      </div>
                      <ScrollArea className="max-h-[520px] overflow-y-auto">
                        {pendingItems.length === 0 ? (
                          <p className="px-5 py-12 text-center text-sm text-muted-foreground">
                            You're all caught up.
                          </p>
                        ) : (
                          <div className="divide-y divide-border/60">
                            <div className="py-3">
                              <div className="flex items-center gap-2 px-5 pb-2 pt-1">
                                <Folder className="h-4 w-4 text-primary" />
                                <p className="rounded-md bg-primary/10 px-2.5 py-1 text-xs font-bold tracking-normal text-primary">
                                  {data.project.merchant_name}
                                </p>
                              </div>
                              <div className="px-3">
                                {pendingItems.map((task) => {
                                  const overdue = task.due_date && task.status !== "done" ? new Date(task.due_date) < new Date() : false;
                                  return (
                                    <button
                                      key={task.id}
                                      type="button"
                                      onClick={() => {
                                        setReadNotifIds((prev) => new Set([...prev, task.id]));
                                        setFocusedTaskId(task.id);
                                        setActivePage("tasks");
                                        setNotifOpen(false);
                                      }}
                                      className="flex w-full gap-2.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted/60 bg-primary/5"
                                    >
                                      <span className="mt-0.5 shrink-0 text-primary"><ListTodo className="h-3.5 w-3.5" /></span>
                                      <span className="min-w-0 flex-1">
                                        <span className="flex items-center gap-2">
                                          <span className="truncate text-sm font-semibold text-foreground">{task.title}</span>
                                          <Badge className="h-4 px-1.5 text-2xs">Pending</Badge>
                                        </span>
                                        {task.description && (
                                          <span className="mt-0.5 block line-clamp-1 text-xs text-muted-foreground">{task.description}</span>
                                        )}
                                        {task.due_date && (
                                          <span className={cn("mt-0.5 block text-2xs", overdue ? "text-destructive font-medium" : "text-muted-foreground")}>
                                            Due {formatDate(task.due_date)}{overdue ? " · overdue" : ""}
                                          </span>
                                        )}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        )}
                      </ScrollArea>
                    </PopoverContent>
                  </Popover>
                  <button
                    onClick={() => setSidebarCollapsed(true)}
                    title="Collapse sidebar"
                    className="flex h-7 w-7 items-center justify-center rounded-md text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                </div>
              </>
            )}
          </div>
          {sidebarCollapsed && (
            <div className="mt-3 flex flex-col items-center gap-1">
              <button
                onClick={() => { setSidebarCollapsed(false); setNotifOpen(true); }}
                title="Pending actions"
                className="relative flex h-8 w-8 items-center justify-center rounded-md text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-destructive" />
                )}
              </button>
              <button
                onClick={() => setSidebarCollapsed(false)}
                title="Expand sidebar"
                className="flex h-8 w-8 items-center justify-center rounded-md text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-2 pb-2 pt-8">
          <div className="space-y-0.5">
            {navItems.map((item) => (
              <SidebarItem
                key={item.key}
                icon={item.icon}
                label={item.label}
                collapsed={sidebarCollapsed}
                active={activePage === item.key}
                onClick={() => setActivePage(item.key)}
                dataTour={item.tour}
              />
            ))}
          </div>
        </nav>

        <div className="p-2">
          <div
            className={cn(
              "flex items-center gap-1 rounded-lg p-1",
              sidebarCollapsed && "flex-col gap-1.5",
            )}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground shadow-sm">
              {project.merchant_name?.charAt(0).toUpperCase()}
            </span>
            {!sidebarCollapsed && (
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-xs font-medium leading-tight text-sidebar-foreground">
                  {project.merchant_name}
                </span>
                <span className="block truncate text-2xs leading-tight text-sidebar-foreground/60">
                  Customer portal
                </span>
              </span>
            )}
            <button
              onClick={() => setDarkMode(!darkMode)}
              title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={handleLogout}
              title="Logout"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/60 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* MAIN */}
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto app-shell-surface">
          {activePage === "home" && (
            <HomePage
              data={data}
              project={project}
              owner={owner}
              checklist_progress={checklist_progress}
              onNavigate={setActivePage}
            />
          )}
          {activePage === "integration" && (
            <IntegrationPage
              data={data}
              project={project}
              owner={owner}
              checklist_progress={checklist_progress}
              currentStage={currentStage}
              orgName={orgName}
              brdProgress={data.brd_progress}
              searchQuery={searchQuery}
              onOpenBrd={() => setActivePage("brd")}
            />
          )}
          {activePage === "credentials" && (
            <CredentialsPage project={project} credentials={data.credentials} labels={data.labels ?? {}} />
          )}
          {activePage === "tasks" && (
            <TasksPage
              data={data}
              token={token!}
              taskStatuses={taskStatuses}
              taskComments={taskComments}
              onToggleTask={toggleTask}
              onSetTaskStatus={setTaskStatus}
              onSubmitTaskComment={submitTaskComment}
              focusedTaskId={focusedTaskId}
              onFocusCleared={() => setFocusedTaskId(null)}
              onTaskCreated={refreshData}
              merchantEmail={merchantEmail}
            />
          )}
          {activePage === "chat" && (
            <ChatPage
              data={data}
              token={token!}
              owner={owner}
              merchantEmail={merchantEmail}
              onMessageSent={() => {}}
            />
          )}
          {activePage === "documents" && (
            <DocumentsPage
              data={data}
              token={token!}
              onUploaded={refreshData}
            />
          )}
          {activePage === "sow" && (
            <SowPage
              data={data}
              token={token!}
              onUploaded={refreshData}
              merchantEmail={merchantEmail}
            />
          )}
          {activePage === "brd" && <BrdPage token={token!} onProgress={refreshData} />}
          {activePage === "meetings" && (
            <MeetingsPage meetings={data.meetings ?? []} projectName={project.merchant_name} />
          )}
          {activePage === "faq" && <FAQPage faqs={project.faq_help} />}
          {activePage === "simulator" && project.payment_simulator_link && (
            <PaymentSimulatorPage link={project.payment_simulator_link} />
          )}
        </div>
      </main>

      {/* First-visit Guided Tour */}
      <GuidedTour
        steps={tourSteps}
        open={showTour}
        onClose={dismissTour}
        merchantName={project.merchant_name}
        brandColor={BRAND.primary}
      />

      {/* AI Chatbot — opt-in via portal settings */}
      {(() => {
        try {
          const vis = JSON.parse(data?.labels?.portal_tab_visibility || "{}");
          return vis.ai_chatbot === true;
        } catch { return false; }
      })() && (
        <AiChatWidget merchantName={project.merchant_name} token={token!} faqs={project.faq_help} />
      )}
    </div>
  );
}

/* ===================== SIDEBAR ITEM ===================== */
function SidebarItem({
  icon: Icon,
  label,
  active,
  onClick,
  badge,
  dataTour,
  collapsed,
}: {
  icon: any;
  label: string;
  active?: boolean;
  onClick?: () => void;
  badge?: number;
  dataTour?: string;
  collapsed?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      data-tour={dataTour}
      title={label}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-all duration-200",
        collapsed && "justify-center px-0",
        active
          ? "gradient-primary text-primary-foreground shadow-[var(--shadow-soft)]"
          : "text-sidebar-foreground hover:bg-sidebar-accent/60",
      )}
    >
      <span
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors",
          active
            ? "bg-primary-foreground/20 text-primary-foreground"
            : "bg-sidebar-accent text-sidebar-foreground",
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      {!collapsed && <span className="flex-1 text-sm font-medium">{label}</span>}
      {!collapsed && badge !== undefined && (
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary-foreground/20 text-2xs font-bold">
          {badge}
        </span>
      )}
    </button>
  );
}

/* ===================== CARD WRAPPER ===================== */
function Card({
  children,
  className,
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className={cn("bg-card border border-border rounded-xl shadow-sm", className)}
      style={style}
    >
      {children}
    </div>
  );
}

/* ===================== INTEGRATION PAGE ===================== */
interface BrdField {
  id: string;
  question: string;
  field_type: string;
  options: string[];
  is_required: boolean;
  category: string;
  sort_order: number;
}

function BrdPage({ token, onProgress }: { token: string; onProgress?: () => void }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [brdToken, setBrdToken] = useState<string | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  const [fields, setFields] = useState<BrdField[]>([]);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [formName, setFormName] = useState("BRD Form");
  const [completed, setCompleted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const BRD_API = `/api/public/brd-form-api`;

  const fetchSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/brd-session`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: API_KEY },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (res.status === 404 && data.error === "not_configured") {
        setNotConfigured(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Failed to load BRD");
      setBrdToken(data.brd_token);

      const formRes = await fetch(`${BRD_API}?token=${data.brd_token}`, {
        headers: { apikey: API_KEY },
      });
      if (!formRes.ok) throw new Error("Failed to load form fields");
      const formData = await formRes.json();
      setFields(formData.fields || []);
      setResponses(formData.responses || {});
      setFormName(formData.form?.name || "BRD Form");
      if (formData.session?.status === "completed") setCompleted(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load BRD");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { fetchSession(); }, [fetchSession]);

  const autoSave = useCallback((fieldId: string, value: string) => {
    if (!brdToken || !value?.trim()) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSaving(true);
      try {
        await fetch(`${BRD_API}?token=${brdToken}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: API_KEY },
          body: JSON.stringify({ responses: { [fieldId]: value } }),
        });
      } catch {}
      setSaving(false);
    }, 1500);
  }, [brdToken]);

  const handleChange = (fieldId: string, value: string) => {
    setResponses((prev) => ({ ...prev, [fieldId]: value }));
    autoSave(fieldId, value);
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const res = await fetch(`${BRD_API}?token=${brdToken}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: API_KEY },
        body: JSON.stringify({ responses, complete: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Submission failed");
      setCompleted(true);
      toast.success("BRD form submitted successfully");
      onProgress?.();
    } catch (e: any) {
      toast.error(e.message || "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  const answeredCount = Object.keys(responses).filter((k) => responses[k]?.trim()).length;
  const progress = fields.length > 0 ? Math.round((answeredCount / fields.length) * 100) : 0;
  const canSubmit = fields.filter((f) => f.is_required).every((f) => responses[f.id]?.trim());

  const categories: { name: string; fields: BrdField[] }[] = [];
  const catMap: Record<string, BrdField[]> = {};
  fields.forEach((f) => {
    const cat = f.category || "General";
    if (!catMap[cat]) { catMap[cat] = []; categories.push({ name: cat, fields: catMap[cat] }); }
    catMap[cat].push(f);
  });

  if (notConfigured) {
    return (
      <div className="p-10 text-center">
        <ClipboardList className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
        <p className="text-sm font-semibold text-foreground">No BRD form yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Your onboarding team has not set one up. There is nothing for you to fill in here.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-10 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: BRAND.primary }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-10 max-w-xl mx-auto">
        <div className="border border-destructive/30 bg-destructive-soft rounded-xl p-6 text-center">
          <AlertTriangle className="w-8 h-8 text-destructive-strong mx-auto mb-2" />
          <p className="text-sm font-medium text-destructive-strong">{error}</p>
          <button
            onClick={fetchSession}
            className="mt-3 text-xs font-bold text-white px-4 py-1.5 rounded"
            style={{ background: BRAND.primary }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (completed) {
    return (
      <div className="px-8 py-10 max-w-2xl mx-auto text-center">
        <CheckCircle2 className="w-12 h-12 mx-auto mb-4" style={{ color: BRAND.green }} />
        <h1 className="heading-page text-foreground mb-2">BRD Submitted</h1>
        <p className="text-sm text-muted-foreground">
          Thank you! Your Business Requirements Document has been submitted.
          Your onboarding team will review it and get back to you.
        </p>
      </div>
    );
  }

  return (
    <div className="px-8 py-7 space-y-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="heading-page text-foreground">{formName}</h1>
          <p className="text-sm text-muted-foreground">
            {answeredCount}/{fields.length} answered · {progress}% complete
            {saving && <span className="ml-2 text-xs text-muted-foreground/60">Saving…</span>}
          </p>
        </div>
        <button
          onClick={handleSubmit}
          disabled={submitting || !canSubmit}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-50 transition-opacity"
          style={{ background: BRAND.primary }}
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
          {submitting ? "Submitting…" : "Submit BRD"}
        </button>
      </div>

      <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${progress}%`, background: progress === 100 ? BRAND.green : BRAND.accent }}
        />
      </div>

      {categories.map((cat) => (
        <div key={cat.name}>
          <div className="border border-border rounded-t-lg overflow-hidden">
            <div className="bg-muted/60 px-4 py-2.5 border-b border-border">
              <h2 className="text-sm font-bold text-foreground">{cat.name}</h2>
            </div>
            <table className="w-full text-sm border-collapse">
              <colgroup>
                <col style={{ width: "40%" }} />
                <col style={{ width: "60%" }} />
              </colgroup>
              <tbody>
                {cat.fields.map((field, idx) => {
                  const value = responses[field.id] || "";
                  return (
                    <tr key={field.id} className={idx < cat.fields.length - 1 ? "border-b border-border" : ""}>
                      <td className="px-4 py-2.5 align-top bg-muted/20 border-r border-border font-medium text-foreground">
                        {field.question}
                        {field.is_required && <span className="text-destructive ml-1">*</span>}
                      </td>
                      <td className="px-3 py-1.5 align-middle">
                        {(field.field_type === "text" || field.field_type === "url" || field.field_type === "number" || field.field_type === "date") && (
                          <input
                            type={field.field_type === "url" ? "url" : field.field_type === "number" ? "number" : field.field_type === "date" ? "date" : "text"}
                            value={value}
                            onChange={(e) => handleChange(field.id, e.target.value)}
                            placeholder={field.field_type === "url" ? "https://…" : ""}
                            className="w-full text-sm px-2 py-1.5 bg-transparent border-0 focus:outline-none focus:bg-primary/5 rounded"
                          />
                        )}
                        {(field.field_type === "textarea" || field.field_type === "long_text") && (
                          <textarea
                            value={value}
                            onChange={(e) => handleChange(field.id, e.target.value)}
                            rows={2}
                            className="w-full text-sm px-2 py-1.5 bg-transparent border-0 focus:outline-none focus:bg-primary/5 rounded resize-y"
                          />
                        )}
                        {field.field_type === "select" && (
                          <select
                            value={value}
                            onChange={(e) => handleChange(field.id, e.target.value)}
                            className="w-full text-sm px-2 py-1.5 bg-transparent border-0 focus:outline-none focus:bg-primary/5 rounded"
                          >
                            <option value="">—</option>
                            {(field.options || []).map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        )}
                        {field.field_type === "boolean" && (
                          <div className="flex gap-2 py-0.5">
                            {["Yes", "No"].map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => handleChange(field.id, opt)}
                                className={cn(
                                  "px-3 py-1 rounded text-xs font-medium border transition-colors",
                                  value === opt
                                    ? "border-primary bg-primary/10 text-primary"
                                    : "border-border text-muted-foreground hover:bg-muted",
                                )}
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {fields.length > 0 && (
        <div className="flex justify-end pb-6">
          <button
            onClick={handleSubmit}
            disabled={submitting || !canSubmit}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium text-white disabled:opacity-50 transition-opacity"
            style={{ background: BRAND.primary }}
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            {submitting ? "Submitting…" : "Submit BRD"}
          </button>
        </div>
      )}
    </div>
  );
}

const PORTAL_STATUS_LABEL: Record<string, string> = {
  open: "Open",
  todo: "Open",
  in_progress: "In Progress",
  done: "Done",
  blocked: "Blocked",
  on_hold: "On Hold",
  phase_2: "Phase 2",
};

const PORTAL_STATUS_TONE: Record<string, string> = {
  open: "bg-gray-100 text-gray-600",
  todo: "bg-gray-100 text-gray-600",
  in_progress: "bg-blue-50 text-blue-700",
  done: "bg-green-50 text-green-700",
  blocked: "bg-red-50 text-red-700",
  on_hold: "bg-amber-50 text-amber-700",
  phase_2: "bg-purple-50 text-purple-700",
};

const PORTAL_STATUS_OPTIONS = ["open", "in_progress", "done", "blocked", "on_hold", "phase_2"] as const;

function PortalStatusDropdown({ status, onChangeStatus }: { status: string; onChangeStatus: (s: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const displayStatus = status === "todo" ? "open" : status;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium cursor-pointer hover:opacity-80 transition-all", PORTAL_STATUS_TONE[displayStatus] || PORTAL_STATUS_TONE.open)}
      >
        {PORTAL_STATUS_LABEL[displayStatus] || displayStatus}
        <ChevronDown className="h-3 w-3 opacity-60" />
      </button>
      {open && (
        <div className="absolute z-50 mt-1 left-0 min-w-[130px] rounded-lg border border-border bg-white dark:bg-popover shadow-lg py-1">
          {PORTAL_STATUS_OPTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={(e) => { e.stopPropagation(); onChangeStatus(s === "open" ? "todo" : s); setOpen(false); }}
              className={cn("w-full flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-gray-50 dark:hover:bg-muted transition-colors text-left", (s === displayStatus || (s === "open" && status === "todo")) && "font-semibold")}
            >
              <span className={cn("inline-block w-2 h-2 rounded-full", PORTAL_STATUS_TONE[s])} />
              {PORTAL_STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TaskActionItem({
  task,
  status,
  comments,
  onToggle,
  onStatusChange,
  onComment,
}: {
  task: PortalData["tasks"][0];
  status: string;
  comments: PortalData["task_comments"];
  onToggle: () => void;
  onStatusChange?: (status: string) => void;
  onComment: (text: string) => Promise<any>;
}) {
  const [commentText, setCommentText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showComment, setShowComment] = useState(false);
  const isDone = status === "done";
  const overdue = !isDone && task.due_date ? new Date(task.due_date) < new Date() : false;

  const handleSubmit = async () => {
    if (!commentText.trim()) return;
    setSubmitting(true);
    await onComment(commentText.trim());
    setCommentText("");
    setSubmitting(false);
    setShowComment(false);
  };

  const visibleComments = comments.filter(
    (c) => !c.comment.startsWith("✅ Marked as done") && !c.comment.startsWith("↩️ Reopened by"),
  );
  const hasActivity = visibleComments.length > 0 || showComment;
  const [expanded, setExpanded] = useState(true);

  return (
    <>
      <tr
        className="cursor-pointer"
        onClick={() => hasActivity && setExpanded((v) => !v)}
      >
        {/* Task title */}
        <td className="py-2.5 pr-4 align-top">
          <div className="flex items-start gap-2.5 min-w-0">
            <button
              onClick={(e) => { e.stopPropagation(); onToggle(); }}
              className="flex-shrink-0 mt-0.5 transition-opacity hover:opacity-70 focus:outline-none"
              aria-label={isDone ? "Mark as not done" : "Mark as done"}
            >
              <CheckCircle2
                className="w-4 h-4"
                style={{ color: isDone ? BRAND.green : "#cbd5e1" }}
              />
            </button>
            <div className="min-w-0">
              <p className={cn("text-sm font-medium", isDone && "text-muted-foreground line-through")}>
                {task.title}
              </p>
              {!hasActivity && (
                <button
                  onClick={(e) => { e.stopPropagation(); setShowComment(true); }}
                  className="mt-1 text-xs text-muted-foreground hover:text-primary transition-colors"
                >
                  + Add comment
                </button>
              )}
            </div>
          </div>
        </td>
        {/* Description */}
        <td className="py-2.5 pl-4 pr-4 align-top text-xs text-muted-foreground">
          {task.description || <span className="text-muted-foreground/40">—</span>}
        </td>
        {/* Owner */}
        <td className="py-2.5 pl-4 pr-4 align-top text-xs text-foreground font-medium whitespace-nowrap">
          {task.assigned_to_ext || <span className="text-muted-foreground">—</span>}
        </td>
        {/* Status */}
        <td className="py-2.5 pl-4 pr-4 align-top">
          {onStatusChange ? (
            <PortalStatusDropdown status={status} onChangeStatus={onStatusChange} />
          ) : (
            <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", PORTAL_STATUS_TONE[status] || PORTAL_STATUS_TONE.open)}>
              {PORTAL_STATUS_LABEL[status] || status}
            </span>
          )}
        </td>
        {/* Due date */}
        <td className="py-2.5 align-top text-right text-xs whitespace-nowrap font-semibold">
          {task.due_date ? (
            <span className={overdue ? "text-destructive" : "text-muted-foreground"}>
              {formatDate(task.due_date)}
              {overdue && <span className="ml-1 font-normal text-2xs">(overdue)</span>}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </td>
      </tr>

      {/* Comments + input — full-width row, collapsible */}
      {hasActivity && expanded && (
        <tr>
          <td colSpan={5} className="pb-3 pt-2 pl-7">
            <div className="space-y-1.5">
              {visibleComments.map((c) => {
                const isCustomer = !c.user_id;
                return (
                  <div key={c.id} className={cn("flex gap-2 text-xs rounded-lg px-2.5 py-1.5", isCustomer ? "bg-primary/[0.06]" : "bg-muted/50")}>
                    <span className={cn("font-semibold shrink-0", isCustomer ? "text-primary" : "text-foreground")}>
                      {isCustomer ? `${c.user_name} (you)` : c.user_name}:
                    </span>
                    <span className="text-muted-foreground leading-relaxed">{c.comment}</span>
                  </div>
                );
              })}
              {showComment ? (
                <div className="flex gap-2 items-center mt-1" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="text"
                    className="flex-1 text-xs border border-border rounded-md px-2.5 py-1.5 bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                    placeholder="Add a comment…"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleSubmit()}
                    autoFocus
                  />
                  <button
                    onClick={handleSubmit}
                    disabled={submitting || !commentText.trim()}
                    className="text-xs px-2.5 py-1.5 rounded-md bg-primary text-primary-foreground disabled:opacity-50"
                  >
                    {submitting ? "…" : "Send"}
                  </button>
                  <button
                    onClick={() => setShowComment(false)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={(e) => { e.stopPropagation(); setShowComment(true); }}
                  className="text-xs text-muted-foreground hover:text-primary transition-colors"
                >
                  + Add comment
                </button>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function IntegrationPage({
  data,
  project,
  owner,
  checklist_progress,
  currentStage,
  orgName,
  brdProgress,
  onOpenBrd,
  searchQuery = "",
}: {
  searchQuery?: string;
  data: PortalData;
  project: PortalData["project"];
  owner: PortalData["owner"];
  checklist_progress: PortalData["checklist_progress"];
  currentStage: number;
  orgName: string;
  brdProgress?: PortalData["brd_progress"];
  onOpenBrd?: () => void;
}) {
  const stages = useMemo(() => buildStagesFromChecklist(data.checklist), [data.checklist]);
  const totalStages = stages.length;
  // Field names configured in Settings win over the built-in wording.
  const portalLabel = (key: string, fallback: string) => data.labels?.[key] || fallback;

  return (
    <div className="px-8 py-7 space-y-6">
      <div>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="heading-page text-foreground">{project.merchant_name}</h1>
            {project.brand_url && (
              <p className="text-sm text-muted-foreground mt-0.5">{project.brand_url}</p>
            )}
          </div>
        </div>
        {(owner || project.expected_go_live_date || project.go_live_date) && (
          <div className="mt-3 flex items-center gap-3 flex-wrap">
            {owner && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs font-medium text-foreground">
                <span className="text-muted-foreground">POC</span>
                {owner.name}
              </span>
            )}
            {project.expected_go_live_date && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs font-medium text-foreground">
                <span className="text-muted-foreground">Expected Go-Live</span>
                {formatDate(project.expected_go_live_date)}
              </span>
            )}
          </div>
        )}
        {brdProgress && brdProgress.total > 0 && brdProgress.status !== "completed" && (
          <button
            onClick={onOpenBrd}
            className="mt-4 w-full flex items-center justify-between gap-4 px-4 py-3 rounded-xl border-2 transition-all hover:shadow-md"
            style={{
              background:
                brdProgress.percent === 100 ? `${BRAND.greenLight}` : `${BRAND.amberLight}`,
              borderColor: brdProgress.percent === 100 ? BRAND.green : BRAND.amber,
            }}
          >
            <div className="flex items-center gap-3 text-left">
              <ClipboardList
                className="w-5 h-5 flex-shrink-0"
                style={{ color: brdProgress.percent === 100 ? BRAND.green : BRAND.amber }}
              />
              <div>
                <p
                  className="text-sm font-bold"
                  style={{ color: brdProgress.percent === 100 ? BRAND.green : BRAND.amber }}
                >
                  BRD Form · {brdProgress.percent}% complete
                </p>
                <p className="text-2xs text-muted-foreground">
                  {brdProgress.answered}/{brdProgress.total} answered{" "}
                  {brdProgress.status === "completed" ? "· Submitted" : "· Click to continue"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-32 h-2 bg-white/60 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${brdProgress.percent}%`,
                    background: brdProgress.percent === 100 ? BRAND.green : BRAND.amber,
                  }}
                />
              </div>
              <ChevronRight
                className="w-4 h-4"
                style={{ color: brdProgress.percent === 100 ? BRAND.green : BRAND.amber }}
              />
            </div>
          </button>
        )}
      </div>

      {/* Integration Roadmap */}
      <Card className="p-6">
        <div className="flex items-start justify-between mb-1">
          <div>
            <h2 className="heading-section text-foreground">Integration Roadmap</h2>
            <p className="text-sm text-muted-foreground">
              Stage {currentStage} of {totalStages} — {stages[currentStage - 1]?.label}
            </p>
          </div>
          <div className="text-right">
            <span className="text-3xl font-bold" style={{ color: BRAND.accent }}>
              {checklist_progress.percent}%
            </span>
            <p className="text-xs text-muted-foreground">Complete</p>
          </div>
        </div>
        <div className="h-2 bg-muted rounded-full overflow-hidden mb-6 mt-3">
          <div
            className="h-full rounded-full transition-all duration-700"
            style={{
              width: `${checklist_progress.percent}%`,
              background: `linear-gradient(90deg, ${BRAND.accent}, ${BRAND.primary})`,
            }}
          />
        </div>
        <div className="flex items-start gap-0 overflow-x-auto px-2 pb-2">
          {stages.map((stage, i) => {
            const isDone = data.checklist[i]?.completed;
            const isCurrent = stage.num === currentStage;
            const isFuture = !isDone && !isCurrent;
            return (
              <div
                key={stage.num}
                className="flex min-w-0 flex-1 items-start"
                style={{ minWidth: 72 }}
              >
                <div className="flex flex-col items-center flex-1">
                  <div className="flex items-center w-full">
                    {i > 0 && (
                      <div
                        className="h-0.5 flex-1"
                        style={{ background: isDone ? BRAND.green : darkMode_bg() }}
                      />
                    )}
                    <div
                      className={cn(
                        "w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-sm font-bold transition-all",
                        isFuture && "bg-muted text-muted-foreground border border-border",
                      )}
                      style={
                        isDone
                          ? { background: BRAND.green, color: "white" }
                          : isCurrent
                            ? {
                                background: BRAND.accent,
                                color: "white",
                                boxShadow: `0 0 16px ${BRAND.accent}60`,
                              }
                            : {}
                      }
                    >
                      {isDone ? <CheckCircle2 className="w-4 h-4" /> : stage.num}
                    </div>
                    {i < stages.length - 1 && (
                      <div
                        className="h-0.5 flex-1"
                        style={{
                          background: data.checklist[i + 1]?.completed
                            ? BRAND.green
                            : darkMode_bg(),
                        }}
                      />
                    )}
                  </div>
                  <span
                    className={cn(
                      "mt-1.5 w-full text-center text-2xs leading-tight",
                      isCurrent ? "font-semibold" : "font-medium opacity-60",
                    )}
                    style={{ color: isCurrent ? BRAND.accent : undefined }}
                  >
                    {stage.label.replace(/^\s*\d+\.\s*/, "")}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Full checklist with start + due dates */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="heading-section text-foreground">Checklist</h2>
          <span className="text-xs font-semibold text-muted-foreground">
            {checklist_progress.completed} of {checklist_progress.total} complete
          </span>
        </div>
        <table className="w-full text-sm table-fixed">
          <colgroup>
            <col style={{ width: "40%" }} />
            <col style={{ width: "20%" }} />
            <col style={{ width: "20%" }} />
            <col style={{ width: "20%" }} />
          </colgroup>
          <thead>
            <tr className="border-b border-border">
              <th className="text-left text-xs font-semibold text-muted-foreground pb-3">Task</th>
              <th className="text-left text-xs font-semibold text-muted-foreground pb-3 pl-4 whitespace-nowrap">Waiting on</th>
              <th className="text-right text-xs font-semibold text-muted-foreground pb-3 pl-6 whitespace-nowrap">Start Date</th>
              <th className="text-right text-xs font-semibold text-muted-foreground pb-3 pl-6 whitespace-nowrap">Due Date</th>
            </tr>
          </thead>
          <tbody>
            {data.checklist
              .filter((item) => item.title.toLowerCase().includes(searchQuery.trim().toLowerCase()))
              .map((item, i) => {
                const overdue =
                  !item.completed && item.due_date ? new Date(item.due_date) < new Date() : false;
                const resp = item.current_responsibility;
                const waitingLabel = resp === "merchant" ? "Customer" : resp === "gokwik" ? "Callify" : "—";
                return (
                  <tr key={`${item.title}-${i}`} className="border-b border-border last:border-0 h-14">
                    <td className="pr-4 align-middle">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CheckCircle2
                          className="w-4 h-4 flex-shrink-0"
                          style={{ color: item.completed ? BRAND.green : "#cbd5e1" }}
                        />
                        <span
                          className={cn(
                            "truncate",
                            item.completed ? "text-muted-foreground" : "text-foreground font-medium",
                          )}
                        >
                          {item.title}
                        </span>
                      </div>
                    </td>
                    <td className="pl-4 text-xs whitespace-nowrap align-middle">
                      {resp === "merchant" ? (
                        <span className="font-medium text-amber-600">{waitingLabel}</span>
                      ) : resp === "gokwik" ? (
                        <span className="font-medium text-primary">{waitingLabel}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="pl-6 text-right whitespace-nowrap text-xs text-muted-foreground align-middle">
                      {item.start_date ? formatDate(item.start_date) : "—"}
                    </td>
                    <td className={cn("pl-6 text-right whitespace-nowrap text-xs font-semibold align-middle", overdue ? "text-destructive" : "text-muted-foreground")}>
                      {item.due_date ? formatDate(item.due_date) : "—"}
                      {overdue && <span className="ml-1 font-normal text-2xs">(overdue)</span>}
                    </td>
                  </tr>
                );
              })}
            {data.checklist.length === 0 && (
              <tr>
                <td colSpan={4} className="py-4 text-sm text-muted-foreground">No checklist items yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

    </div>
  );
}

function darkMode_bg() {
  return "#253553";
}

function NoteRow({
  note,
  onEdit,
  onDelete,
}: {
  note: MerchantNote;
  onEdit: (text: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.text);
  const d = new Date(note.timestamp);
  const save = () => {
    const t = draft.trim();
    if (!t) return;
    onEdit(t);
    setEditing(false);
  };
  return (
    <div className="bg-muted/40 border border-border rounded-lg px-3 py-2 group">
      {editing ? (
        <div className="space-y-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full bg-card border border-border rounded-md p-2 text-sm text-foreground resize-y min-h-[60px] focus:outline-none focus:ring-2 focus:ring-ring/30"
            autoFocus
          />
          <div className="flex items-center gap-2">
            <button
              onClick={save}
              className="text-2xs font-bold text-white px-3 py-1 rounded"
              style={{ background: BRAND.primary }}
            >
              Save
            </button>
            <button
              onClick={() => {
                setDraft(note.text);
                setEditing(false);
              }}
              className="text-2xs font-medium text-muted-foreground hover:text-foreground px-2 py-1"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-2">
            <p className="text-sm text-foreground flex-1 whitespace-pre-wrap break-words">
              {note.text}
            </p>
            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
              <button
                onClick={() => setEditing(true)}
                className="p-1 rounded hover:bg-muted text-muted-foreground"
                title="Edit"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                onClick={() => {
                  if (confirm("Delete this note?")) onDelete();
                }}
                className="p-1 rounded hover:bg-destructive-soft text-muted-foreground hover:text-destructive-strong"
                title="Delete"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
          <p className="text-2xs text-muted-foreground mt-1">
            {d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} ·{" "}
            {d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })}
          </p>
        </>
      )}
    </div>
  );
}

function OverviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-semibold text-foreground">{value}</span>
    </div>
  );
}

/* ===================== CREDENTIALS PAGE ===================== */
function CredentialsPage({
  project,
  credentials,
  labels = {},
}: {
  project: PortalData["project"];
  credentials: PortalData["credentials"];
  labels?: Record<string, string>;
}) {
  const [env, setEnv] = useState<"sandbox" | "production">("sandbox");
  const creds = env === "sandbox" ? credentials?.sandbox : credentials?.production;
  const prefix = env === "sandbox" ? "sandbox" : "prod";
  const midLabel = labels[`field_${prefix}_mid`] || "Merchant ID (MID)";
  const appIdLabel = labels[`field_${prefix}_app_id`] || "App ID";
  const appSecretLabel = labels[`field_${prefix}_app_secret`] || "App Secret";
  const baseUrlLabel = labels[`field_${prefix}_base_url`] || "Base URL";
  const configIdLabel = labels[`field_${prefix}_config_id`] || "Config ID (Merchant Validator)";
  return (
    <div className="px-8 py-7 space-y-5">
      <div>
        <h1 className="heading-page text-foreground">My Credentials</h1>
        <p className="text-sm text-muted-foreground">
          Keep your App Secret secure. Do not share it publicly.
        </p>
      </div>

      <div className="flex gap-2">
        {(["sandbox", "production"] as const).map((e) => (
          <button
            key={e}
            onClick={() => setEnv(e)}
            className={cn(
              "px-5 py-2 rounded-lg text-sm font-semibold transition-all capitalize",
              env === e ? "text-white shadow-md" : "bg-muted text-muted-foreground hover:bg-muted",
            )}
            style={env === e ? { background: BRAND.primary } : {}}
          >
            {e}
          </button>
        ))}
      </div>

      <Card className="p-6 space-y-5">
        <h3 className="heading-card text-foreground">
          {env === "sandbox" ? "Sandbox" : "Production"} Credentials
        </h3>
        <CredentialField label={midLabel} value={creds?.mid || project.mid || "NA"} />
        <CredentialField
          label={appIdLabel}
          value={
            creds?.app_id ||
            "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"
          }
          masked
          sensitive={!!creds?.app_id}
        />
        <CredentialField
          label={appSecretLabel}
          value={
            creds?.app_secret ||
            "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"
          }
          masked
          sensitive={!!creds?.app_secret}
        />
        <CredentialField
          label={baseUrlLabel}
          value={creds?.base_url || "NA"}
        />
        <CredentialField
          label={configIdLabel}
          value={
            project.config_id ||
            credentials?.sandbox?.config_id ||
            credentials?.production?.config_id ||
            "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"
          }
          masked
          sensitive={
            !!(
              project.config_id ||
              credentials?.sandbox?.config_id ||
              credentials?.production?.config_id
            )
          }
        />
      </Card>
    </div>
  );
}

function CredentialField({
  label,
  value,
  masked,
  sensitive,
}: {
  label: string;
  value: string;
  masked?: boolean;
  sensitive?: boolean;
}) {
  // `masked` = field can be hidden behind dots. `sensitive` = true when value is real (not the placeholder dots).
  // Default: if masked AND sensitive (real value present), hide it; user clicks eye to reveal.
  // If masked but no real value (placeholder), just show the placeholder with no toggle.
  const hasRealValue = sensitive ?? !value.startsWith("\u2022\u2022\u2022");
  const [visible, setVisible] = useState(false);
  const showToggle = masked && hasRealValue;
  const displayVal =
    showToggle && !visible
      ? "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"
      : value;
  return (
    <div>
      <p className="text-2xs font-bold text-muted-foreground tracking-normal mb-1.5">{label}</p>
      <div className="bg-muted/40 border border-border rounded-lg px-4 py-3 flex items-center justify-between">
        <span className="text-sm text-foreground font-mono">{displayVal}</span>
        <div className="flex items-center gap-2">
          {showToggle && (
            <button
              onClick={() => setVisible(!visible)}
              className="text-muted-foreground hover:text-foreground transition-colors"
              title={visible ? "Hide" : "Reveal"}
            >
              {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          )}
          <CopyButton text={value} />
        </div>
      </div>
    </div>
  );
}

/* ===================== MY ACTIONS PAGE ===================== */
function MyActionsPage({
  data,
  token,
  onUploaded,
  noteText,
  setNoteText,
  savedNotes,
  onSaveNote,
  onEditNote,
  onDeleteNote,
  taskStatuses,
  taskComments,
  onToggleTask,
  onSetTaskStatus,
  onSubmitTaskComment,
  focusedTaskId,
  onFocusCleared,
}: {
  data: PortalData;
  token: string;
  onUploaded: () => void;
  noteText: string;
  setNoteText: (v: string) => void;
  savedNotes: MerchantNote[];
  onSaveNote: () => void;
  onEditNote: (idx: number, text: string) => void;
  onDeleteNote: (idx: number) => void;
  taskStatuses: Record<string, string>;
  taskComments: PortalData["task_comments"];
  onToggleTask: (taskId: string) => void;
  onSetTaskStatus: (taskId: string, status: string) => void;
  onSubmitTaskComment: (taskId: string, comment: string) => Promise<any>;
  focusedTaskId?: string | null;
  onFocusCleared?: () => void;
}) {
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const taskRowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  useEffect(() => {
    if (!focusedTaskId) return;
    const el = taskRowRefs.current[focusedTaskId];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("ring-2", "ring-primary", "ring-offset-1", "rounded");
      const t = setTimeout(() => {
        el.classList.remove("ring-2", "ring-primary", "ring-offset-1", "rounded");
        onFocusCleared?.();
      }, 2000);
      return () => clearTimeout(t);
    }
  }, [focusedTaskId]);

  // Read directly from portal data — same pattern as Documents & Resources
  const customerUploads = (data.uploads || []).filter(
    (u) => u.upload_type === "customer_document" || u.uploaded_by === "merchant",
  );

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("token", token);
      form.append("upload_type", "customer_document");
      const res = await fetch(`${API_URL}/upload`, { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok || json.error) throw new Error(json.error || "Upload failed");
      // Refresh portal data — customerUploads derives from data.uploads, so it updates automatically
      onUploaded();
    } catch (err: any) {
      alert(err.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const docs: {
    icon: React.ReactNode;
    title: string;
    desc: string;
    badge: string;
    link?: string | null;
    onClick?: () => void;
    badgeColor?: string;
  }[] = [];

  if (data.project.brd_link) {
    docs.push({ icon: <FileText className="w-5 h-5" style={{ color: BRAND.primary }} />, title: "BRD Document", desc: "Business Requirements Document", badge: "Available", link: data.project.brd_link });
  }
  if (data.project.sow_link) {
    docs.push({ icon: <BookOpen className="w-5 h-5" style={{ color: BRAND.primary }} />, title: "SOW / Merchant Playbook", desc: "Statement of Work & Integration Playbook", badge: "Available", link: data.project.sow_link });
  }
  if (data.project.mint_checklist_link) {
    docs.push({ icon: <ListChecks className="w-5 h-5" style={{ color: BRAND.primary }} />, title: "Onboarding Checklist", desc: "Pre-integration checklist for your onboarding", badge: "Available", link: data.project.mint_checklist_link });
  }
  if (data.project.integration_checklist_link) {
    docs.push({ icon: <ListChecks className="w-5 h-5" style={{ color: BRAND.primary }} />, title: "Integration Checklist", desc: "Technical checklist for your integration", badge: "Available", link: data.project.integration_checklist_link });
  }
  if (data.project.jira_link) {
    docs.push({ icon: <ExternalLink className="w-5 h-5" style={{ color: BRAND.primary }} />, title: "Project Tracker", desc: "Live ticket board for this integration", badge: "Available", link: data.project.jira_link });
  }

  return (
    <div className="px-8 py-7 space-y-6">
      <div>
        <h1 className="heading-page text-foreground">My Actions</h1>
        <p className="text-sm text-muted-foreground">Your tasks, messages, and documents in one place.</p>
      </div>

      <div className="flex gap-6 items-start">
        {/* LEFT — Action Items, Documents & Resources, Your Documents */}
        <div className="flex-[65] min-w-0 space-y-6">

          {/* Your Action Items */}
          {data.tasks && data.tasks.length > 0 && (
            <Card className="p-6">
              <h2 className="heading-section text-foreground mb-4">Your Action Items</h2>
              <div className="max-h-[400px] overflow-y-auto">
                <table className="w-full text-sm table-fixed">
                  <colgroup>
                    <col style={{ width: "28%" }} />
                    <col className="w-auto" />
                    <col style={{ width: "8rem" }} />
                    <col style={{ width: "7rem" }} />
                    <col style={{ width: "7.5rem" }} />
                  </colgroup>
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left text-xs font-semibold text-muted-foreground pb-2.5">Task</th>
                      <th className="text-left text-xs font-semibold text-muted-foreground pb-2.5 pl-4">Description</th>
                      <th className="text-left text-xs font-semibold text-muted-foreground pb-2.5 pl-4">Owner</th>
                      <th className="text-left text-xs font-semibold text-muted-foreground pb-2.5 pl-4">Status</th>
                      <th className="text-right text-xs font-semibold text-muted-foreground pb-2.5 whitespace-nowrap">Due Date</th>
                    </tr>
                  </thead>
                  {data.tasks.map((task) => (
                    <tbody
                      key={task.id}
                      className="divide-y divide-border"
                      ref={(el) => {
                        taskRowRefs.current[task.id] = el?.querySelector("tr") ?? null;
                      }}
                    >
                      <TaskActionItem
                        task={task}
                        status={taskStatuses[task.id] ?? task.status}
                        comments={taskComments.filter((c) => c.checklist_task_id === task.id)}
                        onToggle={() => onToggleTask(task.id)}
                        onStatusChange={(s) => onSetTaskStatus(task.id, s)}
                        onComment={(text) => onSubmitTaskComment(task.id, text)}
                      />
                    </tbody>
                  ))}
                </table>
              </div>
            </Card>
          )}

          {/* Documents & Resources */}
          {docs.length > 0 && (
            <div>
              <h2 className="text-base font-semibold text-foreground mb-3">Documents & Resources</h2>
              <div className="space-y-3">
                {docs.map((doc, i) => {
                  const inner = (
                    <Card className="p-5 flex items-center gap-4 hover:border-primary/40 transition-colors cursor-pointer">
                      <div className="w-10 h-10 rounded-lg bg-muted/40 flex items-center justify-center flex-shrink-0">
                        {doc.icon}
                      </div>
                      <div className="flex-1">
                        <p className="text-sm font-bold text-foreground">{doc.title}</p>
                        <p className="text-xs text-muted-foreground">{doc.desc}</p>
                      </div>
                      <span
                        className={cn(
                          "text-2xs font-bold px-2.5 py-1 rounded",
                          doc.badgeColor === "blue"
                            ? "bg-info-soft text-info-strong"
                            : "bg-success-soft text-success-strong",
                        )}
                      >
                        {doc.badge}
                      </span>
                      <ExternalLink className="w-4 h-4 text-muted-foreground" />
                    </Card>
                  );
                  return (
                    <a key={i} href={doc.link || "#"} target="_blank" rel="noopener noreferrer" className="block">
                      {inner}
                    </a>
                  );
                })}
              </div>
            </div>
          )}

          {/* Your Documents */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">Your Documents</h2>
                <p className="text-xs text-muted-foreground mt-0.5">Upload documents you'd like to share with the team.</p>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white transition-opacity disabled:opacity-60"
                style={{ background: BRAND.primary }}
              >
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {uploading ? "Uploading…" : "Upload document"}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) { handleFileUpload(f); e.target.value = ""; }
                }}
              />
            </div>

            {customerUploads.length > 0 ? (
              <div className="space-y-3">
                {customerUploads.map((u) => (
                  <a key={u.id} href={u.file_url || "#"} target="_blank" rel="noopener noreferrer" className="block">
                    <Card className="p-4 flex items-center gap-4 hover:border-primary/40 transition-colors cursor-pointer">
                      <div className="w-9 h-9 rounded-lg bg-muted/40 flex items-center justify-center flex-shrink-0">
                        <FileText className="w-4 h-4 text-muted-foreground" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{u.file_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(u.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                        </p>
                      </div>
                      <ExternalLink className="w-4 h-4 text-muted-foreground" />
                    </Card>
                  </a>
                ))}
              </div>
            ) : (
              <Card className="p-6 text-center">
                <Upload className="w-6 h-6 text-muted-foreground/40 mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">No documents uploaded yet</p>
              </Card>
            )}
          </div>
        </div>

        {/* RIGHT — Message, Notes & Updates */}
        <div className="flex-[35] min-w-0">
          <Card className="p-5 sticky top-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="heading-card text-foreground">Message, Notes & Updates</h3>
              <button
                onClick={onSaveNote}
                disabled={!noteText.trim()}
                className="text-xs font-bold text-white px-4 py-1.5 rounded transition-colors disabled:opacity-40"
                style={{ background: BRAND.primary }}
              >
                Save
              </button>
            </div>
            <textarea
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Add a note for your SE..."
              className="w-full bg-muted/40 border border-border rounded-lg p-3 text-sm text-foreground placeholder:text-muted-foreground resize-y min-h-[100px] focus:outline-none focus:ring-2 focus:ring-ring/30"
            />
            {savedNotes.length > 0 && (
              <div className="mt-4 space-y-2 max-h-[480px] overflow-y-auto">
                {savedNotes.map((note, i) => (
                  <NoteRow
                    key={i}
                    note={note}
                    onEdit={(text) => onEditNote(i, text)}
                    onDelete={() => onDeleteNote(i)}
                  />
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

/* ===================== TASKS PAGE ===================== */
function TasksPage({
  data,
  token,
  taskStatuses,
  taskComments,
  onToggleTask,
  onSetTaskStatus,
  onSubmitTaskComment,
  focusedTaskId,
  onFocusCleared,
  onTaskCreated,
  merchantEmail,
}: {
  data: PortalData;
  token: string;
  taskStatuses: Record<string, string>;
  taskComments: PortalData["task_comments"];
  onToggleTask: (taskId: string) => void;
  onSetTaskStatus: (taskId: string, status: string) => void;
  onSubmitTaskComment: (taskId: string, comment: string) => Promise<any>;
  focusedTaskId?: string | null;
  onFocusCleared?: () => void;
  onTaskCreated: () => void;
  merchantEmail: string | null;
}) {
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [creating, setCreating] = useState(false);
  const taskRowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  useEffect(() => {
    if (!focusedTaskId) return;
    const el = taskRowRefs.current[focusedTaskId];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("ring-2", "ring-primary", "ring-offset-1", "rounded");
      const t = setTimeout(() => {
        el.classList.remove("ring-2", "ring-primary", "ring-offset-1", "rounded");
        onFocusCleared?.();
      }, 2000);
      return () => clearTimeout(t);
    }
  }, [focusedTaskId]);

  const handleCreate = async () => {
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const res = await fetch(API_URL, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          action: "create_task",
          customer_name: merchantEmail || "Customer",
          title: newTitle.trim(),
          description: newDesc.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || json.error) throw new Error(json.error || "Failed to create task");
      toast.success("Task created");
      setNewTitle("");
      setNewDesc("");
      setShowCreate(false);
      onTaskCreated();
    } catch (err: any) {
      toast.error(err.message || "Failed to create task");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="px-8 py-7 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="heading-page text-foreground">Tasks</h1>
          <p className="text-sm text-muted-foreground">Track and manage your action items.</p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white transition-opacity"
          style={{ background: BRAND.primary }}
        >
          <Plus className="w-4 h-4" /> New Task
        </button>
      </div>

      {showCreate && (
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Create a Task</h3>
          <input
            type="text"
            placeholder="Task title *"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-ring/30"
            autoFocus
          />
          <textarea
            placeholder="Description (optional)"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            rows={2}
            className="w-full text-sm border border-border rounded-lg px-3 py-2 bg-background focus:outline-none focus:ring-2 focus:ring-ring/30 resize-y"
          />
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => { setShowCreate(false); setNewTitle(""); setNewDesc(""); }}
              className="text-sm px-4 py-1.5 rounded-lg border border-border text-muted-foreground hover:bg-muted"
            >
              Cancel
            </button>
            <button
              onClick={handleCreate}
              disabled={creating || !newTitle.trim()}
              className="text-sm px-4 py-1.5 rounded-lg text-white disabled:opacity-50"
              style={{ background: BRAND.primary }}
            >
              {creating ? "Creating…" : "Create"}
            </button>
          </div>
        </Card>
      )}

      {data.tasks && data.tasks.length > 0 ? (
        <Card className="p-6">
          <div className="max-h-[600px] overflow-y-auto">
            <table className="w-full text-sm table-fixed">
              <colgroup>
                <col style={{ width: "28%" }} />
                <col className="w-auto" />
                <col style={{ width: "8rem" }} />
                <col style={{ width: "7rem" }} />
                <col style={{ width: "7.5rem" }} />
              </colgroup>
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left text-xs font-semibold text-muted-foreground pb-2.5">Task</th>
                  <th className="text-left text-xs font-semibold text-muted-foreground pb-2.5 pl-4">Description</th>
                  <th className="text-left text-xs font-semibold text-muted-foreground pb-2.5 pl-4">Owner</th>
                  <th className="text-left text-xs font-semibold text-muted-foreground pb-2.5 pl-4">Status</th>
                  <th className="text-right text-xs font-semibold text-muted-foreground pb-2.5 whitespace-nowrap">Due Date</th>
                </tr>
              </thead>
              {data.tasks.map((task) => (
                <tbody
                  key={task.id}
                  className="divide-y divide-border"
                  ref={(el) => {
                    taskRowRefs.current[task.id] = el?.querySelector("tr") ?? null;
                  }}
                >
                  <TaskActionItem
                    task={task}
                    status={taskStatuses[task.id] ?? task.status}
                    comments={taskComments.filter((c) => c.checklist_task_id === task.id)}
                    onToggle={() => onToggleTask(task.id)}
                    onStatusChange={(s) => onSetTaskStatus(task.id, s)}
                    onComment={(text) => onSubmitTaskComment(task.id, text)}
                  />
                </tbody>
              ))}
            </table>
          </div>
        </Card>
      ) : (
        <Card className="p-10 text-center">
          <ListTodo className="w-8 h-8 text-muted-foreground/30 mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">No tasks yet. Create one to get started.</p>
        </Card>
      )}
    </div>
  );
}

/* ===================== CHAT PAGE ===================== */
function ChatPage({
  data,
  token,
  owner,
  merchantEmail,
  onMessageSent,
}: {
  data: PortalData;
  token: string;
  owner: { name: string; email: string; team: string } | null;
  merchantEmail: string | null;
  onMessageSent: () => void;
}) {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState(data.chat_messages || []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const fresh = data.chat_messages || [];
    setMessages((prev) => {
      if (prev.length === fresh.length && prev.every((m, i) => m.id === fresh[i]?.id)) return prev;
      return fresh;
    });
  }, [data.chat_messages]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`${API_URL}?token=${encodeURIComponent(token)}`);
        if (!res.ok) return;
        const fresh = await res.json();
        if (fresh.chat_messages) setMessages(fresh.chat_messages);
      } catch {}
    }, 10000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [token]);

  const handleSend = async () => {
    if (!message.trim()) return;
    setSending(true);
    try {
      const res = await fetch(`${API_URL}/note`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, email: merchantEmail, note: message.trim() }),
      });
      const json = await res.json();
      if (!res.ok || json.error) throw new Error(json.error || "Failed to send");
      setMessage("");
      setMessages((prev) => [
        ...prev,
        {
          id: `temp-${Date.now()}`,
          author_name: merchantEmail || "You",
          author_type: "merchant",
          content: message.trim(),
          created_at: new Date().toISOString(),
        },
      ]);
      onMessageSent();
    } catch (err: any) {
      toast.error(err.message || "Failed to send message");
    } finally {
      setSending(false);
    }
  };

  const pocName = owner?.name || "your onboarding manager";

  return (
    <div className="px-8 py-7 flex flex-col" style={{ height: "calc(100vh - 2rem)" }}>
      <div className="mb-4">
        <h1 className="heading-page text-foreground">Chat with {pocName}</h1>
        <p className="text-sm text-muted-foreground">Send messages to your onboarding team. They'll be notified by email.</p>
      </div>

      <Card className="flex-1 flex flex-col min-h-0 overflow-hidden">
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-3">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
              <MessageSquare className="w-10 h-10 mb-3 opacity-30" />
              <p className="text-sm">No messages yet. Start the conversation!</p>
            </div>
          ) : (
            messages.map((msg) => {
              const isMerchant = msg.author_type === "merchant";
              return (
                <div key={msg.id} className={cn("flex", isMerchant ? "justify-end" : "justify-start")}>
                  <div
                    className={cn(
                      "max-w-[70%] rounded-xl px-4 py-2.5 text-sm",
                      isMerchant
                        ? "bg-primary text-primary-foreground rounded-br-sm"
                        : "bg-muted rounded-bl-sm",
                    )}
                  >
                    {!isMerchant && (
                      <p className="text-xs font-semibold mb-1 opacity-70">{msg.author_name}</p>
                    )}
                    <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                    <p className={cn("text-2xs mt-1", isMerchant ? "text-primary-foreground/60" : "text-muted-foreground")}>
                      {timeAgo(msg.created_at)}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="border-t border-border p-4 flex gap-3 items-end">
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
            }}
            placeholder="Type a message…"
            rows={1}
            className="flex-1 text-sm border border-border rounded-lg px-3 py-2.5 bg-background focus:outline-none focus:ring-2 focus:ring-ring/30 resize-none"
          />
          <button
            onClick={handleSend}
            disabled={sending || !message.trim()}
            className="flex items-center justify-center w-10 h-10 rounded-lg text-white disabled:opacity-50 transition-opacity"
            style={{ background: BRAND.primary }}
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
      </Card>
    </div>
  );
}

/* ===================== DOCUMENTS PAGE ===================== */
function DocumentsPage({
  data,
  token,
  onUploaded,
}: {
  data: PortalData;
  token: string;
  onUploaded: () => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [docFilter, setDocFilter] = useState<"all" | "team" | "mine">("all");
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const teamDocs: { icon: React.ReactNode; title: string; desc: string; link?: string | null }[] = [];
  if (data.project.brd_link) {
    teamDocs.push({ icon: <FileText className="w-5 h-5" style={{ color: BRAND.primary }} />, title: "BRD Document", desc: "Business Requirements Document", link: data.project.brd_link });
  }
  if (data.project.sow_link) {
    teamDocs.push({ icon: <BookOpen className="w-5 h-5" style={{ color: BRAND.primary }} />, title: "SOW / Merchant Playbook", desc: "Statement of Work & Integration Playbook", link: data.project.sow_link });
  }
  if (data.project.mint_checklist_link) {
    teamDocs.push({ icon: <ListChecks className="w-5 h-5" style={{ color: BRAND.primary }} />, title: "Onboarding Checklist", desc: "Pre-integration checklist for your onboarding", link: data.project.mint_checklist_link });
  }
  if (data.project.integration_checklist_link) {
    teamDocs.push({ icon: <ListChecks className="w-5 h-5" style={{ color: BRAND.primary }} />, title: "Integration Checklist", desc: "Technical checklist for your integration", link: data.project.integration_checklist_link });
  }
  if (data.project.jira_link) {
    teamDocs.push({ icon: <ExternalLink className="w-5 h-5" style={{ color: BRAND.primary }} />, title: "Project Tracker", desc: "Live ticket board for this integration", link: data.project.jira_link });
  }

  const teamUploads = (data.uploads || []).filter(
    (u) => u.upload_type !== "customer_document" && u.uploaded_by !== "merchant",
  );
  const customerUploads = (data.uploads || []).filter(
    (u) => u.upload_type === "customer_document" || u.uploaded_by === "merchant",
  );

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("token", token);
      form.append("upload_type", "customer_document");
      const res = await fetch(`${API_URL}/upload`, { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok || json.error) throw new Error(json.error || "Upload failed");
      toast.success("Document uploaded");
      onUploaded();
    } catch (err: any) {
      toast.error(err.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFileUpload(file);
  };

  return (
    <div
      className="px-8 py-7 space-y-6"
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <div className="flex items-center justify-between">
        <div>
          <h1 className="heading-page text-foreground">Documents</h1>
          <p className="text-sm text-muted-foreground">Shared documents and resources for your integration.</p>
        </div>
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white transition-opacity disabled:opacity-60"
          style={{ background: BRAND.primary }}
        >
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          {uploading ? "Uploading…" : "Upload Document"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) { handleFileUpload(f); e.target.value = ""; }
          }}
        />
      </div>

      {/* Drag-and-drop overlay */}
      {dragging && (
        <div className="border-2 border-dashed border-primary/40 rounded-xl p-8 text-center bg-primary/5 transition-colors">
          <Upload className="w-8 h-8 text-primary/60 mx-auto mb-2" />
          <p className="text-sm font-medium text-primary">Drop file here to upload</p>
        </div>
      )}

      {/* Filter segments */}
      <div className="flex gap-1 p-1 rounded-lg bg-muted/50 w-fit">
        {([["all", "All"], ["team", "From us"], ["mine", "From you"]] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setDocFilter(key)}
            className={cn(
              "px-3 py-1.5 rounded-md text-xs font-medium transition-colors",
              docFilter === key
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Team Documents & Resources */}
      {(docFilter === "all" || docFilter === "team") && (teamDocs.length > 0 || teamUploads.length > 0) && (
        <div>
          <h2 className="text-base font-semibold text-foreground mb-3">From Your Onboarding Team</h2>
          <div className="space-y-3">
            {teamDocs.map((doc, i) => (
              <a key={`doc-${i}`} href={doc.link || "#"} target="_blank" rel="noopener noreferrer" className="block">
                <Card className="p-5 flex items-center gap-4 hover:border-primary/40 transition-colors cursor-pointer">
                  <div className="w-10 h-10 rounded-lg bg-muted/40 flex items-center justify-center flex-shrink-0">
                    {doc.icon}
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-foreground">{doc.title}</p>
                    <p className="text-xs text-muted-foreground">{doc.desc}</p>
                  </div>
                  <span className="text-2xs font-bold px-2.5 py-1 rounded bg-success-soft text-success-strong">Available</span>
                  <ExternalLink className="w-4 h-4 text-muted-foreground" />
                </Card>
              </a>
            ))}
            {teamUploads.map((u) => (
              <a key={u.id} href={u.file_url || "#"} target="_blank" rel="noopener noreferrer" className="block">
                <Card className="p-4 flex items-center gap-4 hover:border-primary/40 transition-colors cursor-pointer">
                  <div className="w-9 h-9 rounded-lg bg-muted/40 flex items-center justify-center flex-shrink-0">
                    <FileText className="w-4 h-4 text-muted-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{u.file_name}</p>
                    <p className="text-xs text-muted-foreground">
                      Uploaded by team · {new Date(u.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                    </p>
                  </div>
                  <ExternalLink className="w-4 h-4 text-muted-foreground" />
                </Card>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Your Documents */}
      {(docFilter === "all" || docFilter === "mine") && <div>
        <h2 className="text-base font-semibold text-foreground mb-3">Your Documents</h2>
        {customerUploads.length > 0 ? (
          <div className="space-y-3">
            {customerUploads.map((u) => (
              <a key={u.id} href={u.file_url || "#"} target="_blank" rel="noopener noreferrer" className="block">
                <Card className="p-4 flex items-center gap-4 hover:border-primary/40 transition-colors cursor-pointer">
                  <div className="w-9 h-9 rounded-lg bg-muted/40 flex items-center justify-center flex-shrink-0">
                    <FileText className="w-4 h-4 text-muted-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{u.file_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(u.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                    </p>
                  </div>
                  <ExternalLink className="w-4 h-4 text-muted-foreground" />
                </Card>
              </a>
            ))}
          </div>
        ) : (
          <Card className="p-6 text-center">
            <Upload className="w-6 h-6 text-muted-foreground/40 mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">No documents uploaded yet. Use the button above to share files with your team.</p>
          </Card>
        )}
      </div>}
    </div>
  );
}

/* ===================== DOCUMENT SIGN OFF PAGE ===================== */
function SowPage({
  data,
  token,
  onUploaded,
  merchantEmail,
}: {
  data: PortalData;
  token: string;
  onUploaded: () => void;
  merchantEmail: string | null;
}) {
  const [uploading, setUploading] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signerName, setSignerName] = useState("");
  const [signerEmail, setSignerEmail] = useState(merchantEmail || "");
  const [signedDocIds, setSignedDocIds] = useState<Set<string>>(new Set());
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewName, setPreviewName] = useState<string>("Document");
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [changeRequest, setChangeRequest] = useState("");
  const [askingChange, setAskingChange] = useState(false);
  const [showChangeForm, setShowChangeForm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allUploads = data.uploads || [];
  const sowLink = data.project.sow_link;

  const signLogs = (data.recent_activity || []).filter(
    (a) => a.category === "portal" && (a.action_type === "document_sign_off" || a.description?.toLowerCase().includes("sign")),
  );

  const getDocSignLog = (docId: string) =>
    signLogs.find((a) => (a.metadata as any)?.document_id === docId);

  const isDocSigned = (docId: string) =>
    signedDocIds.has(docId) || !!getDocSignLog(docId);

  const openPreview = (url: string | null, name: string, docId: string) => {
    setPreviewUrl(url);
    setPreviewName(name);
    setActiveDocId(docId);
  };

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("token", token);
      form.append("upload_type", "customer_document");
      const res = await fetch(`${API_URL}/upload`, { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok || json.error) throw new Error(json.error || "Upload failed");
      toast.success("Document uploaded");
      onUploaded();
    } catch (err: any) {
      toast.error(err.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleSign = async (docId: string, docName: string) => {
    if (!signerName.trim()) { toast.error("Please enter your name"); return; }
    setSigning(true);
    try {
      const res = await fetch(`${API_URL}/sow-sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          signer_name: signerName.trim(),
          signer_email: signerEmail.trim() || undefined,
          document_id: docId,
          document_name: docName,
        }),
      });
      const json = await res.json();
      if (!res.ok || json.error) throw new Error(json.error || "Sign-off failed");
      toast.success(`${docName} signed off successfully`);
      setSignedDocIds((prev) => new Set(prev).add(docId));
      onUploaded();
    } catch (err: any) {
      toast.error(err.message || "Sign-off failed");
    } finally {
      setSigning(false);
    }
  };

  const handleAskForChange = async () => {
    if (!changeRequest.trim()) { toast.error("Please describe the change you need"); return; }
    setAskingChange(true);
    try {
      const res = await fetch(`${API_URL}/add-note`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          note: `[Change Request — ${previewName}] ${changeRequest.trim()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok || json.error) throw new Error(json.error || "Failed to submit");
      toast.success("Change request submitted — your team has been notified");
      setChangeRequest("");
      setShowChangeForm(false);
      onUploaded();
    } catch (err: any) {
      toast.error(err.message || "Failed to submit change request");
    } finally {
      setAskingChange(false);
    }
  };

  const downloadCertificate = (docId: string, docName: string) => {
    const log = getDocSignLog(docId);
    const certSignerName = log?.user_name || signerName;
    const certDate = log
      ? new Date(log.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
      : new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    const certEmail = (log?.metadata as any)?.signer_email || signerEmail || merchantEmail || "—";
    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Document Sign-Off Certificate</title>
<style>
  body { font-family: 'Segoe UI', system-ui, sans-serif; max-width: 700px; margin: 60px auto; padding: 40px; color: #1a1a1a; }
  .header { text-align: center; border-bottom: 3px solid #0074F8; padding-bottom: 20px; margin-bottom: 30px; }
  .header h1 { font-size: 22px; color: #0074F8; margin: 0 0 4px; }
  .header p { font-size: 13px; color: #666; margin: 0; }
  .field { margin-bottom: 16px; }
  .field .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #888; margin-bottom: 2px; }
  .field .value { font-size: 15px; font-weight: 600; }
  .signature-box { margin-top: 40px; padding: 24px; border: 1px solid #ddd; border-radius: 8px; background: #fafafa; }
  .sig-name { font-size: 24px; font-family: 'Georgia', serif; font-style: italic; color: #1a1a1a; margin-bottom: 4px; }
  .footer { margin-top: 40px; text-align: center; font-size: 11px; color: #aaa; }
</style>
</head><body>
  <div class="header">
    <h1>Document Sign-Off Certificate</h1>
    <p>Digital acknowledgement record</p>
  </div>
  <div class="field"><div class="label">Document</div><div class="value">${docName}</div></div>
  <div class="field"><div class="label">Project</div><div class="value">${data.project.merchant_name}</div></div>
  <div class="field"><div class="label">MID</div><div class="value">${data.project.mid || "—"}</div></div>
  <div class="field"><div class="label">Signed By</div><div class="value">${certSignerName}</div></div>
  <div class="field"><div class="label">Email</div><div class="value">${certEmail}</div></div>
  <div class="field"><div class="label">Date</div><div class="value">${certDate}</div></div>
  <div class="signature-box">
    <div class="label" style="font-size:11px;text-transform:uppercase;letter-spacing:0.5px;color:#888;margin-bottom:8px;">Digital Signature</div>
    <div class="sig-name">${certSignerName}</div>
    <div style="font-size:12px;color:#666;">Electronically signed via Customer Portal</div>
  </div>
  <div class="footer">This certificate was generated upon digital sign-off via the customer portal.</div>
</body></html>`;
    const blob = new Blob([html], { type: "text/html" });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = `SignOff-${docName.replace(/\s+/g, "-")}-${data.project.merchant_name.replace(/\s+/g, "-")}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(blobUrl);
  };

  const uploadTypeLabel = (t: string) => {
    switch (t) {
      case "sow": return "SOW";
      case "customer_document": return "Document";
      case "postman_collection": return "Postman";
      case "api_screenshot": return "API Screenshot";
      default: return t;
    }
  };

  const allDocs: { id: string; name: string; url: string | null; type: string; date: string }[] = [];
  if (sowLink) allDocs.push({ id: "sow_link", name: "SOW / Merchant Playbook", url: sowLink, type: "sow", date: "" });
  for (const u of allUploads) allDocs.push({ id: u.id, name: u.file_name, url: u.file_url, type: u.upload_type, date: u.created_at });
  const unsignedDocs = allDocs.filter((d) => !isDocSigned(d.id));
  const signedDocs = allDocs.filter((d) => isDocSigned(d.id));
  const signedCount = signedDocs.length;
  const totalDocs = allDocs.length;

  const selectedDoc = activeDocId ? allDocs.find((d) => d.id === activeDocId) : unsignedDocs[0] || allDocs[0];
  useEffect(() => {
    if (!activeDocId && selectedDoc) {
      setActiveDocId(selectedDoc.id);
      setPreviewUrl(selectedDoc.url);
      setPreviewName(selectedDoc.name);
    }
  }, [activeDocId, selectedDoc]);

  const [agreed, setAgreed] = useState(false);

  const DocListItem = ({ doc }: { doc: typeof allDocs[0] }) => {
    const signed = isDocSigned(doc.id);
    const active = activeDocId === doc.id;
    const signLog = getDocSignLog(doc.id);
    return (
      <button
        type="button"
        onClick={() => openPreview(doc.url, doc.name, doc.id)}
        className={cn(
          "w-full text-left px-4 py-3 transition-colors",
          active ? "bg-primary/[0.06] border-l-2 border-primary" : "hover:bg-muted/30 border-l-2 border-transparent",
        )}
      >
        <p className="text-sm font-medium text-foreground truncate">{doc.name}</p>
        <p className="text-xs text-muted-foreground mt-0.5">
          {signed
            ? `Signed ${signLog ? new Date(signLog.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""}`
            : doc.date
              ? `${uploadTypeLabel(doc.type)} · ${new Date(doc.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`
              : "Shared by your onboarding team"}
        </p>
      </button>
    );
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-8 py-5 border-b border-border shrink-0">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="heading-page text-foreground">Document Sign Off</h1>
            <p className="text-sm text-muted-foreground">
              {totalDocs > 0
                ? `${signedCount} of ${totalDocs} document${totalDocs !== 1 ? "s" : ""} signed`
                : "View, upload, and sign off on documents shared by your team."}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium border border-border text-foreground hover:bg-muted transition-colors disabled:opacity-60"
            >
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {uploading ? "Uploading…" : "Upload Document"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".pdf,.doc,.docx,.xlsx,.xls,.png,.jpg,.jpeg"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) { handleUpload(f); e.target.value = ""; }
              }}
            />
          </div>
        </div>
      </div>

      {/* Split layout: sidebar + viewer */}
      {allDocs.length === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <FilePen className="w-10 h-10 text-muted-foreground/30 mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">No documents yet.</p>
            <p className="text-xs text-muted-foreground mt-1">Upload a document or ask your onboarding team to share one.</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 min-h-0">
          {/* Left sidebar — document list */}
          <nav className="w-72 shrink-0 border-r border-border overflow-y-auto bg-card">
            {unsignedDocs.length > 0 && (
              <div>
                <h2 className="px-4 pt-4 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider">To sign</h2>
                <div className="divide-y divide-border/50">
                  {unsignedDocs.map((d) => <DocListItem key={d.id} doc={d} />)}
                </div>
              </div>
            )}
            {signedDocs.length > 0 && (
              <div>
                <h2 className="px-4 pt-4 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Signed</h2>
                <div className="divide-y divide-border/50">
                  {signedDocs.map((d) => <DocListItem key={d.id} doc={d} />)}
                </div>
              </div>
            )}
          </nav>

          {/* Right — document viewer + sign form */}
          {selectedDoc && (
            <div className="flex-1 flex flex-col min-w-0">
              {/* Viewer header */}
              <div className="flex items-center justify-between px-5 py-2.5 border-b border-border bg-muted/20 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span className="text-sm font-medium text-foreground truncate">{previewName}</span>
                  {isDocSigned(selectedDoc.id) && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-2xs font-medium bg-success-soft text-success-strong">
                      <CheckCircle2 className="w-3 h-3" /> Signed
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  {previewUrl && (
                    <a
                      href={previewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium border border-border text-muted-foreground hover:bg-muted transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </a>
                  )}
                </div>
              </div>

              {/* Document iframe */}
              <div className="flex-1 min-h-0 bg-muted/10">
                {previewUrl ? (
                  <iframe
                    src={previewUrl}
                    title="Document Preview"
                    className="w-full h-full border-0"
                  />
                ) : (
                  <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
                    No preview available for this document.
                  </div>
                )}
              </div>

              {/* Sign form at bottom */}
              <div className="shrink-0 border-t border-border bg-card px-5 py-4">
                {isDocSigned(selectedDoc.id) ? (
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-success-strong" />
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-success-strong">Signed Off</p>
                      <p className="text-xs text-success-strong/70">
                        {(() => {
                          const log = getDocSignLog(selectedDoc.id);
                          return log
                            ? `Signed by ${log.user_name} · ${new Date(log.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`
                            : "Signed off successfully";
                        })()}
                      </p>
                    </div>
                    <button
                      onClick={() => downloadCertificate(selectedDoc.id, previewName)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium border border-success-strong/30 text-success-strong hover:bg-success-soft/60 transition-colors"
                    >
                      <Download className="w-4 h-4" /> Download Certificate
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Agreement checkbox */}
                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={agreed}
                        onChange={(e) => setAgreed(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary/30"
                      />
                      <span className="text-sm text-foreground">
                        I've read <span className="font-medium">{previewName}</span> and I agree with it
                      </span>
                    </label>
                    {/* Name input + buttons */}
                    <div className="flex items-center gap-3">
                      <div className="flex-1">
                        <label className="text-2xs text-muted-foreground">Type your full name to sign</label>
                        <input
                          type="text"
                          value={signerName}
                          onChange={(e) => setSignerName(e.target.value)}
                          placeholder="Your full name"
                          className="w-full text-sm border border-border rounded-md px-3 py-1.5 bg-background focus:outline-none focus:ring-2 focus:ring-ring/30 mt-0.5"
                        />
                      </div>
                      <div className="flex gap-2 pt-3.5">
                        <button
                          onClick={() => {
                            if (!agreed) { toast.error("Please confirm you've read the document"); return; }
                            handleSign(selectedDoc.id, previewName);
                          }}
                          disabled={signing || !signerName.trim() || !agreed}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium text-white disabled:opacity-50 transition-opacity"
                          style={{ background: BRAND.primary }}
                        >
                          {signing ? <Loader2 className="w-4 h-4 animate-spin" /> : <PenLine className="w-4 h-4" />}
                          {signing ? "Signing…" : "Sign document"}
                        </button>
                        <button
                          onClick={() => setShowChangeForm(!showChangeForm)}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                        >
                          Ask for a change
                        </button>
                      </div>
                    </div>
                    <p className="text-2xs text-muted-foreground">
                      We record your name, {signerEmail || merchantEmail || "your email"} and today's date.
                    </p>
                    {showChangeForm && (
                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          value={changeRequest}
                          onChange={(e) => setChangeRequest(e.target.value)}
                          placeholder="What should change?"
                          className="flex-1 px-3 py-2 rounded-md border border-border text-sm bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                          onKeyDown={(e) => e.key === "Enter" && handleAskForChange()}
                        />
                        <button
                          onClick={handleAskForChange}
                          disabled={askingChange || !changeRequest.trim()}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium text-white disabled:opacity-50"
                          style={{ background: BRAND.primary }}
                        >
                          {askingChange ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                          Send
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ===================== PAYMENT SIMULATOR PAGE ===================== */
function PaymentSimulatorPage({ link }: { link: string }) {
  return (
    <div className="px-8 py-7 space-y-5">
      <div>
        <h1 className="heading-page text-foreground">Payment Simulator</h1>
        <p className="text-sm text-muted-foreground">
          Run end-to-end test transactions on a sandbox payment flow.
        </p>
      </div>

      <div
        className="rounded-xl p-6"
        style={{ background: `linear-gradient(135deg, ${BRAND.primary}, ${BRAND.primaryLight})` }}
      >
        <div className="flex items-center gap-3 mb-1">
          <Zap className="w-5 h-5 text-white" />
          <h2 className="heading-section text-white">Sandbox Payment Simulator</h2>
        </div>
        <p className="text-sm text-white/70">
          Validate your checkout integration with simulated success, failure and pending scenarios —
          no real charges are made.
        </p>
      </div>

      <Card className="p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div
            className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
            style={{ background: BRAND.primarySoft }}
          >
            <Zap className="w-5 h-5" style={{ color: BRAND.primary }} />
          </div>
          <div className="flex-1">
            <h3 className="heading-card text-foreground">About the Simulator</h3>
            <p className="text-sm text-muted-foreground mt-1">
              The Payment Simulator lets you trigger end-to-end sandbox payment flows tied to your
              merchant configuration. Use it to verify webhooks, order status updates and the full
              checkout experience before going live.
            </p>
          </div>
        </div>

        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-bold text-white shadow-sm transition-colors"
          style={{ background: BRAND.primary }}
        >
          <ExternalLink className="w-4 h-4" /> Open Payment Simulator
        </a>
      </Card>
    </div>
  );
}

/* ===================== MERCHANT VALIDATOR PAGE ===================== */

function FAQPage({ faqs: managedFaqs = [] }: { faqs?: PortalFaq[] }) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const faqs = managedFaqs
    .filter((f) => f.question.trim() && f.answer.trim())
    .map((f) => ({ q: f.question, a: f.answer }));

  return (
    <div className="px-8 py-7 space-y-5">
      <div>
        <h1 className="heading-page text-foreground">FAQ & Help</h1>
        <p className="text-sm text-muted-foreground">Answers shared by your project team.</p>
      </div>
      <div className="space-y-2">
        {faqs.length === 0 && (
          <Card className="p-5 text-sm text-muted-foreground">
            No FAQs have been added to this project yet.
          </Card>
        )}
        {faqs.map((faq, i) => (
          <Card key={i} className="overflow-hidden">
            <button
              onClick={() => setOpenIdx(openIdx === i ? null : i)}
              className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-muted/50 transition-colors"
            >
              <span className="text-sm text-foreground">{faq.q}</span>
              <ChevronRight
                className={cn(
                  "w-4 h-4 text-muted-foreground transition-transform",
                  openIdx === i && "rotate-90",
                )}
              />
            </button>
            {openIdx === i && (
              <div className="px-5 pb-4">
                <p className="text-sm text-muted-foreground whitespace-pre-line">{faq.a}</p>
              </div>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}

/* ===================== HOME PAGE ===================== */
function HomePage({
  data,
  project,
  owner,
  checklist_progress,
  onNavigate,
}: {
  data: PortalData;
  project: PortalData["project"];
  owner: PortalData["owner"];
  checklist_progress: PortalData["checklist_progress"];
  onNavigate: (p: NavPage) => void;
}) {
  const pendingTasks = (data.tasks || []).filter((t) => t.status !== "done");
  const latestMessage = (data.chat_messages || []).slice(-1)[0];
  const meetings = data.meetings ?? [];
  const nextMeeting = meetings
    .filter((m) => m.status === "scheduled" && new Date(m.scheduled_at) > new Date())
    .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime())[0];

  const checklist = data.checklist || [];
  const phases = new Map<string, typeof checklist>();
  for (const item of checklist) {
    const phase = item.owner_team || "other";
    if (!phases.has(phase)) phases.set(phase, []);
    phases.get(phase)!.push(item);
  }

  const [expandedPhases, setExpandedPhases] = useState<Set<string>>(() => {
    const first = [...phases.keys()].find((k) => phases.get(k)!.some((i) => !i.completed));
    return first ? new Set([first]) : new Set();
  });
  const togglePhase = (key: string) => setExpandedPhases((prev) => {
    const next = new Set(prev);
    next.has(key) ? next.delete(key) : next.add(key);
    return next;
  });

  const downloadIcs = (m: NonNullable<PortalData["meetings"]>[0]) => {
    const start = new Date(m.scheduled_at);
    const end = new Date(start.getTime() + (m.duration_minutes || 60) * 60000);
    const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Handover//Portal//EN",
      "BEGIN:VEVENT", `DTSTART:${fmt(start)}`, `DTEND:${fmt(end)}`,
      `SUMMARY:${m.title}`, m.agenda ? `DESCRIPTION:${m.agenda}` : "",
      m.join_url ? `URL:${m.join_url}` : "", "END:VEVENT", "END:VCALENDAR",
    ].filter(Boolean).join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${m.title.replace(/[^a-zA-Z0-9]/g, "_")}.ics`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const goLiveDate = project.expected_go_live_date || project.go_live_date;

  return (
    <div className="px-8 py-7 space-y-6">
      {/* Hero */}
      <div>
        <h1 className="heading-page text-foreground">Welcome, {project.merchant_name}</h1>
        {goLiveDate && (
          <p className="text-sm text-muted-foreground mt-1">
            You go live on{" "}
            <span className="font-semibold text-foreground">
              {new Date(goLiveDate).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}
            </span>
          </p>
        )}
      </div>

      {/* Waiting on you */}
      {pendingTasks.length > 0 && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-warning-strong" />
            <h2 className="text-sm font-semibold text-foreground">Waiting on you</h2>
            <Badge variant="secondary" className="ml-auto">{pendingTasks.length}</Badge>
          </div>
          <div className="space-y-2">
            {pendingTasks.slice(0, 5).map((t) => (
              <button
                key={t.id}
                onClick={() => onNavigate("tasks")}
                className="w-full flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted/50 transition-colors"
              >
                <CircleDot className="w-4 h-4 text-primary shrink-0" />
                <span className="flex-1 truncate text-foreground">{t.title}</span>
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
              </button>
            ))}
            {pendingTasks.length > 5 && (
              <button
                onClick={() => onNavigate("tasks")}
                className="text-xs font-medium text-primary hover:underline"
              >
                +{pendingTasks.length - 5} more
              </button>
            )}
          </div>
        </Card>
      )}

      {/* Two-column: Steps + Contact/Meeting */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Steps to go-live */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">Your steps to go-live</h2>
            <span className="text-xs font-medium text-muted-foreground">
              {checklist_progress.completed}/{checklist_progress.total} complete
            </span>
          </div>
          {/* Progress bar */}
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${checklist_progress.percent}%`,
                background: BRAND.primary,
              }}
            />
          </div>
          {/* Phase groups */}
          <div className="space-y-2">
            {[...phases.entries()].map(([phase, items]) => {
              const done = items.filter((i) => i.completed).length;
              const total = items.length;
              const allDone = done === total;
              const expanded = expandedPhases.has(phase);
              return (
                <Card key={phase} className="overflow-hidden">
                  <button
                    onClick={() => togglePhase(phase)}
                    className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/30 transition-colors"
                  >
                    <ChevronRight className={cn("w-4 h-4 text-muted-foreground transition-transform", expanded && "rotate-90")} />
                    {allDone ? (
                      <CheckCircle2 className="w-4 h-4 text-success-strong shrink-0" />
                    ) : (
                      <div className="w-4 h-4 rounded-full border-2 border-muted-foreground/40 shrink-0" />
                    )}
                    <span className="flex-1 text-sm font-medium text-foreground capitalize">{phase.replace(/_/g, " ")}</span>
                    <span className="text-xs text-muted-foreground">{done}/{total}</span>
                  </button>
                  {expanded && (
                    <div className="border-t border-border">
                      {items.map((item, idx) => (
                        <div key={idx} className="flex items-center gap-3 px-4 py-2.5 text-sm border-b border-border/50 last:border-0">
                          {item.completed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-success-strong shrink-0" />
                          ) : (
                            <div className="w-3.5 h-3.5 rounded-full border-[1.5px] border-muted-foreground/40 shrink-0" />
                          )}
                          <span className={cn("flex-1", item.completed && "text-muted-foreground line-through")}>{item.title}</span>
                          {item.current_responsibility && (
                            <span className="text-2xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">{item.current_responsibility}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </div>

        {/* Right column: Contact + Next Meeting + Latest Message */}
        <div className="space-y-4">
          {/* Contact card */}
          {owner && (
            <Card className="p-4 space-y-2">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Your contact</h3>
              <p className="text-sm font-medium text-foreground">{owner.name}</p>
              {owner.email && (
                <a href={`mailto:${owner.email}`} className="text-sm text-primary hover:underline break-all">{owner.email}</a>
              )}
              <button
                onClick={() => onNavigate("chat")}
                className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Send a message
              </button>
            </Card>
          )}

          {/* Next meeting */}
          {nextMeeting && (
            <Card className="p-4 space-y-2">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Next meeting</h3>
              <p className="text-sm font-medium text-foreground">{nextMeeting.title}</p>
              <p className="text-xs text-muted-foreground">
                {new Date(nextMeeting.scheduled_at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
                {" at "}
                {new Date(nextMeeting.scheduled_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                {nextMeeting.duration_minutes && ` · ${nextMeeting.duration_minutes} min`}
              </p>
              <div className="flex items-center gap-2 mt-1">
                {nextMeeting.join_url && (
                  <a
                    href={nextMeeting.join_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white"
                    style={{ background: BRAND.primary }}
                  >
                    <Video className="w-3.5 h-3.5" /> Join
                  </a>
                )}
                <button
                  onClick={() => downloadIcs(nextMeeting)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <CalendarPlus className="w-3.5 h-3.5" /> Add to calendar
                </button>
              </div>
            </Card>
          )}

          {/* Latest message */}
          {latestMessage && (
            <Card className="p-4 space-y-2">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Latest message</h3>
              <p className="text-sm text-foreground line-clamp-3">{latestMessage.content}</p>
              <p className="text-xs text-muted-foreground">
                {latestMessage.author_name} · {timeAgo(latestMessage.created_at)}
              </p>
              <button
                onClick={() => onNavigate("chat")}
                className="text-xs font-medium text-primary hover:underline"
              >
                View conversation →
              </button>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/* ===================== MEETINGS PAGE ===================== */
function MeetingsPage({
  meetings,
  projectName,
}: {
  meetings: NonNullable<PortalData["meetings"]>;
  projectName: string;
}) {
  const upcoming = meetings.filter((m) => m.status === "scheduled" && new Date(m.scheduled_at) > new Date())
    .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
  const past = meetings.filter((m) => m.status !== "scheduled" || new Date(m.scheduled_at) <= new Date())
    .sort((a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime());

  const downloadIcs = (m: NonNullable<PortalData["meetings"]>[0]) => {
    const start = new Date(m.scheduled_at);
    const end = new Date(start.getTime() + (m.duration_minutes || 60) * 60000);
    const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Handover//Portal//EN",
      "BEGIN:VEVENT", `DTSTART:${fmt(start)}`, `DTEND:${fmt(end)}`,
      `SUMMARY:${m.title}`, m.agenda ? `DESCRIPTION:${m.agenda}` : "",
      m.join_url ? `URL:${m.join_url}` : "", "END:VEVENT", "END:VCALENDAR",
    ].filter(Boolean).join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${m.title.replace(/[^a-zA-Z0-9]/g, "_")}.ics`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const MeetingCard = ({ m }: { m: NonNullable<PortalData["meetings"]>[0] }) => {
    const isPast = new Date(m.scheduled_at) <= new Date();
    return (
      <Card className="p-4 flex items-start gap-4">
        <div className={cn(
          "w-10 h-10 rounded-lg flex items-center justify-center shrink-0",
          isPast ? "bg-muted" : "bg-primary/10",
        )}>
          <Calendar className={cn("w-5 h-5", isPast ? "text-muted-foreground" : "text-primary")} />
        </div>
        <div className="flex-1 min-w-0 space-y-1">
          <p className="text-sm font-medium text-foreground">{m.title}</p>
          <p className="text-xs text-muted-foreground">
            {new Date(m.scheduled_at).toLocaleDateString("en-GB", {
              weekday: "short", day: "numeric", month: "short", year: "numeric",
            })}
            {" at "}
            {new Date(m.scheduled_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
            {m.duration_minutes && ` · ${m.duration_minutes} min`}
          </p>
          {m.agenda && <p className="text-xs text-muted-foreground line-clamp-2">{m.agenda}</p>}
          <div className="flex items-center gap-2 pt-1">
            {m.join_url && !isPast && (
              <a
                href={m.join_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white"
                style={{ background: BRAND.primary }}
              >
                <Video className="w-3.5 h-3.5" /> Join
              </a>
            )}
            {!isPast && (
              <button
                onClick={() => downloadIcs(m)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <CalendarPlus className="w-3.5 h-3.5" /> Add to calendar
              </button>
            )}
            {m.provider && (
              <span className="text-2xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground capitalize">{m.provider.replace(/_/g, " ")}</span>
            )}
          </div>
        </div>
      </Card>
    );
  };

  return (
    <div className="px-8 py-7 space-y-6">
      <div>
        <h1 className="heading-page text-foreground">Meetings</h1>
        <p className="text-sm text-muted-foreground">Scheduled calls and meetings for {projectName}.</p>
      </div>

      {meetings.length === 0 && (
        <Card className="p-8 text-center">
          <Calendar className="w-8 h-8 text-muted-foreground/40 mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">No meetings scheduled yet.</p>
        </Card>
      )}

      {upcoming.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Upcoming</h2>
          {upcoming.map((m) => <MeetingCard key={m.id} m={m} />)}
        </div>
      )}

      {past.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Past</h2>
          {past.map((m) => <MeetingCard key={m.id} m={m} />)}
        </div>
      )}
    </div>
  );
}

/* ===================== MANDATORY APIS PAGE ===================== */
const MANDATORY_API_DOC_LINKS: Record<string, string> = {
  "Get Cart":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#ce6c02b2-57bc-4f71-86b9-6967a2dcd0cf",
  "Set Shipping Address":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#3e16f54e-cf77-4fd5-ac46-8058e10a1965",
  "Set Shipping Option":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#10f41fa4-e17f-4009-94ad-773e3e5d0575",
  "Get Available Coupon":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#b2419dfa-27e8-4ac7-b6c8-1e53a7922a1b",
  "Apply Discount":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#5769ba9e-f594-4352-916c-c3c01e8c5463",
  "Remove Discount":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#39df3e59-8304-49ba-9ab9-e03472b4982a",
  "Create Order":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#a1d00cfa-265e-43c3-9bac-4d3aca2e21dc",
  "Place Order":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#1cca8fbf-b36d-4aed-a121-08a1c46bd91a",
  "Update Order":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#2eb04ba6-291b-4603-90ea-f58712acce2a",
  "Split Order":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#5f27d842-a665-4867-a653-89377c221c45",
  "Get Merchant User":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#f4299835-b476-4528-83ae-632e311460a1",
  "Apply Wallet Credit":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#8a701213-8715-4f8f-891f-6ad3878d0b9a",
  "Remove Wallet Credit":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#f589f863-42f2-4be5-a35f-7e428fa03678",
  "Get Available Membership Item":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#5a208267-7d29-469e-bf77-a14850a58726",
  "Add Membership":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#602697ea-a5a6-44b6-88cb-bddf22c4b623",
  "Remove Membership":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#16ba6240-78fc-42ad-9189-218c7e2f70a4",
  "Remove Out of Stock Products":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#9a44aa3f-9765-4417-9259-626431712d46",
  "Check Order Status":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#3adc769c-b933-4fe8-8fb2-3360c72eecc1",
  "Get Redirection URL":
    "https://documenter.getpostman.com/view/50602298/2sBXiomAJs#977ab78c-a343-4584-a9d2-16af5b3a47fc",
  "Sync Product":
    "https://documenter.getpostman.com/view/53067515/2sBXqQFxdo#a6ca9856-bcd6-4153-82a9-840de2ccb557",
  "Sync Collection":
    "https://documenter.getpostman.com/view/53067515/2sBXqQFxdo#0b4716a8-09b2-495d-afe4-fc701e5370be",
};

function IntroOnePagerModal({
  merchantName,
  onClose,
}: {
  merchantName: string;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
      <div className="bg-card rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border border-border">
        <div
          className="px-7 py-6 border-b border-border flex items-start justify-between gap-4"
          style={{ background: `linear-gradient(135deg, ${BRAND.primary}, ${BRAND.primaryLight})` }}
        >
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Zap className="w-5 h-5 text-white" fill="white" />
              <h2 className="heading-page text-white">Welcome to Handover Assist</h2>
            </div>
            <p className="text-sm text-white/80">
              Hi <strong>{merchantName}</strong> — here's how this portal helps you go live faster.
            </p>
          </div>
          <button onClick={onClose} className="text-white/70 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="px-7 py-6 space-y-5">
          <div>
            <h3 className="heading-card text-foreground mb-2">🎯 What problem does this solve?</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Merchant integrations often stall because credentials, documents, status updates, and
              validations live across emails, Jira, Slack, and spreadsheets.{" "}
              <strong>
                Handover Assist consolidates everything you need to go live into one secure
                workspace
              </strong>{" "}
              — eliminating back-and-forth and accelerating time-to-launch.
            </p>
          </div>
          <div>
            <h3 className="heading-card text-foreground mb-2">⚡ How are we solving it?</h3>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li className="flex gap-2">
                <span className="text-info-strong">1.</span>
                <span>
                  <strong>Single source of truth</strong> — Live integration status, owner, and next
                  steps, always in sync with your Handover CE.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="text-info-strong">2.</span>
                <span>
                  <strong>Secure credentials vault</strong> — Sandbox & production keys hidden by
                  default, with copy + reveal controls.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="text-info-strong">3.</span>
                <span>
                  <strong>Self-service validation</strong> — Run the Payment Simulator without
                  waiting on your onboarding manager.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="text-info-strong">4.</span>
                <span>
                  <strong>Documents on demand</strong> — BRD, SOW, mandatory APIs, KwikPass & MCP
                  guides, all linked from one place.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="text-info-strong">5.</span>
                <span>
                  <strong>AI assistant</strong> — Ask anything about your integration; trained on
                  your project's context.
                </span>
              </li>
            </ul>
          </div>
          <div className="p-4 rounded-lg bg-warning-soft border border-warning/30">
            <p className="text-xs text-warning-strong">
              💡 <strong>Tip:</strong> Use the side panel on the right of each page for quick
              guidance. Ping your CE through the in-app chat if you get stuck.
            </p>
          </div>
        </div>
        <div className="px-7 py-4 border-t border-border flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-lg text-sm font-semibold text-white transition-opacity hover:opacity-90"
            style={{ background: BRAND.primary }}
          >
            Get Started →
          </button>
        </div>
      </div>
    </div>
  );
}
