import { useMemo, useState } from "react";
import { formatArrCr } from "@/lib/arr";
import { createPortal } from "react-dom";
import { useProjects } from "@/contexts/ProjectContext";
import { useLabels } from "@/contexts/LabelsContext";
import { useCustomFields, useAllCustomFieldValues } from "@/hooks/useCustomFields";
import {
  Project,
  ProjectState,
  projectStateLabels,
  getProjectFunnelStage,
  funnelStageLabels,
  FunnelStage,
} from "@/data/projectsData";
import { KanbanCard } from "./KanbanCard";
import { useProjectRiskVerdicts } from "@/hooks/useProjectRiskVerdicts";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const KANBAN_FIELD_OPTIONS = [
  { key: "funnelStage", label: "Project Stage" },
  { key: "projectState", label: "Project State" },
  { key: "currentOwnerTeam", label: "Current Team" },
  { key: "platform", label: "Platform" },
  { key: "category", label: "Category" },
  { key: "currentResponsibility", label: "Responsibility" },
  { key: "assignedOwnerName", label: "Assigned Owner" },
];

const FUNNEL_ORDER: FunnelStage[] = ["sales", "pre_integration", "under_integration", "live"];

const COLUMN_ORDER_KEY = "kanban_column_order";
const FUNNEL_STAGE_STYLES: Record<
  FunnelStage,
  { text: string; bar: string; bg: string; ring: string }
> = {
  sales: { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
  pre_integration: {
    text: "text-foreground",
    bar: "bg-border",
    bg: "bg-muted/30",
    ring: "ring-border",
  },
  under_integration: {
    text: "text-foreground",
    bar: "bg-border",
    bg: "bg-muted/30",
    ring: "ring-border",
  },
  live: { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
  none: { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
};

const STATE_STYLES: Record<string, { text: string; bar: string; bg: string; ring: string }> = {
  not_started: {
    text: "text-foreground",
    bar: "bg-border",
    bg: "bg-muted/30",
    ring: "ring-border",
  },
  in_progress: {
    text: "text-foreground",
    bar: "bg-border",
    bg: "bg-muted/30",
    ring: "ring-border",
  },
  on_hold: { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
  blocked: { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
  live: { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
};

const STATE_ARR_STYLES: Record<string, { text: string; bg: string; ring: string }> = {
  not_started: {
    text: "text-slate-700 dark:text-slate-300",
    bg: "bg-slate-100 dark:bg-slate-800",
    ring: "ring-slate-300 dark:ring-slate-600",
  },
  in_progress: { text: "text-info-strong", bg: "bg-info-soft", ring: "ring-info/30" },
  on_hold: { text: "text-warning-strong", bg: "bg-warning-soft", ring: "ring-warning/30" },
  blocked: {
    text: "text-destructive-strong",
    bg: "bg-destructive-soft",
    ring: "ring-destructive/30",
  },
  live: { text: "text-success-strong", bg: "bg-success-soft", ring: "ring-success/30" },
};

const STAGE_STYLES: Record<string, { text: string; bar: string; bg: string; ring: string }> = {
  mint: { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
  integration: {
    text: "text-foreground",
    bar: "bg-border",
    bg: "bg-muted/30",
    ring: "ring-border",
  },
  ms: { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
  completed: { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
};

const FALLBACK_STYLES = [
  { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
  { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
  { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
  { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
  { text: "text-foreground", bar: "bg-border", bg: "bg-muted/30", ring: "ring-border" },
];

function getFieldValue(
  project: Project,
  field: string,
  customValuesMap?: Record<string, Record<string, string>>,
): string {
  switch (field) {
    case "funnelStage":
      return getProjectFunnelStage(project);
    case "projectState":
      return project.projectState;
    case "currentStage":
      return project.currentStage;
    case "currentOwnerTeam":
      return project.currentOwnerTeam;
    case "platform":
      return project.platform || "Unknown";
    case "category":
      return project.category || "Uncategorized";
    case "currentResponsibility":
      return project.currentResponsibility;
    case "assignedOwnerName":
      return project.assignedOwnerName || "Unassigned";
    default:
      if (field.startsWith("custom_field_") && customValuesMap) {
        const fieldId = field.replace("custom_field_", "");
        return customValuesMap[project.id]?.[fieldId] || "Unset";
      }
      return project.projectState;
  }
}

function getFieldLabel(value: string, field: string, labels: any): string {
  switch (field) {
    case "funnelStage":
      return funnelStageLabels[value as FunnelStage] || value;
    case "projectState":
      return labels.stateLabels[value] || projectStateLabels[value as ProjectState] || value;
    case "currentStage":
      return labels.stageLabels[value] || value;
    case "currentOwnerTeam":
      return labels.teamLabels[value] || value;
    case "currentResponsibility":
      return labels.responsibilityLabels[value] || value;
    default:
      return value;
  }
}

function getColumnStyle(value: string, field: string) {
  if (field === "funnelStage")
    return FUNNEL_STAGE_STYLES[value as FunnelStage] || FUNNEL_STAGE_STYLES.none;
  if (field === "projectState") return STATE_STYLES[value] || FUNNEL_STAGE_STYLES.none;
  if (field === "currentStage") return STAGE_STYLES[value] || FUNNEL_STAGE_STYLES.none;
  const hash = value.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  return FALLBACK_STYLES[hash % FALLBACK_STYLES.length];
}

export const KanbanBoard = ({
  projectsOverride,
  toolbarContainer,
  searchQuery = "",
}: {
  projectsOverride?: Project[];
  toolbarContainer?: HTMLElement | null;
  searchQuery?: string;
} = {}) => {
  const { projects: allProjects } = useProjects();
  const projects = projectsOverride ?? allProjects;
  const labels = useLabels();
  const { fields: customFields } = useCustomFields();
  const { verdicts: riskVerdicts } = useProjectRiskVerdicts();
  const [groupField, setGroupField] = useState("funnelStage");
  const [liveThisYearOnly, setLiveThisYearOnly] = useState(false);

  // Column arrangement, per grouping, remembered per browser.
  const [columnOrder, setColumnOrder] = useState<Record<string, string[]>>(() => {
    try {
      const saved = localStorage.getItem(COLUMN_ORDER_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [dragColumn, setDragColumn] = useState<string | null>(null);

  const activeProjects = useMemo(() => projects.filter((p) => !p.archived), [projects]);
  const projectIds = useMemo(() => activeProjects.map((p) => p.id), [activeProjects]);
  const { valuesMap: customValuesMap } = useAllCustomFieldValues(projectIds);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeProjects;
    return activeProjects.filter(
      (p) => p.merchantName?.toLowerCase().includes(q) || p.mid?.toLowerCase().includes(q),
    );
  }, [activeProjects, searchQuery]);

  const allFieldOptions = useMemo(() => {
    const customOptions = customFields.map((f) => ({
      key: `custom_field_${f.id}`,
      label: f.field_label,
    }));
    return [...KANBAN_FIELD_OPTIONS, ...customOptions];
  }, [customFields]);

  const handleColumnDragStart = (colKey: string) => setDragColumn(colKey);

  const handleColumnDragOver = (targetKey: string) => {
    if (!dragColumn || dragColumn === targetKey) return;
    const visible = columns.map((c) => c.key);
    setColumnOrder((prev) => {
      const current = prev[groupField] ?? visible;
      const next = [...current];
      const from = next.indexOf(dragColumn);
      const to = next.indexOf(targetKey);
      if (from === -1 || to === -1) return prev;
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      return { ...prev, [groupField]: next };
    });
  };

  const handleColumnDragEnd = () => {
    setDragColumn(null);
    setColumnOrder((current) => {
      try {
        localStorage.setItem(COLUMN_ORDER_KEY, JSON.stringify(current));
      } catch {
        /* private mode */
      }
      return current;
    });
  };

  const columns = useMemo(() => {
    const STATE_SORT_ORDER: Record<string, number> = {
      in_progress: 0,
      on_hold: 1,
      blocked: 2,
      not_started: 3,
      live: 4,
    };
    const groupMap = new Map<string, Project[]>();
    filteredProjects.forEach((p) => {
      const val = getFieldValue(p, groupField, customValuesMap);
      if (groupField === "funnelStage" && val === "none") return;
      const existing = groupMap.get(val) || [];
      existing.push(p);
      groupMap.set(val, existing);
    });

    const yearStart = `${new Date().getFullYear()}-01-01`;
    const todayStr = new Date().toISOString().slice(0, 10);

    const entries = Array.from(groupMap.entries()).map(([key, allGroupProjects]) => {
      const groupProjects =
        key === "live" && liveThisYearOnly
          ? allGroupProjects.filter((p) => {
              const d = p.dates?.goLiveDate || "";
              return !!d && d >= yearStart && d <= todayStr;
            })
          : allGroupProjects;
      const sorted = [...groupProjects].sort((a, b) => {
        const ao = STATE_SORT_ORDER[a.projectState] ?? 99;
        const bo = STATE_SORT_ORDER[b.projectState] ?? 99;
        if (ao !== bo) return ao - bo;
        return (b.arr ?? 0) - (a.arr ?? 0);
      });
      const arrByState: Record<string, number> = {};
      sorted.forEach((p) => {
        arrByState[p.projectState] = (arrByState[p.projectState] ?? 0) + (p.arr ?? 0);
      });
      return {
        key,
        label: getFieldLabel(key, groupField, labels),
        projects: sorted,
        arrByState,
        ...getColumnStyle(key, groupField),
      };
    });

    const savedColumns = columnOrder[groupField];
    if (savedColumns) {
      // A column added since the last drag keeps its default position at the end.
      const rank = (key: string) => {
        const i = savedColumns.indexOf(key);
        return i === -1 ? Number.MAX_SAFE_INTEGER : i;
      };
      return entries.sort((a, b) => rank(a.key) - rank(b.key));
    }
    if (groupField === "funnelStage") {
      return entries.sort(
        (a, b) =>
          FUNNEL_ORDER.indexOf(a.key as FunnelStage) - FUNNEL_ORDER.indexOf(b.key as FunnelStage),
      );
    }
    if (groupField === "projectState") {
      const STATE_COL_ORDER = ["not_started", "in_progress", "on_hold", "blocked", "live"];
      return entries.sort((a, b) => {
        const ai = STATE_COL_ORDER.indexOf(a.key);
        const bi = STATE_COL_ORDER.indexOf(b.key);
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      });
    }
    return entries.sort((a, b) => a.label.localeCompare(b.label));
  }, [filteredProjects, groupField, labels, customValuesMap, liveThisYearOnly, columnOrder]);

  const formatArr = (n: number) => formatArrCr(n);

  const standardOptions = allFieldOptions.filter((o) => !o.key.startsWith("custom_field_"));
  const customOptions = allFieldOptions.filter((o) => o.key.startsWith("custom_field_"));

  const labelize = (val: string, kind: "team" | "stage" | "state" | "responsibility") => {
    if (kind === "team") return labels.teamLabels[val] || val;
    if (kind === "stage") return labels.stageLabels[val] || val;
    if (kind === "state")
      return labels.stateLabels[val] || projectStateLabels[val as ProjectState] || val;
    if (kind === "responsibility") return labels.responsibilityLabels[val] || val;
    return val;
  };

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1.5">
        <Label className="text-xs text-muted-foreground whitespace-nowrap">Group By:</Label>
        <Select value={groupField} onValueChange={setGroupField}>
          <SelectTrigger className="h-8 text-xs w-[170px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {standardOptions.map((opt) => (
              <SelectItem key={opt.key} value={opt.key}>
                {opt.label}
              </SelectItem>
            ))}
            {customOptions.length > 0 && (
              <>
                <Separator className="my-1" />
                <div className="px-2 py-1 text-xs text-muted-foreground font-medium">
                  Custom Fields
                </div>
                {customOptions.map((opt) => (
                  <SelectItem key={opt.key} value={opt.key}>
                    {opt.label}
                  </SelectItem>
                ))}
              </>
            )}
          </SelectContent>
        </Select>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col gap-2">
      {toolbarContainer ? createPortal(toolbar, toolbarContainer) : toolbar}

      {/* Board */}
      <div className="flex gap-3 w-full flex-1 min-h-0 overflow-x-auto pb-2">
        {columns.map((col) => (
          <div
            key={col.key}
            // The whole column is the drop target so the header strip does not
            // have to be hit precisely; guarded so only a column drag counts.
            onDragOver={(e) => {
              if (dragColumn) {
                e.preventDefault();
                handleColumnDragOver(col.key);
              }
            }}
            className={cn(
              "flex-1 min-w-[260px] flex flex-col h-full",
              dragColumn === col.key && "opacity-60",
            )}
          >
            <div
              className={cn(
                "rounded-lg border bg-card shadow-sm flex flex-col h-full overflow-hidden ring-1",
                col.ring,
              )}
            >
              <div className={cn("h-1 w-full", col.bar)} />
              <div
                draggable
                onDragStart={() => handleColumnDragStart(col.key)}
                onDragEnd={handleColumnDragEnd}
                title="Drag to reorder columns"
                className={cn(
                  "flex items-center justify-between gap-2 px-3 py-2.5 border-b cursor-grab active:cursor-grabbing",
                  col.bg,
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      "font-semibold text-xs tracking-tight truncate min-w-0",
                      col.text,
                    )}
                  >
                    {col.label}
                  </span>
                  {col.key === "live" && (
                    <label
                      className="flex items-center gap-1 cursor-pointer shrink-0"
                      title={`Only accounts that went live since Jan ${new Date().getFullYear()}`}
                    >
                      <input
                        type="checkbox"
                        checked={liveThisYearOnly}
                        onChange={(e) => setLiveThisYearOnly(e.target.checked)}
                        className="h-3 w-3"
                      />
                      <span className="text-2xs text-muted-foreground whitespace-nowrap">
                        This year
                      </span>
                    </label>
                  )}
                </div>
                <div className="flex items-center gap-1 flex-nowrap justify-end shrink-0">
                  {(["in_progress", "on_hold", "blocked", "not_started", "live"] as const).map(
                    (st) => {
                      const amt = col.arrByState[st];
                      if (!amt) return null;
                      const s = STATE_ARR_STYLES[st];
                      return (
                        <span
                          key={st}
                          title={`${labelize(st, "state")} ${labels.getLabel("field_arr")}`}
                          className={cn(
                            "text-2xs font-semibold px-1.5 py-0.5 rounded ring-1 whitespace-nowrap",
                            s.bg,
                            s.text,
                            s.ring,
                          )}
                        >
                          {formatArr(amt)}
                        </span>
                      );
                    },
                  )}
                  <Badge variant="secondary" className="font-bold text-2xs h-5 ml-1">
                    {col.projects.length}
                  </Badge>
                </div>
              </div>
              <ScrollArea className="flex-1">
                <div className="space-y-2 p-2.5">
                  {col.projects.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-8">No projects</p>
                  ) : (
                    col.projects.map((project) => (
                      <KanbanCard
                        key={project.id}
                        project={project}
                        riskVerdict={riskVerdicts[project.id]}
                      />
                    ))
                  )}
                </div>
              </ScrollArea>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
