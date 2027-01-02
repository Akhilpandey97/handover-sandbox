import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLabelsOptional } from "@/contexts/LabelsContext";
import { tenantScope } from "@/lib/tenant-scope";
import { toast } from "sonner";
import { fireWebhook } from "@/lib/dispatch-webhook";
import type {
  Project,
  ProjectChecklist,
  ResponsibilityLog,
  ChecklistResponsibilityLog,
  TransferRecord,
  ResponsibilityParty,
  ProjectStage,
  ProjectState,
} from "@/data/projectsData";
import type { TeamRole } from "@/data/teams";
import { SYSTEM_TEAMS } from "@/hooks/useTeams";
import { sendNotification } from "@/utils/sendNotification";
import { logActivity } from "@/hooks/useActivityLogs";

async function fetchTeamPipeline(tenantId: string): Promise<string[]> {
  const { data } = await supabase
    .from("teams")
    .select("slug, sort_order")
    .eq("tenant_id", tenantId)
    .order("sort_order");
  if (data && data.length > 0) return data.map((t: any) => t.slug);
  return SYSTEM_TEAMS.map((t) => t.slug);
}

function pipelineNextTeam(pipeline: string[], current: string): string | null {
  const idx = pipeline.indexOf(current);
  return idx >= 0 && idx < pipeline.length - 1 ? pipeline[idx + 1] : null;
}

function pipelinePrevTeam(pipeline: string[], current: string): string | null {
  const idx = pipeline.indexOf(current);
  return idx > 0 ? pipeline[idx - 1] : null;
}

// Transform database row to Project type
const transformDbProject = (row: any): Project => ({
  id: row.id,
  merchantName: row.merchant_name,
  mid: row.mid,
  platform: row.platform || "Custom",
  arr: Number(row.arr) || 0,
  txnsPerDay: row.txns_per_day || 0,
  aov: Number(row.aov) || 0,
  category: row.category || "",
  currentStage: row.current_stage as ProjectStage,
  currentOwnerTeam: row.current_owner_team as TeamRole,
  teamHistory: (row.team_history as string[]) || [row.current_owner_team].filter(Boolean),
  pendingAcceptance: row.pending_acceptance || false,
  goLivePercent: row.go_live_percent || 0,
  links: {
    brandUrl: row.brand_url || "",
    jiraLink: row.jira_link || "",
    brdLink: row.brd_link || "",
    mintChecklistLink: row.mint_checklist_link || "",
    integrationChecklistLink: row.integration_checklist_link || "",
    sowLink: row.sow_link || "",
  },
  dates: {
    kickOffDate: row.kick_off_date,
    goLiveDate: row.go_live_date || undefined,
    expectedGoLiveDate: row.expected_go_live_date || undefined,
    // Automatic until a person takes ownership of the date.
    expectedGoLiveDateIsDerived: !(row as any).expected_go_live_is_manual,
  },
  notes: {
    mintNotes: row.mint_notes || "",
    projectNotes: row.project_notes || "",
    currentStageComment: row.current_stage_comment || "",
    stage2Comment: row.stage2_comment || "",
    opsComment: (row as any).ops_comment || "",
  },
  transferHistory: row.transfer_history || [],
  checklist: row.checklist_items || [],
  salesSpoc: row.sales_spoc || "",
  integrationType: row.integration_type || "Standard",
  pgOnboarding: row.pg_onboarding || "",
  currentResponsibility: (row.current_responsibility as ResponsibilityParty) || "neutral",
  responsibilityLog: row.responsibility_logs || [],
  assignedOwner: row.assigned_owner || undefined,
  projectState: (row.project_state as ProjectState) || "not_started",
  assignedOwnerName: row.assigned_owner_name || undefined,
  archived: (row as any).archived || false,
  archivedAt: (row as any).archived_at || undefined,
  contactEmail: (row as any).contact_email || undefined,
  configId: (row as any).config_id || undefined,
  updatedAt: row.updated_at || undefined,
  sandboxMid: (row as any).sandbox_mid || undefined,
  sandboxAppId: (row as any).sandbox_app_id || undefined,
  sandboxAppSecret: (row as any).sandbox_app_secret || undefined,
  sandboxBaseUrl: (row as any).sandbox_base_url || undefined,
  sandboxConfigId: (row as any).sandbox_config_id || undefined,
  prodMid: (row as any).prod_mid || undefined,
  prodAppId: (row as any).prod_app_id || undefined,
  prodAppSecret: (row as any).prod_app_secret || undefined,
  prodBaseUrl: (row as any).prod_base_url || undefined,
  prodConfigId: (row as any).prod_config_id || undefined,
  faqHelp: Array.isArray((row as any).faq_help) ? (row as any).faq_help : [],
  paymentSimulatorLink: (row as any).payment_simulator_link || undefined,
  checklistSetId: (row as any).checklist_set_id || null,
});

// Transform checklist item from database
const transformDbChecklistItem = (row: any): ProjectChecklist => ({
  id: row.id,
  title: row.title,
  completed: row.completed || false,
  completedBy: row.completed_by || undefined,
  completedAt: row.completed_at || undefined,
  stage: row.stage ?? null,
  ownerTeam: (row.owner_team || "").toLowerCase() as TeamRole,
  currentResponsibility: (row.current_responsibility as ResponsibilityParty) || "neutral",
  responsibilityLog: row.responsibility_logs || [],
  comment: row.comment || undefined,
  commentBy: row.comment_by || undefined,
  commentAt: row.comment_at || undefined,
  isTask: row.is_task || false,
  dueDate: row.due_date || undefined,
  startDate: row.start_date || undefined,
  status: (row.status as 'todo' | 'in_progress' | 'blocked' | 'done') || 'todo',
  slaDays: row.sla_days ?? undefined,
  dependsOn: Array.isArray(row.depends_on) && row.depends_on.length > 0 ? row.depends_on : undefined,
  sort_order: row.sort_order ?? 0,
  isClientVisible: row.is_client_visible ?? null,
});

// Optimistic-cache helpers: the projects query key is ["projects", userId],
// so mutations must write to every matching entry, not the bare ["projects"] key.
const restoreProjectsCache = (
  queryClient: ReturnType<typeof useQueryClient>,
  previous: Array<[readonly unknown[], unknown]>,
) => {
  previous.forEach(([key, data]) => queryClient.setQueryData(key, data));
};

// Fetch all projects with related data
/**
 * Ask the server to run any workflows waiting on this change.
 *
 * The database trigger has already queued the event, so this only decides how
 * soon a rule fires — never whether it does. A failure here is logged and
 * swallowed: the queue still holds the event for the next drain.
 */
const runWorkflows = async () => {
  try {
    const { data: session } = await supabase.auth.getSession();
    const token = session?.session?.access_token;
    if (!token) return;
    const res = await fetch("/api/public/run-workflows", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    });
    // A rule that fired changed the project after the mutation had already
    // refreshed the cache, so its effect would otherwise stay invisible until
    // something else refetched.
    const body = await res.json().catch(() => ({}));
    return Boolean(body?.fired);
  } catch (err) {
    console.warn("Could not run workflows now; they will run on the next drain.", err);
  }
  return false;
};

export const useProjectsQuery = () => {
  const { currentUser } = useAuth();

  return useQuery({
    // The tenant is part of the key so a support session never shows another
    // workspace's cached projects.
    queryKey: ["projects", currentUser?.tenantId, currentUser?.id],
    enabled: !!currentUser,
    staleTime: 3 * 60_000, // 3 min — this pulls 5 tables, keep DB IO low
    gcTime: 15 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const PAGE_SIZE = 1000;
      // Every read below is limited to the workspace being worked in. RLS lets
      // super admins read every tenant, so relying on it mixed workspaces together.
      const tenantId = tenantScope(currentUser?.tenantId);

      const fetchAllChecklistItems = async () => {
        const all: any[] = [];
        for (let from = 0; ; from += PAGE_SIZE) {
          const { data, error } = await supabase
            .from("checklist_items")
            .select("*")
            .eq("tenant_id", tenantId)
            // IMPORTANT: ordering only by sort_order will group many projects together and,
            // combined with the 1000-row limit, can drop later checklist rows (e.g. Integration).
            .order("project_id", { ascending: true })
            .order("sort_order", { ascending: true })
            .order("id", { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

          if (error) throw error;
          all.push(...(data || []));
          if (!data || data.length < PAGE_SIZE) break;
        }
        return all;
      };

      // Fetch projects
      const { data: projects, error: projectsError } = await supabase
        .from("projects")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false });

      if (projectsError) throw projectsError;

      const { data: credentialRows } = await supabase
        .from("project_credentials")
        .select("*")
        .eq("tenant_id", tenantId);
      const credentialsByProject = new Map(
        (credentialRows ?? []).map((row) => [row.project_id, row]),
      );

      // Fetch profiles for owner name lookup
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, name")
        .eq("tenant_id", tenantId);
      const profileMap = new Map<string, string>();
      profiles?.forEach((p) => profileMap.set(p.id, p.name));

      // Fetch all checklist items (paginated to avoid 1000-row limit dropping Integration rows)
      const checklistItems = await fetchAllChecklistItems();

      // Fetch project responsibility logs
      const { data: projectLogs, error: projectLogsError } = await supabase
        .from("project_responsibility_logs")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("started_at", { ascending: true });

      if (projectLogsError) throw projectLogsError;

      // Fetch checklist responsibility logs
      const { data: checklistLogs, error: checklistLogsError } = await supabase
        .from("checklist_responsibility_logs")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("started_at", { ascending: true });

      if (checklistLogsError) throw checklistLogsError;

      // Fetch transfer history
      const { data: transfers, error: transfersError } = await supabase
        .from("transfer_history")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("transferred_at", { ascending: true });

      if (transfersError) throw transfersError;

      // Group data by project
      const checklistByProject = new Map<string, any[]>();
      const logsByProject = new Map<string, any[]>();
      const logsByChecklist = new Map<string, any[]>();
      const transfersByProject = new Map<string, any[]>();

      // Pre-group checklist logs by checklist_item_id for O(1) lookup
      const checklistLogsByItem = new Map<string, any[]>();
      checklistLogs?.forEach((log) => {
        const logs = checklistLogsByItem.get(log.checklist_item_id) || [];
        logs.push({
          id: log.id,
          party: log.party,
          startedAt: log.started_at,
          endedAt: log.ended_at || undefined,
        });
        checklistLogsByItem.set(log.checklist_item_id, logs);
      });

      checklistItems?.forEach((item) => {
        const projectChecklists = checklistByProject.get(item.project_id) || [];
        projectChecklists.push({
          ...item,
          responsibility_logs: checklistLogsByItem.get(item.id) || [],
        });
        checklistByProject.set(item.project_id, projectChecklists);
      });

      projectLogs?.forEach((log) => {
        const logs = logsByProject.get(log.project_id) || [];
        logs.push({
          id: log.id,
          party: log.party,
          startedAt: log.started_at,
          endedAt: log.ended_at || undefined,
          stage: log.stage,
        });
        logsByProject.set(log.project_id, logs);
      });

      transfers?.forEach((transfer) => {
        const projectTransfers = transfersByProject.get(transfer.project_id) || [];
        projectTransfers.push({
          id: transfer.id,
          fromTeam: transfer.from_team,
          toTeam: transfer.to_team,
          transferredBy: transfer.transferred_by,
          acceptedBy: transfer.accepted_by || undefined,
          transferredAt: transfer.transferred_at,
          acceptedAt: transfer.accepted_at || undefined,
          notes: transfer.notes || undefined,
        });
        transfersByProject.set(transfer.project_id, projectTransfers);
      });

      // Transform and combine
      return (projects || []).map((project) => {
        const checklistForProject = checklistByProject.get(project.id) || [];
        const items = checklistForProject.map(transformDbChecklistItem);
        // Expected Go-Live is stored, not derived here: the database keeps it in
        // step with the checklist until somebody sets the date themselves.
        return transformDbProject({
          ...project,
          ...(credentialsByProject.get(project.id) ?? {}),
          checklist_items: items,
          responsibility_logs: logsByProject.get(project.id) || [],
          transfer_history: transfersByProject.get(project.id) || [],
          assigned_owner_name: project.assigned_owner
            ? profileMap.get(project.assigned_owner)
            : undefined,
        });
      });
    },
  });
};

// Add project mutation
export const useAddProject = () => {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();

  return useMutation({
    mutationFn: async (project: Project) => {
      // Insert project with tenant_id from current user
      const { data: newProject, error: projectError } = await supabase
        .from("projects")
        .insert({
          merchant_name: project.merchantName,
          mid: project.mid,
          platform: project.platform,
          arr: project.arr,
          txns_per_day: project.txnsPerDay,
          aov: project.aov,
          category: project.category,
          current_stage: project.currentStage,
          current_owner_team: project.currentOwnerTeam,
          pending_acceptance: project.pendingAcceptance,
          go_live_percent: project.goLivePercent,
          brand_url: project.links.brandUrl,
          jira_link: project.links.jiraLink,
          brd_link: project.links.brdLink,
          mint_checklist_link: project.links.mintChecklistLink,
          integration_checklist_link: project.links.integrationChecklistLink,
          sow_link: project.links.sowLink,
          kick_off_date: project.dates.kickOffDate,
          go_live_date: project.dates.goLiveDate,
          expected_go_live_date: project.dates.expectedGoLiveDate,
          mint_notes: project.notes.mintNotes,
          project_notes: project.notes.projectNotes,
          current_stage_comment: project.notes.currentStageComment,
          stage2_comment: project.notes.stage2Comment,
          sales_spoc: project.salesSpoc,
          integration_type: project.integrationType,
          pg_onboarding: project.pgOnboarding,
          current_responsibility: project.currentResponsibility,
          project_state: project.projectState,
          contact_email: project.contactEmail || null,
          config_id: project.configId || null,
          tenant_id: currentUser?.tenantId || null,
          checklist_set_id: project.checklistSetId || null,
        })
        .select()
        .single();

      if (projectError) throw projectError;

      // Checklist items are seeded automatically by the database trigger on projects insert.
      // If presales excluded specific items during scope review, remove them now.
      if (project.checklistExclusions && project.checklistExclusions.length > 0) {
        await supabase
          .from("checklist_items")
          .delete()
          .eq("project_id", newProject.id)
          .in("title", project.checklistExclusions);
      }

      // Insert initial responsibility log
      if (project.responsibilityLog.length > 0) {
        const logsToInsert = project.responsibilityLog.map((log) => ({
          project_id: newProject.id,
          party: log.party,
          stage: log.stage,
          started_at: log.startedAt,
          ended_at: log.endedAt || null,
          tenant_id: currentUser?.tenantId || null,
        }));

        const { error: logError } = await supabase
          .from("project_responsibility_logs")
          .insert(logsToInsert);

        if (logError) throw logError;
      }

      return newProject;
    },
    onSuccess: (newProject) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project created successfully");
      void runWorkflows().then((fired) => {
        if (fired) queryClient.invalidateQueries({ queryKey: ["projects"] });
      });
      logActivity({
        action_type: "user",
        category: "project",
        description: `Created project "${newProject.merchant_name}"`,
        entity_type: "project",
        entity_id: newProject.id,
      });
      fireWebhook("project.created", {
        project_id: newProject.id,
        merchant_name: newProject.merchant_name,
      });
    },
    onError: (error) => {
      console.error("Error creating project:", error);
      toast.error("Failed to create project");
    },
  });
};

// Diff helper for project updates
const diffProject = (
  oldP: Project | undefined,
  newP: Project,
): { field: string; from: string; to: string }[] => {
  if (!oldP) return [];
  const changes: { field: string; from: string; to: string }[] = [];
  const check = (label: string, oldVal: any, newVal: any) => {
    const o = oldVal == null ? "" : String(oldVal);
    const n = newVal == null ? "" : String(newVal);
    if (o !== n) changes.push({ field: label, from: o, to: n });
  };
  check("Customer Name", oldP.merchantName, newP.merchantName);
  check("MID", oldP.mid, newP.mid);
  check("Platform", oldP.platform, newP.platform);
  check("ARR", oldP.arr, newP.arr);
  check("Txns/Day", oldP.txnsPerDay, newP.txnsPerDay);
  check("AOV", oldP.aov, newP.aov);
  check("Category", oldP.category, newP.category);
  check("Stage", oldP.currentStage, newP.currentStage);
  check("Owner Team", oldP.currentOwnerTeam, newP.currentOwnerTeam);
  check("Project State", oldP.projectState, newP.projectState);
  check("Go-Live %", oldP.goLivePercent, newP.goLivePercent);
  check("Sales SPOC", oldP.salesSpoc, newP.salesSpoc);
  check("Integration Type", oldP.integrationType, newP.integrationType);
  check("PG Onboarding", oldP.pgOnboarding, newP.pgOnboarding);
  check("Responsibility", oldP.currentResponsibility, newP.currentResponsibility);
  check("Contact Email", oldP.contactEmail, newP.contactEmail);
  check("Kick Off Date", oldP.dates.kickOffDate, newP.dates.kickOffDate);
  check("Go-Live Date", oldP.dates.goLiveDate, newP.dates.goLiveDate);
  check("Expected Go-Live", oldP.dates.expectedGoLiveDate, newP.dates.expectedGoLiveDate);
  check("Brand URL", oldP.links.brandUrl, newP.links.brandUrl);
  check("Jira Link", oldP.links.jiraLink, newP.links.jiraLink);
  check("BRD Link", oldP.links.brdLink, newP.links.brdLink);
  check("SOW Link", oldP.links.sowLink, newP.links.sowLink);
  check("MINT Checklist Link", oldP.links.mintChecklistLink, newP.links.mintChecklistLink);
  check(
    "Integration Checklist Link",
    oldP.links.integrationChecklistLink,
    newP.links.integrationChecklistLink,
  );
  check("MINT Notes", oldP.notes.mintNotes, newP.notes.mintNotes);
  check("Project Notes", oldP.notes.projectNotes, newP.notes.projectNotes);
  check("Stage Comment", oldP.notes.currentStageComment, newP.notes.currentStageComment);
  check("Stage 2 Comment", oldP.notes.stage2Comment, newP.notes.stage2Comment);
  check("Archived", oldP.archived, newP.archived);
  check("Owner", oldP.assignedOwnerName, newP.assignedOwnerName);
  return changes;
};

// Update project mutation
export const useUpdateProject = () => {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();

  return useMutation({
    mutationFn: async (project: Project) => {
      // Grab the old version for diffing — use the exact cache key so we don't
      // accidentally pick an unrelated query whose data is still undefined.
      const oldProjects =
        queryClient.getQueryData<Project[]>([
          "projects",
          currentUser?.tenantId,
          currentUser?.id,
        ]) ??
        // Fall back to prefix search in case the key shape ever changes.
        (queryClient.getQueriesData<Project[]>({ queryKey: ["projects"] })[0]?.[1] as
          | Project[]
          | undefined);
      const oldProject = oldProjects?.find((p) => p.id === project.id);

      // Auto-set Actual Go-Live date the moment a project transitions to "live"
      if (
        project.projectState === "live" &&
        oldProject?.projectState !== "live" &&
        !project.dates.goLiveDate
      ) {
        const today = new Date().toISOString().split("T")[0];
        project.dates = { ...project.dates, goLiveDate: today };
      }

      const { error } = await supabase
        .from("projects")
        .update({
          merchant_name: project.merchantName,
          mid: project.mid,
          platform: project.platform,
          arr: project.arr,
          txns_per_day: project.txnsPerDay,
          aov: project.aov,
          category: project.category,
          current_stage: project.currentStage,
          current_owner_team: project.currentOwnerTeam,
          pending_acceptance: project.pendingAcceptance,
          go_live_percent: project.goLivePercent,
          brand_url: project.links.brandUrl,
          jira_link: project.links.jiraLink,
          brd_link: project.links.brdLink,
          mint_checklist_link: project.links.mintChecklistLink,
          integration_checklist_link: project.links.integrationChecklistLink,
          sow_link: project.links.sowLink,
          kick_off_date: project.dates.kickOffDate,
          go_live_date: project.dates.goLiveDate,
          expected_go_live_date: project.dates.expectedGoLiveDate,
          mint_notes: project.notes.mintNotes,
          project_notes: project.notes.projectNotes,
          current_stage_comment: project.notes.currentStageComment,
          stage2_comment: project.notes.stage2Comment,
          sales_spoc: project.salesSpoc,
          integration_type: project.integrationType,
          pg_onboarding: project.pgOnboarding,
          current_responsibility: project.currentResponsibility,
          project_state: project.projectState,
          archived: project.archived || false,
          archived_at: project.archivedAt || null,
          contact_email: project.contactEmail || null,
          config_id: project.configId || null,
          sandbox_mid: project.sandboxMid || null,
          sandbox_app_id: project.sandboxAppId || null,
          sandbox_base_url: project.sandboxBaseUrl || null,
          sandbox_config_id: project.sandboxConfigId || null,
          prod_mid: project.prodMid || null,
          prod_app_id: project.prodAppId || null,
          prod_base_url: project.prodBaseUrl || null,
          prod_config_id: project.prodConfigId || null,
          faq_help: (project.faqHelp ?? []) as any,
          payment_simulator_link: project.paymentSimulatorLink || null,
          checklist_set_id: project.checklistSetId ?? null,
        })
        .eq("id", project.id);

      if (error) throw error;
      if (
        currentUser?.tenantId &&
        ["admin", "super_admin", "superadmin"].includes(currentUser.team)
      ) {
        const { error: credentialsError } = await supabase.from("project_credentials").upsert(
          {
            project_id: project.id,
            tenant_id: currentUser.tenantId,
            sandbox_app_secret: project.sandboxAppSecret || null,
            prod_app_secret: project.prodAppSecret || null,
          },
          { onConflict: "project_id" },
        );
        if (credentialsError) throw credentialsError;
      }
      return { project, changes: diffProject(oldProject, project) };
    },
    onSuccess: ({ project, changes }) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      const changesSummary =
        changes.length > 0
          ? changes.map((c) => `${c.field}: "${c.from || "—"}" → "${c.to || "—"}"`).join("; ")
          : "No field changes detected";
      const description =
        changes.length > 0
          ? `Updated ${changes.map((c) => c.field).join(", ")} on "${project.merchantName}"`
          : `Updated project "${project.merchantName}"`;
      logActivity({
        action_type: "user",
        category: "project",
        description,
        entity_type: "project",
        entity_id: project.id,
        metadata: { changes },
      });
      void runWorkflows().then((fired) => {
        if (fired) queryClient.invalidateQueries({ queryKey: ["projects"] });
      });
      fireWebhook("project.updated", {
        project_id: project.id,
        merchant_name: project.merchantName,
        fields_updated: changes.map((c) => c.field),
      });
      const stateChange = changes.find((c) => c.field === "Project State");
      if (stateChange) {
        fireWebhook("project.state_changed", {
          project_id: project.id,
          merchant_name: project.merchantName,
          old_state: stateChange.from,
          new_state: stateChange.to,
        });
      }
    },
    onError: (error) => {
      console.error("Error updating project:", error);
      toast.error("Failed to update project");
    },
  });
};

// Archive / unarchive project mutation (soft delete)
export const useArchiveProject = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ projectId, archive }: { projectId: string; archive: boolean }) => {
      const { error } = await supabase
        .from("projects")
        .update({
          archived: archive,
          archived_at: archive ? new Date().toISOString() : null,
        } as any)
        .eq("id", projectId);
      if (error) throw error;
      return { projectId, archive };
    },
    onSuccess: ({ projectId, archive }) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success(archive ? "Project archived" : "Project restored");
      logActivity({
        action_type: "user",
        category: "project",
        description: archive ? "Archived project" : "Unarchived project",
        entity_type: "project",
        entity_id: projectId,
      });
    },
    onError: (error) => {
      console.error("Error archiving project:", error);
      toast.error("Failed to update project");
    },
  });
};

// Delete project mutation
export const useDeleteProject = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (projectId: string) => {
      // Delete checklist responsibility logs first
      const { data: checklistItems } = await supabase
        .from("checklist_items")
        .select("id")
        .eq("project_id", projectId);

      if (checklistItems && checklistItems.length > 0) {
        const checklistIds = checklistItems.map((c) => c.id);
        await supabase
          .from("checklist_responsibility_logs")
          .delete()
          .in("checklist_item_id", checklistIds);

        await supabase.from("checklist_comments").delete().in("checklist_item_id", checklistIds);
      }

      // Unlink parsed emails referencing this project
      await supabase.from("parsed_emails").update({ project_id: null }).eq("project_id", projectId);

      // Delete related records
      await supabase.from("checklist_items").delete().eq("project_id", projectId);
      await supabase.from("project_responsibility_logs").delete().eq("project_id", projectId);
      await supabase.from("transfer_history").delete().eq("project_id", projectId);

      // Delete project
      const { error } = await supabase.from("projects").delete().eq("id", projectId);
      if (error) throw error;

      return projectId;
    },
    onSuccess: (projectId) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project deleted successfully");
      logActivity({
        action_type: "user",
        category: "project",
        description: `Deleted project`,
        entity_type: "project",
        entity_id: projectId,
      });
    },
    onError: (error) => {
      console.error("Error deleting project:", error);
      toast.error("Failed to delete project");
    },
  });
};

// Accept project mutation
export const useAcceptProject = () => {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();

  return useMutation({
    mutationFn: async (projectId: string) => {
      // Update project
      const { error: projectError } = await supabase
        .from("projects")
        .update({ pending_acceptance: false })
        .eq("id", projectId);

      if (projectError) {
        console.error("[accept] projects update failed:", projectError);
        throw new Error(`projects: ${projectError.message}`);
      }

      // Update the latest transfer record (audit trail — non-fatal if it fails)
      const { data: transfers, error: fetchError } = await supabase
        .from("transfer_history")
        .select("*")
        .eq("project_id", projectId)
        .is("accepted_by", null)
        .order("transferred_at", { ascending: false })
        .limit(1);

      if (fetchError) {
        console.warn("[accept] transfer_history fetch failed (non-fatal):", fetchError);
      } else if (transfers && transfers.length > 0) {
        const { error: updateError } = await supabase
          .from("transfer_history")
          .update({
            accepted_by: currentUser?.name || "Unknown",
            accepted_at: new Date().toISOString(),
          })
          .eq("id", transfers[0].id);

        if (updateError) {
          console.warn("[accept] transfer_history update failed (non-fatal):", updateError);
        }
      }

      return projectId;
    },
    onSuccess: (projectId) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project accepted successfully");
      void runWorkflows().then((fired) => {
        if (fired) queryClient.invalidateQueries({ queryKey: ["projects"] });
      });
      logActivity({
        action_type: "user",
        category: "transfer",
        description: `Accepted project transfer`,
        entity_type: "project",
        entity_id: projectId,
      });
    },
    onError: (error: unknown) => {
      console.error("Error accepting project:", error);
      const msg = (error as { message?: string })?.message || String(error);
      toast.error(`Failed to accept project: ${msg}`);
    },
  });
};

// Transfer project mutation
export const useTransferProject = () => {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();
  const tenantId = tenantScope(currentUser?.tenantId);
  const teamLabels = useLabelsOptional()?.teamLabels ?? {};

  return useMutation({
    mutationFn: async ({
      projectId,
      notes,
      assigneeId,
    }: {
      projectId: string;
      notes?: string;
      assigneeId?: string;
    }) => {
      if (!currentUser) throw new Error("Not authenticated");

      const pipeline = await fetchTeamPipeline(tenantId);

      // Always use the project's actual current team, not the user's role
      const { data: projectRow } = await supabase
        .from("projects")
        .select("current_owner_team")
        .eq("id", projectId)
        .single();
      const projectCurrentTeam = (projectRow?.current_owner_team || currentUser.team) as TeamRole;

      const nextTeam = pipelineNextTeam(pipeline, projectCurrentTeam);
      if (!nextTeam) throw new Error("Cannot transfer from this team");

      const nextStage = nextTeam;

      // Update project with new owner
      const { error: projectError } = await supabase
        .from("projects")
        .update({
          current_owner_team: nextTeam,
          current_stage: nextStage,
          pending_acceptance: true,
          assigned_owner: assigneeId || null,
        })
        .eq("id", projectId);

      if (projectError) throw projectError;

      // Create transfer record
      const { error: transferError } = await supabase.from("transfer_history").insert({
        project_id: projectId,
        from_team: projectCurrentTeam,
        to_team: nextTeam,
        transferred_by: currentUser.name,
        notes,
        tenant_id: currentUser.tenantId || null,
      });

      if (transferError) throw transferError;

      // Send email notification to assigned owner (if any)
      if (assigneeId) {
        const { data: recipientProfile } = await supabase
          .from("profiles")
          .select("name, email")
          .eq("id", assigneeId)
          .single();

        if (recipientProfile) {
          // Fetch project name
          const { data: proj } = await supabase
            .from("projects")
            .select("merchant_name")
            .eq("id", projectId)
            .single();

          sendNotification({
            type: "project_transfer",
            recipientEmail: recipientProfile.email,
            recipientName: recipientProfile.name,
            projectName: proj?.merchant_name || "Unknown",
            fromTeam: teamLabels[projectCurrentTeam] || projectCurrentTeam,
            toTeam: teamLabels[nextTeam] || nextTeam,
            notes: notes || undefined,
            projectId,
          });
        }
      }

      return projectId;
    },
    onSuccess: (projectId) => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project transferred successfully");
      void runWorkflows().then((fired) => {
        if (fired) queryClient.invalidateQueries({ queryKey: ["projects"] });
      });
      logActivity({
        action_type: "user",
        category: "transfer",
        description: `Transferred project`,
        entity_type: "project",
        entity_id: projectId,
      });
    },
    onError: (error) => {
      console.error("Error transferring project:", error);
      toast.error("Failed to transfer project");
    },
  });
};

// Reject project transfer — sends project back to previous team
export const useRejectProject = () => {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();
  const tenantId = tenantScope(currentUser?.tenantId);
  const teamLabels = useLabelsOptional()?.teamLabels ?? {};

  return useMutation({
    mutationFn: async ({ projectId, reason }: { projectId: string; reason: string }) => {
      if (!currentUser) throw new Error("Not authenticated");

      // The team the project currently sits with (not necessarily the actor's own team,
      // since managers/admins can reject on behalf of a team).
      const { data: projectRow, error: projectFetchError } = await supabase
        .from("projects")
        .select("current_owner_team, merchant_name")
        .eq("id", projectId)
        .maybeSingle();
      if (projectFetchError) throw projectFetchError;

      const currentTeam = (projectRow?.current_owner_team || currentUser.team) as TeamRole;

      // Find the last transfer into the current team — that tells us where to send it back.
      const { data: lastTransfer } = await supabase
        .from("transfer_history")
        .select("transferred_by, from_team")
        .eq("project_id", projectId)
        .eq("to_team", currentTeam)
        .order("transferred_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const pipeline = await fetchTeamPipeline(tenantId);

      const previousTeam = ((lastTransfer?.from_team as TeamRole | undefined) ||
        pipelinePrevTeam(pipeline, currentTeam)) as TeamRole | null;
      if (!previousTeam) throw new Error("No previous team to send this project back to");

      const previousStage = previousTeam;

      // Look up the previous assigned_owner from the project's history
      let previousOwnerId: string | null = null;
      if (lastTransfer?.transferred_by) {
        // Names repeat across workspaces; only match someone in this one.
        const { data: prevOwnerProfile } = await supabase
          .from("profiles")
          .select("id")
          .eq("tenant_id", tenantScope(currentUser?.tenantId))
          .eq("name", lastTransfer.transferred_by)
          .limit(1)
          .maybeSingle();
        previousOwnerId = prevOwnerProfile?.id || null;
      }

      // Update project back to previous team, active (not pending), with previous owner
      const { error: projectError } = await supabase
        .from("projects")
        .update({
          current_owner_team: previousTeam,
          current_stage: previousStage,
          pending_acceptance: false,
          assigned_owner: previousOwnerId,
        })
        .eq("id", projectId);

      if (projectError) throw projectError;

      // Create transfer record for the rejection
      const { error: transferError } = await supabase.from("transfer_history").insert({
        project_id: projectId,
        from_team: currentTeam,
        to_team: previousTeam,
        transferred_by: currentUser.name,
        notes: `REJECTED: ${reason}`,
        tenant_id: currentUser.tenantId || null,
      });

      if (transferError) throw transferError;

      // Send rejection email to previous owner
      if (previousOwnerId) {
        const { data: recipientProfile } = await supabase
          .from("profiles")
          .select("name, email")
          .eq("id", previousOwnerId)
          .maybeSingle();

        if (recipientProfile) {
          sendNotification({
            type: "project_rejection",
            recipientEmail: recipientProfile.email,
            recipientName: recipientProfile.name,
            projectName: projectRow?.merchant_name || "Unknown",
            fromTeam: teamLabels[currentTeam] || currentTeam,
            toTeam: teamLabels[previousTeam] || previousTeam,
            notes: reason,
            projectId,
          });
        }
      }

      return projectId;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project rejected and sent back");
    },
    onError: (error: unknown) => {
      console.error("Error rejecting project:", error);
      const message = error instanceof Error ? error.message : "";
      toast.error(message ? `Failed to reject project: ${message}` : "Failed to reject project");
    },
  });
};

// Update checklist item mutation
export const useUpdateChecklist = () => {
  // Activity lines are read by people, so they carry the team's name in this
  // workspace's words — not the internal slug ('mint', 'ms') they used to show.
  const checklistTeamLabels = useLabelsOptional()?.teamLabels ?? {};
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();

  return useMutation({
    mutationFn: async ({
      projectId,
      checklistId,
      completed,
    }: {
      projectId: string;
      checklistId: string;
      completed: boolean;
    }) => {
      const { data: updated, error } = await supabase
        .from("checklist_items")
        .update({
          completed,
          completed_by: completed ? currentUser?.name : null,
          completed_at: completed ? new Date().toISOString() : null,
          status: completed ? "done" : "todo",
        })
        .eq("id", checklistId)
        .select("id");

      if (error) throw error;
      if (!updated || updated.length === 0) {
        throw new Error("Checklist update affected 0 rows — item may not exist or access is denied");
      }
      console.log(`[checklist] wrote ${checklistId} completed=${completed} (${updated.length} row)`);

      // When completing an item, auto-neutral it and close its open time-tracking logs
      if (completed) {
        // Close open responsibility log for this specific item
        const { data: openLogs } = await supabase
          .from("checklist_responsibility_logs")
          .select("id")
          .eq("checklist_item_id", checklistId)
          .is("ended_at", null);

        if (openLogs && openLogs.length > 0) {
          for (const log of openLogs) {
            await supabase
              .from("checklist_responsibility_logs")
              .update({ ended_at: new Date().toISOString() })
              .eq("id", log.id);
          }
        }

        // Set item to neutral
        await supabase
          .from("checklist_items")
          .update({ current_responsibility: "neutral" })
          .eq("id", checklistId);
      }

      return { projectId, checklistId, completed };
    },
    onMutate: async ({ projectId, checklistId, completed }) => {
      await queryClient.cancelQueries({ queryKey: ["projects"] });
      const previous = queryClient.getQueriesData<Project[]>({ queryKey: ["projects"] });
      queryClient.setQueriesData<Project[]>({ queryKey: ["projects"] }, (old) =>
        old?.map((p) =>
          p.id === projectId
            ? {
                ...p,
                checklist: p.checklist.map((c) =>
                  c.id === checklistId
                    ? {
                        ...c,
                        completed,
                        completedBy: completed ? currentUser?.name : undefined,
                        completedAt: completed ? new Date().toISOString() : undefined,
                        status: completed ? "done" as const : "todo" as const,
                      }
                    : c,
                ),
              }
            : p,
        ),
      );
      return { previous };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) restoreProjectsCache(queryClient, context.previous);
      console.error("Error updating checklist:", error);
      toast.error("Failed to update checklist");
    },
    onSettled: async (_data, _error, variables) => {
      // Only refetch on error (to roll back). On success, keep the optimistic
      // update — refetching immediately races with other in-flight toggles
      // and can overwrite their optimistic state with stale DB values.
      queryClient.invalidateQueries({
        queryKey: ["projects"],
        refetchType: _error ? "active" : "none",
      });
      if (!_error && variables) {
        const { data: itemRow } = await supabase
          .from("checklist_items")
          .select("title, owner_team")
          .eq("id", variables.checklistId)
          .maybeSingle();
        const itemTitle = (itemRow as any)?.title || "checklist item";
        const itemTeam = (itemRow as any)?.owner_team || "";
        const action = variables.completed ? "Completed" : "Unchecked";
        logActivity({
          action_type: "user",
          category: "checklist",
          description: `${action} checklist item: "${itemTitle}"${itemTeam ? ` (${checklistTeamLabels[itemTeam] || itemTeam})` : ""}`,
          entity_type: "project",
          entity_id: variables.projectId,
          metadata: {
            checklistItemId: variables.checklistId,
            itemTitle,
            itemTeam,
            completed: variables.completed,
            changes: [
              {
                field: itemTitle,
                from: variables.completed ? "unchecked" : "completed",
                to: variables.completed ? "completed" : "unchecked",
              },
            ],
          },
        });

      }
    },
  });
};

// Update checklist comment mutation
export const useUpdateChecklistComment = () => {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();

  return useMutation({
    mutationFn: async ({ checklistId, comment }: { checklistId: string; comment: string }) => {
      const { error } = await supabase
        .from("checklist_items")
        .update({
          comment,
          comment_by: currentUser?.name,
          comment_at: new Date().toISOString(),
        })
        .eq("id", checklistId);

      if (error) throw error;
      return { checklistId, comment };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
    onError: (error) => {
      console.error("Error updating comment:", error);
      toast.error("Failed to update comment");
    },
  });
};

// Toggle project responsibility mutation
export const useToggleResponsibility = () => {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();

  return useMutation({
    mutationFn: async ({
      projectId,
      party,
      currentStage,
    }: {
      projectId: string;
      party: ResponsibilityParty;
      currentStage: ProjectStage;
    }) => {
      // Close current log entry
      const { data: currentLogs, error: fetchError } = await supabase
        .from("project_responsibility_logs")
        .select("*")
        .eq("project_id", projectId)
        .is("ended_at", null)
        .order("started_at", { ascending: false })
        .limit(1);

      if (fetchError) throw fetchError;

      if (currentLogs && currentLogs.length > 0) {
        const { error: updateError } = await supabase
          .from("project_responsibility_logs")
          .update({ ended_at: new Date().toISOString() })
          .eq("id", currentLogs[0].id);

        if (updateError) throw updateError;
      }

      // Create new log entry
      const { error: insertError } = await supabase.from("project_responsibility_logs").insert({
        project_id: projectId,
        party,
        stage: currentStage,
        started_at: new Date().toISOString(),
        tenant_id: currentUser?.tenantId || null,
      });

      if (insertError) throw insertError;

      // Update project current responsibility
      const { error: projectError } = await supabase
        .from("projects")
        .update({ current_responsibility: party })
        .eq("id", projectId);

      if (projectError) throw projectError;

      return { projectId, party };
    },
    onMutate: async ({ projectId, party }) => {
      await queryClient.cancelQueries({ queryKey: ["projects"] });
      const previous = queryClient.getQueriesData({ queryKey: ["projects"] });
      queryClient.setQueriesData({ queryKey: ["projects"] }, (old: any[] | undefined) => {
        if (!old) return old;
        return old.map((p: any) =>
          p.id === projectId ? { ...p, current_responsibility: party } : p,
        );
      });
      return { previous };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) {
        restoreProjectsCache(queryClient, context.previous);
      }
      console.error("Error toggling responsibility:", error);
      toast.error("Failed to update responsibility");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["project_responsibility_logs"] });
    },
  });
};

// Toggle checklist responsibility mutation
export const useToggleChecklistResponsibility = () => {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();

  return useMutation({
    mutationFn: async ({
      checklistId,
      party,
    }: {
      checklistId: string;
      party: ResponsibilityParty;
    }) => {
      // Close current log entry
      const { data: currentLogs, error: fetchError } = await supabase
        .from("checklist_responsibility_logs")
        .select("*")
        .eq("checklist_item_id", checklistId)
        .is("ended_at", null)
        .order("started_at", { ascending: false })
        .limit(1);

      if (fetchError) throw fetchError;

      if (currentLogs && currentLogs.length > 0) {
        const { error: updateError } = await supabase
          .from("checklist_responsibility_logs")
          .update({ ended_at: new Date().toISOString() })
          .eq("id", currentLogs[0].id);

        if (updateError) throw updateError;
      }

      // Create new log entry
      const { error: insertError } = await supabase.from("checklist_responsibility_logs").insert({
        checklist_item_id: checklistId,
        party,
        started_at: new Date().toISOString(),
        tenant_id: currentUser?.tenantId || null,
      });

      if (insertError) throw insertError;

      // Update checklist item current responsibility
      const { error: checklistError } = await supabase
        .from("checklist_items")
        .update({ current_responsibility: party })
        .eq("id", checklistId);

      if (checklistError) throw checklistError;

      return { checklistId, party };
    },
    onMutate: async ({ checklistId, party }) => {
      await queryClient.cancelQueries({ queryKey: ["projects"] });
      const previous = queryClient.getQueriesData<Project[]>({ queryKey: ["projects"] });
      queryClient.setQueriesData<Project[]>({ queryKey: ["projects"] }, (old) => {
        if (!old) return old;
        return old.map((project) => ({
          ...project,
          checklist: project.checklist.map((item) =>
            item.id === checklistId ? { ...item, currentResponsibility: party } : item,
          ),
        }));
      });
      return { previous };
    },
    onError: (error, _vars, context) => {
      if (context?.previous) {
        restoreProjectsCache(queryClient, context.previous);
      }
      console.error("Error toggling checklist responsibility:", error);
      toast.error("Failed to update responsibility");
    },
    onSettled: (_data, error) => {
      queryClient.invalidateQueries({
        queryKey: ["projects"],
        refetchType: error ? "active" : "none",
      });
      queryClient.invalidateQueries({ queryKey: ["checklist_responsibility_logs"] });
    },
  });
};
