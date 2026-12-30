export const API_URL = `/api/public/merchant-portal-data`;
export const API_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const BRAND = {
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

export const PORTAL_STATUS_LABEL: Record<string, string> = {
  open: "Open",
  todo: "Open",
  in_progress: "In Progress",
  done: "Done",
  blocked: "Blocked",
  on_hold: "On Hold",
  phase_2: "Phase 2",
};

export const PORTAL_STATUS_TONE: Record<string, string> = {
  open: "bg-gray-100 text-gray-600",
  todo: "bg-gray-100 text-gray-600",
  in_progress: "bg-blue-50 text-blue-700",
  done: "bg-green-50 text-green-700",
  blocked: "bg-red-50 text-red-700",
  on_hold: "bg-amber-50 text-amber-700",
  phase_2: "bg-purple-50 text-purple-700",
};

export const PORTAL_STATUS_OPTIONS = ["open", "in_progress", "done", "blocked", "on_hold", "phase_2"] as const;
