import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { tenantScope } from "@/lib/tenant-scope";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Sparkles, RefreshCw, ExternalLink, ListChecks } from "lucide-react";
import { SortableHeader } from "@/components/filters/SortableHeader";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { EditProjectDialog } from "./EditProjectDialog";
import { useProjects } from "@/contexts/ProjectContext";
import { useLabels } from "@/contexts/LabelsContext";
import { getProjectFunnelStage, funnelStageLabels, projectStateLabels } from "@/data/projectsData";
import { RiskBadge } from "./RiskBadge";
import { useProjectRiskVerdicts } from "@/hooks/useProjectRiskVerdicts";
import { formatArrCr } from "@/lib/arr";
import { useCustomFields, useAllCustomFieldValues } from "@/hooks/useCustomFields";
import { ToolbarIconButton, TOOLBAR_POPOVER } from "./ToolbarIconButton";
import { openProjectInNewTab } from "@/lib/open-project";

type Project = {
  id: string;
  merchant_name: string;
  arr: number | null;
  current_stage: string | null;
  project_state: string | null;
  assigned_owner: string | null;
  expected_go_live_date: string | null;
  tracker_month: string | null;
  platform: string | null;
};

type Insight = {
  project_id: string;
  month: string;
  blocker: string | null;
  blocked_on: string | null;
  deadline: string | null;
  confidence: string | null;
  pg_creds: string | null;
  db_walkthrough: string | null;
  csm_alignment: string | null;
  manual_overrides: Record<string, string>;
};

const STAGE_BADGE: Record<string, string> = {
  live: "bg-success text-success-foreground",
  under_integration: "bg-warning text-warning-foreground",
  pre_integration: "bg-pending text-pending-foreground",
  sales: "bg-violet-500 text-white",
  none: "bg-muted text-muted-foreground",
};

const CONF_BADGE: Record<string, string> = {
  High: "bg-success-soft text-success-strong",
  Medium: "bg-warning-soft text-warning-strong",
  Low: "bg-destructive-soft text-destructive-strong",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const COLUMN_STORAGE_KEY = "golive_tracker_columns";

function ymToLabel(ym: string) {
  const [y, m] = ym.split("-");
  return `${MONTHS[parseInt(m, 10) - 1]} ${y}`;
}
function weekOfMonth(dateStr: string | null) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  const week = Math.ceil((d.getDate() + 6 - d.getDay()) / 7) || Math.ceil(d.getDate() / 7);
  return `(Week${week})`;
}
function dateLabel(dateStr: string | null) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} · W${weekOfMonth(dateStr).replace(/[^\d]/g, "")}`;
}

export const MonthlyGoLiveTracker = ({
  toolbarContainer,
  searchQuery = "",
  projectsOverride,
}: {
  toolbarContainer?: HTMLElement | null;
  searchQuery?: string;
  projectsOverride?: import("@/data/projectsData").Project[];
} = {}) => {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const { getLabel } = useLabels();
  const now = new Date();
  const defaultYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  const [month, setMonth] = useState(defaultYm);
  const [projects, setProjects] = useState<Project[]>([]);
  const [insights, setInsights] = useState<Record<string, Insight>>({});
  const [owners, setOwners] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [editProjectId, setEditProjectId] = useState<string | null>(null);
  const { projects: fullProjects, updateProject } = useProjects();
  const { verdicts: riskVerdicts } = useProjectRiskVerdicts();
  // Column parity with the List view: status and the tenant's custom fields
  // were selectable there but absent here.
  const { fields: customFields } = useCustomFields();
  const { valuesMap: customValuesMap } = useAllCustomFieldValues(
    useMemo(() => projects.map((p) => p.id), [projects]),
  );
  const editingProject = editProjectId ? fullProjects.find((p) => p.id === editProjectId) : null;
  const allowedProjectIds = useMemo(
    () => projectsOverride?.map((project) => project.id),
    [projectsOverride],
  );

  const arrLabel = getLabel("field_arr");
  const stageLabel = getLabel("field_project_stage");
  // This view names the field Project Owner; Settings → Field Labels
  // still calls it Assigned Owner everywhere else.
  const ownerLabel = "Project Owner";
  const expectedLabel = getLabel("field_expected_go_live_date");
  const stateLabel = getLabel("field_project_state");

  // Stage resolves through the tenant's configured project-stage rules
  const funnelStages = useMemo(() => {
    const map: Record<string, string> = {};
    fullProjects.forEach((p) => {
      map[p.id] = getProjectFunnelStage(p);
    });
    return map;
  }, [fullProjects]);

  const fullById = useMemo(
    () => Object.fromEntries(fullProjects.map((fp) => [fp.id, fp])),
    [fullProjects],
  );

  const SYSTEM_COLUMNS = useMemo(
    () => [
      { key: "mid", label: getLabel("field_mid") },
      { key: "platform", label: getLabel("field_platform") },
      { key: "category", label: getLabel("field_category") },
      { key: "salesSpoc", label: getLabel("field_sales_spoc") },
      { key: "kickOffDate", label: getLabel("field_kick_off_date") },
      { key: "actualGoLive", label: getLabel("field_actual_go_live_date") },
      { key: "integrationType", label: getLabel("field_integration_type") },
      { key: "pgOnboarding", label: getLabel("field_pg_onboarding") },
      { key: "goLivePercent", label: getLabel("field_go_live_percent") },
    ],
    [getLabel],
  );

  const systemValue = (projectId: string, key: string): string => {
    const fp = fullById[projectId];
    if (!fp) return "—";
    switch (key) {
      case "mid":
        return fp.mid || "—";
      case "platform":
        return fp.platform || "—";
      case "category":
        return fp.category || "—";
      case "salesSpoc":
        return fp.salesSpoc || "—";
      case "kickOffDate":
        return fp.dates?.kickOffDate || "—";
      case "actualGoLive":
        return fp.dates?.goLiveDate || "—";
      case "integrationType":
        return fp.integrationType || "—";
      case "pgOnboarding":
        return fp.pgOnboarding || "—";
      case "goLivePercent":
        return fp.goLivePercent != null ? `${fp.goLivePercent}%` : "—";
      default:
        return "—";
    }
  };

  const ALL_COLUMNS = useMemo(
    () => [
      { key: "arr", label: arrLabel },
      { key: "stage", label: stageLabel },
      { key: "status", label: stateLabel },
      { key: "blocker", label: "Blocker" },
      { key: "blocked_on", label: "Blocked On" },
      { key: "deadline", label: "Deadline" },
      { key: "confidence", label: "Confidence" },
      { key: "owner", label: ownerLabel },
      { key: "expected", label: expectedLabel },
      ...SYSTEM_COLUMNS,
      ...customFields.map((cf) => ({ key: `custom_field_${cf.id}`, label: cf.field_label })),
    ],
    [arrLabel, stageLabel, stateLabel, ownerLabel, expectedLabel, SYSTEM_COLUMNS, customFields],
  );

  const [visibleColumns, setVisibleColumns] = useState<string[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(COLUMN_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed as string[];
        }
      } catch {
        /* ignore */
      }
    }
    return ["arr", "stage", "blocker", "blocked_on", "deadline", "confidence", "owner", "expected"];
  });
  const isVisible = (key: string) => visibleColumns.includes(key);
  const toggleColumn = (key: string) => {
    const next = visibleColumns.includes(key)
      ? visibleColumns.filter((c) => c !== key)
      : [...visibleColumns, key];
    setVisibleColumns(next);
    try {
      window.localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  // Sort
  const [sortField, setSortField] = useState<string>("none");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const toggleSort = (field: string) => {
    if (sortField === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortField(field);
      setSortDir("asc");
    }
  };

  // Column drag-to-reorder
  const [draggedCol, setDraggedCol] = useState<string | null>(null);
  const handleColDragStart = (key: string) => setDraggedCol(key);
  const handleColDragOver = (key: string) => {
    if (!draggedCol || draggedCol === key) return;
    setVisibleColumns((prev) => {
      const next = [...prev];
      const from = next.indexOf(draggedCol);
      const to = next.indexOf(key);
      if (from === -1 || to === -1) return prev;
      next.splice(from, 1);
      next.splice(to, 0, draggedCol);
      try {
        window.localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  const handleColDragEnd = () => setDraggedCol(null);

  const load = async () => {
    setLoading(true);
    try {
      const [from, to] = monthBounds(month);
      // Projects whose expected_go_live in the month OR tagged tracker_month = month
      if (allowedProjectIds && allowedProjectIds.length === 0) {
        setProjects([]);
        setInsights({});
        setOwners({});
        return;
      }
      let projectQuery = supabase
        .from("projects")
        .select(
          "id, merchant_name, arr, current_stage, project_state, assigned_owner, expected_go_live_date, tracker_month, platform",
        )
        .eq("tenant_id", tenantScope(currentUser?.tenantId))
        .eq("archived", false)
        .or(
          `tracker_month.eq.${month},and(expected_go_live_date.gte.${from},expected_go_live_date.lte.${to})`,
        );
      if (allowedProjectIds) projectQuery = projectQuery.in("id", allowedProjectIds);
      const { data: pData } = await projectQuery;
      const list = (pData || []) as Project[];
      setProjects(list);

      const ids = list.map((p) => p.id);
      if (ids.length > 0) {
        const [{ data: iData }, { data: profData }] = await Promise.all([
          supabase.from("project_ai_insights").select("*").eq("month", month).in("project_id", ids),
          supabase
            .from("profiles")
            .select("id, name")
            .in("id", list.map((p) => p.assigned_owner).filter(Boolean) as string[]),
        ]);
        const iMap: Record<string, Insight> = {};
        (iData || []).forEach((r: any) => {
          iMap[r.project_id] = r;
        });
        setInsights(iMap);
        const oMap: Record<string, string> = {};
        (profData || []).forEach((p: any) => {
          oMap[p.id] = p.name;
        });
        setOwners(oMap);
      } else {
        setInsights({});
        setOwners({});
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(); /* eslint-disable-next-line */
  }, [month, allowedProjectIds?.join(",")]);

  const monthBounds = (ym: string): [string, string] => {
    const [y, m] = ym.split("-").map(Number);
    const start = `${ym}-01`;
    const end = new Date(y, m, 0).toISOString().slice(0, 10);
    return [start, end];
  };

  const runAiRefresh = async () => {
    if (projects.length === 0) return;
    setAiLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const url = `/api/public/enrich-golive-tracker`;
      const r = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify({ projectIds: projects.map((p) => p.id), month }),
      });
      if (!r.ok) throw new Error(await r.text());
      toast.success("AI insights refreshed");
      await load();
    } catch (e: any) {
      toast.error(`AI refresh failed: ${e?.message || e}`);
    } finally {
      setAiLoading(false);
    }
  };

  const updateInsight = async (projectId: string, field: keyof Insight, value: string) => {
    const existing = insights[projectId];
    const overrides = { ...(existing?.manual_overrides || {}), [field]: value };
    const payload: any = {
      project_id: projectId,
      month,
      [field]: value,
      manual_overrides: overrides,
    };
    const { data, error } = await supabase
      .from("project_ai_insights")
      .upsert(payload, { onConflict: "project_id,month" })
      .select()
      .single();
    if (error) {
      toast.error(error.message);
      return;
    }
    setInsights((prev) => ({ ...prev, [projectId]: data as any }));
  };

  const stageOf = (id: string) => funnelStages[id] || "none";
  const stageText = (id: string) => funnelStageLabels[stageOf(id)] || "—";

  const sortedRows = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = projects.filter((p) => {
      if (query && !p.merchant_name.toLowerCase().includes(query)) return false;
      return true;
    });

    if (sortField !== "none") {
      const dir = sortDir === "asc" ? 1 : -1;
      return [...filtered].sort((a, b) => {
        switch (sortField) {
          case "merchantName":
            return dir * a.merchant_name.localeCompare(b.merchant_name);
          case "arr":
            return dir * ((a.arr ?? 0) - (b.arr ?? 0));
          case "stage":
            return dir * stageText(a.id).localeCompare(stageText(b.id));
          case "confidence":
            return (
              dir *
              (insights[a.id]?.confidence || "").localeCompare(insights[b.id]?.confidence || "")
            );
          case "owner":
            return (
              dir *
              (owners[a.assigned_owner || ""] || "").localeCompare(
                owners[b.assigned_owner || ""] || "",
              )
            );
          case "expected":
            return (
              dir * (a.expected_go_live_date || "").localeCompare(b.expected_go_live_date || "")
            );
          default:
            return 0;
        }
      });
    }

    return [...filtered].sort((a, b) => {
      const aBlocked = a.project_state === "blocked" ? 0 : 1;
      const bBlocked = b.project_state === "blocked" ? 0 : 1;
      if (aBlocked !== bBlocked) return aBlocked - bBlocked;
      return (a.expected_go_live_date || "").localeCompare(b.expected_go_live_date || "");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    projects,
    searchQuery,
    sortField,
    sortDir,
    insights,
    owners,
    funnelStages,
  ]);

  const monthOptions = useMemo(() => {
    const opts: string[] = [];
    const base = new Date();
    base.setDate(1);
    for (let i = -6; i <= 6; i++) {
      const d = new Date(base.getFullYear(), base.getMonth() + i, 1);
      opts.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    }
    return opts;
  }, []);

  // Count only columns that still exist: "csm" was removed and may linger in a
  // saved arrangement, which would widen the empty-state colspan.
  const visibleColCount = 1 + ALL_COLUMNS.filter((c) => visibleColumns.includes(c.key)).length;

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-2">
        {/* Select Columns */}
        <Popover>
          <PopoverTrigger asChild>
            <ToolbarIconButton
              icon={<ListChecks className="h-3.5 w-3.5" />}
              label="Select columns"
            />
          </PopoverTrigger>
          <PopoverContent className={TOOLBAR_POPOVER.columns} align="end">
            <p className="text-xs font-semibold text-muted-foreground mb-2 tracking-normal">
              Visible Columns
            </p>
            <div className="space-y-1 max-h-[300px] overflow-auto">
              {ALL_COLUMNS.map((col) => (
                <label
                  key={col.key}
                  className="flex items-center gap-2 py-1.5 px-1 cursor-pointer text-sm hover:bg-muted/50 rounded"
                >
                  <Checkbox
                    checked={isVisible(col.key)}
                    onCheckedChange={() => toggleColumn(col.key)}
                    className="h-4 w-4"
                  />
                  {col.label}
                </label>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <div className="flex items-center gap-2">
        <Select value={month} onValueChange={setMonth}>
          <SelectTrigger className="h-8 w-36 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {monthOptions.map((m) => (
              <SelectItem key={m} value={m}>
                {ymToLabel(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <ToolbarIconButton
          icon={
            aiLoading ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )
          }
          label="Refresh AI"
          onClick={runAiRefresh}
          disabled={aiLoading}
        />
      </div>
    </div>
  );

  // ── Grouped view ─────────────────────────────────────────────
  // Build groups from the full project list (projectsOverride) so the view
  // isn't scoped to a single month.
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const endOfWeek = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + (7 - d.getDay()));
    return d;
  }, [today]);

  const next30 = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + 30);
    return d;
  }, [today]);

  type GoLiveRow = {
    id: string;
    name: string;
    date: Date;
    dateStr: string;
    daysFromToday: number;
    subtitle: string;
    ownerName: string | null;
    ownerInitials: string;
    state: string;
    stateLabel: string;
    arr: number;
  };

  const groups = useMemo(() => {
    const source = projectsOverride || fullProjects;
    const query = searchQuery.trim().toLowerCase();
    const rows: GoLiveRow[] = [];

    for (const p of source) {
      if (p.archived) continue;
      if (p.projectState === "live") continue;
      const egl = p.dates?.expectedGoLiveDate;
      if (!egl) continue;
      if (query && !p.merchantName.toLowerCase().includes(query)) continue;

      const d = new Date(egl);
      d.setHours(0, 0, 0, 0);
      const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
      const stage = funnelStageLabels[getProjectFunnelStage(p)] || "";
      const blocker = insights[p.id]?.blocker;
      const subtitle = blocker || stage || "";
      const ownerName = p.assignedOwnerName || null;
      const initials = ownerName
        ? ownerName.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()
        : "";

      rows.push({
        id: p.id,
        name: p.merchantName,
        date: d,
        dateStr: egl,
        daysFromToday: diff,
        subtitle,
        ownerName,
        ownerInitials: initials,
        state: p.projectState,
        stateLabel: projectStateLabels[p.projectState as keyof typeof projectStateLabels] || p.projectState,
        arr: p.arr || 0,
      });
    }

    rows.sort((a, b) => a.date.getTime() - b.date.getTime());

    const late: GoLiveRow[] = [];
    const thisWeek: GoLiveRow[] = [];
    const next30Days: GoLiveRow[] = [];
    const later: GoLiveRow[] = [];

    for (const r of rows) {
      if (r.date < today) late.push(r);
      else if (r.date <= endOfWeek) thisWeek.push(r);
      else if (r.date <= next30) next30Days.push(r);
      else later.push(r);
    }

    return [
      { key: "late", label: "Late", rows: late, tone: "text-destructive" },
      { key: "this-week", label: "This week", rows: thisWeek, tone: "text-foreground" },
      { key: "next-30", label: "Next 30 days", rows: next30Days, tone: "text-foreground" },
      { key: "later", label: "Later", rows: later, tone: "text-foreground" },
    ].filter((g) => g.rows.length > 0);
  }, [projectsOverride, fullProjects, searchQuery, today, endOfWeek, next30, insights, funnelStages]);

  const STATE_PILL: Record<string, string> = {
    in_progress: "border-primary/30 text-primary bg-primary/5",
    not_started: "border-border text-muted-foreground bg-muted/30",
    blocked: "border-destructive/30 text-destructive bg-destructive/5",
    on_hold: "border-warning/30 text-warning-strong bg-warning/5",
  };

  const fmtDate = (d: Date) => {
    return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  };

  const fmtDays = (days: number, isLate: boolean) => {
    if (days === 0) return "today";
    if (isLate) return `${Math.abs(days)} day${Math.abs(days) !== 1 ? "s" : ""} late`;
    return `in ${days} day${days !== 1 ? "s" : ""}`;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {toolbarContainer ? createPortal(toolbar, toolbarContainer) : toolbar}
      <div className="min-h-0 flex-1 overflow-auto px-2 py-3 space-y-4">
        {loading && groups.length === 0 && (
          <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
            Loading…
          </div>
        )}
        {!loading && groups.length === 0 && (
          <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
            No upcoming go-lives.
          </div>
        )}
        {groups.map((group) => {
          const totalArr = group.rows.reduce((s, r) => s + r.arr, 0);
          const isLate = group.key === "late";
          return (
            <div
              key={group.key}
              className="rounded-xl border border-border bg-card overflow-hidden"
            >
              {/* Group header */}
              <div className="flex items-center justify-between px-5 py-3">
                <h3 className="text-base font-bold text-foreground">{group.label}</h3>
                <div className="flex items-center gap-3 text-sm">
                  <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-primary/10 px-2 text-xs font-semibold text-primary tabular-nums">
                    {group.rows.length}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    ₹{formatArrCr(totalArr)} MRR
                  </span>
                </div>
              </div>

              {/* Rows */}
              <div className="divide-y divide-border/50">
                {group.rows.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => navigate({ to: "/projects/$projectId", params: { projectId: row.id } })}
                    className="flex w-full items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-muted/40"
                  >
                    {/* Date */}
                    <div className="w-24 shrink-0">
                      <p className={cn("text-sm font-semibold tabular-nums", isLate ? "text-destructive" : "text-foreground")}>
                        {fmtDate(row.date)}
                      </p>
                      <p className={cn("text-xs tabular-nums", isLate ? "text-destructive/70" : "text-muted-foreground")}>
                        {fmtDays(row.daysFromToday, isLate)}
                      </p>
                    </div>

                    {/* Name + subtitle */}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground truncate">{row.name}</p>
                      {row.subtitle && (
                        <p className="text-xs text-muted-foreground truncate">{row.subtitle}</p>
                      )}
                    </div>

                    {/* Owner */}
                    <div className="flex items-center gap-2 shrink-0 w-40">
                      {row.ownerName ? (
                        <>
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-2xs font-semibold text-primary-foreground">
                            {row.ownerInitials}
                          </span>
                          <span className="text-sm text-foreground truncate">{row.ownerName}</span>
                        </>
                      ) : (
                        <span className="text-sm text-muted-foreground">Unassigned</span>
                      )}
                    </div>

                    {/* State */}
                    <span
                      className={cn(
                        "shrink-0 rounded-md border px-3 py-1 text-xs font-medium",
                        STATE_PILL[row.state] || "border-border text-muted-foreground",
                      )}
                    >
                      {row.stateLabel}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {editingProject && (
        <EditProjectDialog
          project={editingProject}
          open={!!editProjectId}
          onOpenChange={(o) => {
            if (!o) setEditProjectId(null);
          }}
          onSave={(updated) => {
            updateProject(updated);
            toast.success("Project updated");
            load();
          }}
        />
      )}
    </div>
  );
};
