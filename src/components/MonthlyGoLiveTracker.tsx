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
import { Sparkles, RefreshCw, ExternalLink, ListChecks, ChevronDown } from "lucide-react";
import { SortableHeader } from "@/components/filters/SortableHeader";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { EditProjectDialog } from "./EditProjectDialog";
import { useProjects } from "@/contexts/ProjectContext";
import { useLabels } from "@/contexts/LabelsContext";
import { getProjectFunnelStage, funnelStageLabels, projectStateLabels, projectStateColors, type ProjectState } from "@/data/projectsData";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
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

function getTimeGroup(dateStr: string | null): string {
  if (!dateStr) return "No Date";
  const now = new Date();
  const d = new Date(dateStr);

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayOfWeek = startOfToday.getDay();
  const startOfThisWeek = new Date(startOfToday);
  startOfThisWeek.setDate(startOfToday.getDate() - ((dayOfWeek + 6) % 7));
  const startOfNextWeek = new Date(startOfThisWeek);
  startOfNextWeek.setDate(startOfThisWeek.getDate() + 7);
  const endOfNextWeek = new Date(startOfNextWeek);
  endOfNextWeek.setDate(startOfNextWeek.getDate() + 7);

  const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const startOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const endOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 2, 1);

  if (d < startOfThisWeek) return "Past";
  if (d < startOfNextWeek) return "This Week";
  if (d < endOfNextWeek) return "Next Week";
  if (d < startOfNextMonth) return "This Month";
  if (d < endOfNextMonth) return "Next Month";
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

const GROUP_ORDER = ["Past", "This Week", "Next Week", "This Month", "Next Month"];
function groupSortKey(group: string): string {
  const idx = GROUP_ORDER.indexOf(group);
  if (idx >= 0) return String(idx).padStart(2, "0");
  if (group === "No Date") return "99";
  const parts = group.split(" ");
  const monthIdx = MONTHS.indexOf(parts[0]);
  return `${parts[1]}-${String(monthIdx).padStart(2, "0")}`;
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
        .not("expected_go_live_date", "is", null)
        .neq("project_state", "live");
      if (allowedProjectIds) projectQuery = projectQuery.in("id", allowedProjectIds);
      const { data: pData } = await projectQuery;
      const list = (pData || []) as Project[];
      setProjects(list);

      const ids = list.map((p) => p.id);
      if (ids.length > 0) {
        const now = new Date();
        const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
        const [{ data: iData }, { data: profData }] = await Promise.all([
          supabase.from("project_ai_insights").select("*").eq("month", currentMonth).in("project_id", ids),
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
  }, [allowedProjectIds?.join(",")]);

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
        body: JSON.stringify({ projectIds: projects.map((p) => p.id), month: (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`; })() }),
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
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const payload: any = {
      project_id: projectId,
      month: currentMonth,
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

  // Count only columns that still exist: "csm" was removed and may linger in a
  // saved arrangement, which would widen the empty-state colspan.
  const visibleColCount = 1 + ALL_COLUMNS.filter((c) => visibleColumns.includes(c.key)).length;

  const grouped = useMemo(() => {
    const groups = new Map<string, typeof sortedRows>();
    for (const row of sortedRows) {
      const group = getTimeGroup(row.expected_go_live_date);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group)!.push(row);
    }
    return [...groups.entries()].sort((a, b) => groupSortKey(a[0]).localeCompare(groupSortKey(b[0])));
  }, [sortedRows]);

  const [collapsedGroups, setCollapsedGroups] = useState<Set<string> | "all">("all");
  const isGroupCollapsed = (g: string) => collapsedGroups === "all" || collapsedGroups.has(g);
  const toggleGroupCollapse = (group: string) => {
    setCollapsedGroups((prev) => {
      if (prev === "all") {
        const allKeys = new Set(grouped.map(([g]) => g));
        allKeys.delete(group);
        return allKeys;
      }
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  };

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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {toolbarContainer ? createPortal(toolbar, toolbarContainer) : toolbar}
      <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
        <CardContent className="flex min-h-0 flex-1 flex-col p-0">
          <div className="min-h-0 flex-1 overflow-auto">
            <Table
              wrapperClassName="rounded-none border-0 bg-transparent backdrop-blur-none overflow-visible"
              className="text-xs w-full [&_td]:py-2 [&_td]:align-middle"
            >
              <TableHeader className="sticky top-0 z-10 bg-card table-header-tint">
                <TableRow className="hover:bg-muted/40 border-b">
                  <SortableHeader
                    label={getLabel("field_merchant_name")}
                    active={sortField === "merchantName"}
                    dir={sortDir}
                    onSort={() => toggleSort("merchantName")}
                    className="min-w-[180px]"
                  />
                  {visibleColumns.map((key) => {
                    const dragProps = {
                      draggable: true,
                      onDragStart: () => handleColDragStart(key),
                      onDragOver: (e: React.DragEvent) => {
                        e.preventDefault();
                        handleColDragOver(key);
                      },
                      onDragEnd: handleColDragEnd,
                      style: {
                        cursor: "grab",
                        opacity: draggedCol === key ? 0.5 : 1,
                      } as React.CSSProperties,
                    };
                    const SORTABLE = {
                      arr: "arr",
                      stage: "stage",
                      confidence: "confidence",
                      owner: "owner",
                      expected: "expected",
                    } as Record<string, string>;
                    if (SORTABLE[key]) {
                      const col = ALL_COLUMNS.find((c) => c.key === key);
                      return (
                        <SortableHeader
                          key={key}
                          label={col?.label || key}
                          active={sortField === SORTABLE[key]}
                          dir={sortDir}
                          onSort={() => toggleSort(SORTABLE[key])}
                          align={key === "arr" ? "right" : "left"}
                          className="whitespace-nowrap"
                          {...dragProps}
                        />
                      );
                    }
                    const col = ALL_COLUMNS.find((c) => c.key === key);
                    const extraClass =
                      key === "blocker"
                        ? "min-w-[240px] max-w-[340px]"
                        : key === "blocked_on" || key === "deadline"
                          ? "min-w-[100px]"
                          : key === "owner"
                            ? "min-w-[140px]"
                            : "";
                    return (
                      <TableHead
                        key={key}
                        className={cn(
                          "h-auto py-2 px-3 font-semibold whitespace-nowrap text-foreground",
                          extraClass,
                        )}
                        {...dragProps}
                      >
                        {col?.label || key}
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && (
                  <TableRow>
                    <TableCell
                      colSpan={visibleColCount}
                      className="text-center text-muted-foreground py-8"
                    >
                      Loading…
                    </TableCell>
                  </TableRow>
                )}
                {!loading && sortedRows.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={visibleColCount}
                      className="text-center text-muted-foreground py-8"
                    >
                      No projects with expected go-live dates.
                    </TableCell>
                  </TableRow>
                )}
                {grouped.map(([group, rows]) => {
                  const collapsed = isGroupCollapsed(group);
                  return (
                    <React.Fragment key={group}>
                      <TableRow
                        className="cursor-pointer hover:bg-muted/20 border-b border-border/30"
                        onClick={() => toggleGroupCollapse(group)}
                      >
                        <TableCell className="py-2">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-foreground">{group}</span>
                            <Badge variant="secondary" className="font-bold text-2xs h-5">
                              {rows.length}
                            </Badge>
                            <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", collapsed && "-rotate-90")} />
                          </div>
                        </TableCell>
                        {visibleColumns.map((key) => (
                          <TableCell key={key} className="py-2 text-xs font-medium text-muted-foreground">
                            {key === "arr" ? formatArrCr(rows.reduce((sum, r) => sum + (r.arr ?? 0), 0)) : ""}
                          </TableCell>
                        ))}
                      </TableRow>
                      {!collapsed && rows.map((p) => {
                  const i = insights[p.id];
                  const isBlocked =
                    p.project_state === "blocked" || i?.confidence?.toLowerCase() === "low";
                  const conf = i?.confidence || "";
                  const blockerText = i?.blocker || "";
                  const isUrl = /^https?:\/\//i.test(blockerText);
                  const stage = stageOf(p.id);
                  return (
                    <TableRow
                      key={p.id}
                      onClick={() => openProjectInNewTab(p.id, "go-live")}
                      className={cn(
                        "cursor-pointer hover:bg-muted/40",
                        isBlocked && "bg-destructive/40",
                      )}
                    >
                      <TableCell
                        className={cn(
                          "font-medium whitespace-nowrap",
                          isBlocked && "text-destructive-strong",
                        )}
                        title={p.merchant_name}
                      >
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            openProjectInNewTab(p.id, "go-live");
                          }}
                          className="max-w-[220px] truncate text-left hover:text-primary hover:underline cursor-pointer"
                        >
                          {p.merchant_name}
                        </button>
                        <RiskBadge
                          projectId={p.id}
                          verdict={riskVerdicts[p.id]}
                          className="ml-1.5 align-middle"
                        />
                      </TableCell>
                      {visibleColumns.map((key) => {
                        switch (key) {
                          case "arr":
                            return (
                              <TableCell
                                key="arr"
                                className="text-right tabular-nums whitespace-nowrap"
                              >
                                {p.arr != null ? formatArrCr(p.arr) : "—"}
                              </TableCell>
                            );
                          case "stage":
                            return (
                              <TableCell key="stage" className="whitespace-nowrap">
                                <span
                                  className={cn(
                                    "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
                                    STAGE_BADGE[stage] || "bg-navy text-navy-foreground",
                                  )}
                                >
                                  {funnelStageLabels[stage] || "—"}
                                </span>
                              </TableCell>
                            );
                          case "status":
                            return (
                              <TableCell key="status" className="whitespace-nowrap">
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={(e) => e.stopPropagation()}
                                      className="focus:outline-none focus:ring-2 focus:ring-ring rounded"
                                    >
                                      <Badge
                                        className={cn(
                                          "text-xs px-1.5 py-0 cursor-pointer inline-flex items-center gap-0.5",
                                          projectStateColors[p.project_state as ProjectState] || "",
                                        )}
                                      >
                                        {projectStateLabels[p.project_state as ProjectState] || "—"}
                                        <ChevronDown className="h-2.5 w-2.5" />
                                      </Badge>
                                    </button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="start" className="w-40">
                                    {(Object.keys(projectStateLabels) as ProjectState[]).map((s) => {
                                      const fp = fullById[p.id];
                                      return (
                                        <DropdownMenuItem
                                          key={s}
                                          disabled={s === p.project_state}
                                          onClick={() => {
                                            if (!fp) return;
                                            updateProject({ ...fp, projectState: s });
                                            toast.success(`State changed to ${projectStateLabels[s]}`);
                                            load();
                                          }}
                                          className="text-xs"
                                        >
                                          <Badge className={cn("text-2xs px-1.5 py-0 mr-2", projectStateColors[s])}>
                                            {projectStateLabels[s]}
                                          </Badge>
                                        </DropdownMenuItem>
                                      );
                                    })}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </TableCell>
                            );
                          case "blocker":
                            return (
                              <TableCell key="blocker" className="align-top max-w-[340px]">
                                {isUrl ? (
                                  <a
                                    href={blockerText.split(" ")[0]}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 underline break-all"
                                  >
                                    <span>
                                      {blockerText
                                        .split(" — ")[0]
                                        .replace(/^https?:\/\/[^/]+\/browse\//, "")}
                                    </span>
                                    <ExternalLink className="h-3 w-3 shrink-0" />
                                  </a>
                                ) : (
                                  <textarea
                                    value={blockerText}
                                    ref={(el) => {
                                      if (el) {
                                        el.style.height = "auto";
                                        el.style.height = `${el.scrollHeight}px`;
                                      }
                                    }}
                                    onChange={(e) => {
                                      setInsights((prev) => ({
                                        ...prev,
                                        [p.id]: {
                                          ...(prev[p.id] || ({} as any)),
                                          blocker: e.target.value,
                                        },
                                      }));
                                      e.currentTarget.style.height = "auto";
                                      e.currentTarget.style.height =
                                        e.currentTarget.scrollHeight + "px";
                                    }}
                                    onBlur={(e) => updateInsight(p.id, "blocker", e.target.value)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="w-full min-h-[28px] resize-none whitespace-pre-wrap break-words border-0 bg-transparent focus-visible:ring-1 px-2 py-1 text-xs leading-4 rounded-sm overflow-hidden"
                                    placeholder="—"
                                    rows={1}
                                  />
                                )}
                              </TableCell>
                            );
                          case "blocked_on":
                            return (
                              <TableCell key="blocked_on" className="align-top">
                                <textarea
                                  value={i?.blocked_on || ""}
                                  onChange={(e) => {
                                    setInsights((prev) => ({
                                      ...prev,
                                      [p.id]: {
                                        ...(prev[p.id] || ({} as any)),
                                        blocked_on: e.target.value,
                                      },
                                    }));
                                    e.currentTarget.style.height = "auto";
                                    e.currentTarget.style.height =
                                      e.currentTarget.scrollHeight + "px";
                                  }}
                                  onBlur={(e) => updateInsight(p.id, "blocked_on", e.target.value)}
                                  onClick={(e) => e.stopPropagation()}
                                  className="w-full min-h-[28px] resize-none whitespace-pre-wrap break-words border-0 bg-transparent focus-visible:ring-1 px-2 py-1 text-xs leading-4 rounded-sm overflow-hidden"
                                  placeholder="—"
                                  rows={1}
                                />
                              </TableCell>
                            );
                          case "deadline":
                            return (
                              <TableCell key="deadline" className="align-top">
                                <textarea
                                  value={i?.deadline || ""}
                                  onChange={(e) => {
                                    setInsights((prev) => ({
                                      ...prev,
                                      [p.id]: {
                                        ...(prev[p.id] || ({} as any)),
                                        deadline: e.target.value,
                                      },
                                    }));
                                    e.currentTarget.style.height = "auto";
                                    e.currentTarget.style.height =
                                      e.currentTarget.scrollHeight + "px";
                                  }}
                                  onBlur={(e) => updateInsight(p.id, "deadline", e.target.value)}
                                  onClick={(e) => e.stopPropagation()}
                                  className="w-full min-h-[28px] resize-none whitespace-pre-wrap break-words border-0 bg-transparent focus-visible:ring-1 px-2 py-1 text-xs leading-4 rounded-sm overflow-hidden"
                                  placeholder="—"
                                  rows={1}
                                />
                              </TableCell>
                            );
                          case "confidence":
                            return (
                              <TableCell
                                key="confidence"
                                className="whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Select
                                  value={conf}
                                  onValueChange={(v) => updateInsight(p.id, "confidence", v)}
                                >
                                  <SelectTrigger
                                    className={cn(
                                      "h-7 border-0 bg-transparent w-[100px] px-2",
                                      conf && CONF_BADGE[conf],
                                      conf && "rounded-md font-medium",
                                    )}
                                  >
                                    <SelectValue placeholder="—" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="High">High</SelectItem>
                                    <SelectItem value="Medium">Medium</SelectItem>
                                    <SelectItem value="Low">Low</SelectItem>
                                  </SelectContent>
                                </Select>
                              </TableCell>
                            );
                          case "owner":
                            return (
                              <TableCell
                                key="owner"
                                className="whitespace-nowrap"
                                title={owners[p.assigned_owner || ""] || ""}
                              >
                                <div className="max-w-[160px] truncate">
                                  {owners[p.assigned_owner || ""] || "—"}
                                </div>
                              </TableCell>
                            );
                          case "expected":
                            return (
                              <TableCell key="expected" className="whitespace-nowrap tabular-nums">
                                {dateLabel(p.expected_go_live_date)}
                                {fullProjects.find((fp) => fp.id === p.id)?.dates
                                  ?.expectedGoLiveDateIsDerived && (
                                  <span
                                    className="ml-1 text-2xs text-muted-foreground"
                                    title="Estimated from the latest checklist due date — no go-live date has been set on this project"
                                  >
                                    est.
                                  </span>
                                )}
                              </TableCell>
                            );
                          default: {
                            if (key.startsWith("custom_field_")) {
                              const cfId = key.replace("custom_field_", "");
                              return (
                                <TableCell key={key} className="whitespace-nowrap">
                                  {customValuesMap[p.id]?.[cfId] || "—"}
                                </TableCell>
                              );
                            }
                            return (
                              <TableCell key={key} className="whitespace-nowrap">
                                {systemValue(p.id, key)}
                              </TableCell>
                            );
                          }
                        }
                      })}
                    </TableRow>
                  );
                })}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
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
