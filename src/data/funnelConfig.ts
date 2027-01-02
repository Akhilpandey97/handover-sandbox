import type { Project } from "@/data/projectsData";

export type FunnelMatchType =
  "project_state" | "all_completed" | "any_completed" | "none_completed";

export interface FunnelStageRule {
  id: string;
  label: string;
  matchType: FunnelMatchType;
  /** used when matchType === "project_state" */
  projectStates?: string[];
  /** checklist item titles (case-insensitive "contains" match) */
  titles?: string[];
  /** Controls the visual order in the stage stepper / bar (independent of rule priority). */
  displayOrder?: number;
}

export const FUNNEL_MATCH_LABELS: Record<FunnelMatchType, string> = {
  project_state: "Project state is one of",
  all_completed: "All these checklist items are completed",
  any_completed: "Any of these checklist items is completed",
  none_completed: "None of these checklist items are completed",
};

export const FUNNEL_SETTINGS_KEY = "funnel_stages_config";

export const DEFAULT_FUNNEL_STAGES: FunnelStageRule[] = [];

const titleCompleted = (project: Project, needle: string): boolean => {
  const items = project.checklist.filter((c) => !c.isTask);
  const item = items.find((i) => i.title.toLowerCase().includes(needle.toLowerCase()));
  return !!item && (!!item.completed || item.status === "done");
};

export const matchesFunnelRule = (project: Project, rule: FunnelStageRule): boolean => {
  const titles = rule.titles || [];
  switch (rule.matchType) {
    case "project_state":
      return (rule.projectStates || []).includes(project.projectState as string);
    case "all_completed":
      if (titles.length === 0) return false;
      return titles.every((t) => titleCompleted(project, t));
    case "any_completed":
      return titles.some((t) => titleCompleted(project, t));
    case "none_completed":
      return !titles.some((t) => titleCompleted(project, t));
    default:
      return false;
  }
};

/** Evaluates all rules in display order; the highest matching stage wins. */
export const resolveFunnelStage = (
  project: Project,
  stages: FunnelStageRule[] = DEFAULT_FUNNEL_STAGES,
): string => {
  const sorted = [...stages].sort(
    (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0),
  );
  let lastMatch: string | null = null;
  for (const s of sorted) {
    if (matchesFunnelRule(project, s)) lastMatch = s.id;
  }
  return lastMatch ?? "none";
};

export const parseFunnelStages = (raw: string | null | undefined): FunnelStageRule[] => {
  if (!raw) return DEFAULT_FUNNEL_STAGES;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as FunnelStageRule[];
  } catch {
    /* fall through to defaults */
  }
  return DEFAULT_FUNNEL_STAGES;
};

/**
 * Runtime registry so the (non-hook) helpers in projectsData.ts can resolve
 * stages using the tenant's configuration. Populated by useFunnelConfig().
 */
let ACTIVE_STAGES: FunnelStageRule[] = DEFAULT_FUNNEL_STAGES;

export const setActiveFunnelStages = (stages: FunnelStageRule[]) => {
  if (Array.isArray(stages) && stages.length > 0) ACTIVE_STAGES = stages;
};

export const getActiveFunnelStages = (): FunnelStageRule[] => ACTIVE_STAGES;

/** Stages sorted by displayOrder for visual rendering (stepper, bar, filters). */
export const getFunnelStagesInDisplayOrder = (): FunnelStageRule[] => {
  const stages = [...ACTIVE_STAGES];
  return stages.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
};

const STAGE_COLOR_PALETTE = [
  "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
  "bg-warning-soft text-warning-strong",
  "bg-info-soft text-info-strong",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300",
  "bg-violet-100 text-violet-700 dark:bg-violet-900 dark:text-violet-300",
  "bg-success-soft text-success-strong",
  "bg-rose-100 text-rose-700 dark:bg-rose-900 dark:text-rose-300",
  "bg-cyan-100 text-cyan-700 dark:bg-cyan-900 dark:text-cyan-300",
  "bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300",
  "bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-300",
];

export const getStageBadgeColor = (stageId: string): string => {
  const sorted = getFunnelStagesInDisplayOrder();
  const idx = sorted.findIndex((s) => s.id === stageId);
  if (idx === -1) return "bg-muted text-muted-foreground";
  return STAGE_COLOR_PALETTE[idx % STAGE_COLOR_PALETTE.length];
};
