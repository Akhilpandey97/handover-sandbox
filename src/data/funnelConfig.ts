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
  const trace: string[] = [];
  for (const s of sorted) {
    const matched = matchesFunnelRule(project, s);
    if (matched) lastMatch = s.id;
    trace.push(`${s.label}(d${s.displayOrder ?? "?"}):${matched}`);
  }
  const result = lastMatch ?? "none";
  const items = project.checklist.filter((c) => !c.isTask);
  const incomplete = items.filter((c) => !c.completed && c.status !== "done");
  console.log(
    `[resolve] ${project.merchantName} → ${result} | ${trace.join(", ")}` +
    (incomplete.length > 0 ? ` | NOT done: ${incomplete.map((c) => c.title).join("; ")}` : " | all done"),
  );
  return result;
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
