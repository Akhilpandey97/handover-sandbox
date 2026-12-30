import { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  parseDashboardPath,
  pathForTab,
  projectViewPath,
  normalizeTabOrder,
  DEFAULT_PROJECT_VIEW,
  type ProjectView,
} from "@/lib/dashboard-routes";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { NoAccessCard } from "@/components/NoAccessCard";
import { useProjects } from "@/contexts/ProjectContext";
import { useLabels } from "@/contexts/LabelsContext";
import { teamColorClass, teamLabels as defaultTeamLabels, TeamRole } from "@/data/teams";
import { useTeams } from "@/hooks/useTeams";
import { UserManagement } from "./UserManagement";
import { TenantManagement } from "./TenantManagement";
import { SettingsPanel } from "./SettingsPanel";
import { BulkEditDialog, BulkFieldUpdates } from "./BulkEditDialog";
import { MonthlyGoLiveTracker } from "./MonthlyGoLiveTracker";
import { KanbanBoard } from "./KanbanBoard";
import { CSVUploadDialog } from "./CSVUploadDialog";
import { UserProfileDialog } from "./UserProfileDialog";
import { AddProjectDialog } from "./AddProjectDialog";
import { AssignOwnerDialog } from "./AssignOwnerDialog";
import { EditProjectDialog } from "./EditProjectDialog";
import {
  Project,
  calculateTimeByParty,
  calculateTimeFromChecklist,
  formatDuration,
  projectStateLabels,
  projectStateColors,
  ProjectState,
  ProjectStage,
  isProjectUnderIntegration,
  getProjectFunnelStage,
  funnelStageLabels,
  FunnelStage,
} from "@/data/projectsData";
import { supabase } from "@/integrations/supabase/client";
import { ProjectCardNew } from "./ProjectCardNew";
import { ProjectListDialog } from "@/components/ProjectListDialog";
import { GlobalSearch } from "@/components/GlobalSearch";
import { ProjectDialog } from "./ProjectDialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"; // kept for sub-tabs in reports
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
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
import { Progress } from "@/components/ui/progress";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ArrowUp,
  ArrowDown,
  ChevronsUpDown,
  BarChart3,
  Clock,
  Download,
  FolderKanban,
  LogOut,
  Search,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Users,
  TrendingUp,
  CheckCircle2,
  AlertCircle,
  ListChecks,
  User,
  Building2,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Upload,
  Plus,
  Target,
  Timer,
  Settings,
  PieChart,
  Rocket,
  Trash2,
  UserPlus,
  RefreshCw,
  Sparkles,
  Loader2,
  Pencil,
  CalendarDays,
  Mail,
  GripVertical,
  List,
  X,
  Archive,
  ShieldAlert,
  ArchiveRestore,
  MessageCircle,
  Filter,
  Tag,
  ListPlus,
  ClipboardList,
  Palette,
  Table2,
  History,
  Bot,
  Bell,
  Plug,
  LayoutDashboard,
  FileStack,
  Wrench,
  Eye,
  CalendarRange,
  Globe,
  type LucideIcon,
} from "lucide-react";
import { exportProjectsToCSV } from "@/utils/exportProjects";
import { exportProjectChecklistCSV, exportTeamOwnerCSV } from "@/utils/reportExportCSV";
import { useCustomFields, useAllCustomFieldValues } from "@/hooks/useCustomFields";
import { BuddyAvatar } from "./buddy/BuddyAvatar";
import { ThemeToggle } from "./ThemeToggle";
import { NotificationCenter } from "./NotificationCenter";
import { AiChatBot } from "./AiChatBot";
import { useMyTenantAccess, useEnterTenant } from "@/hooks/useTenantAccess";
import { tenantScope } from "@/lib/tenant-scope";
import { ToolbarIconButton, TOOLBAR_POPOVER, TOOLBAR_PANEL_MAX_H } from "./ToolbarIconButton";
import { RiskBadge } from "./RiskBadge";
import { EglRiskDashlet } from "./EglRiskDashlet";
import { AttentionRequiredDashlet } from "./AttentionRequiredDashlet";
import { RevenueArrDashlet } from "./RevenueArrDashlet";
import { RevenueSlippageDashlet } from "./RevenueSlippageDashlet";
import { RevenueAtRiskDashlet } from "./RevenueAtRiskDashlet";
import { DashletSlot } from "./DashletSlot";
import { DashletBuilder } from "./DashletBuilder";
import { CustomFieldDashlet } from "./CustomFieldDashlet";
import { KpiBar, type KpiBoxItem } from "./KpiBar";
import { useDashletOrder } from "@/hooks/useDashletOrder";
import { formatGoLiveDate } from "./GoLiveDate";
import { useProjectRiskVerdicts } from "@/hooks/useProjectRiskVerdicts";
import { toast } from "sonner";
import { fetchAiInsights } from "@/utils/aiInsights";
import { cn, greeting, fmtDate } from "@/lib/utils";

// Report components
import { ExecutiveDashboard } from "./reports/ExecutiveDashboard";
import { OperationalReports } from "./reports/OperationalReports";
import { MerchantResponsibility } from "./reports/MerchantResponsibility";
import { WeeksPerChecklistReport } from "./reports/WeeksPerChecklistReport";
import { TacticalLists } from "./reports/TacticalLists";
import { TATReport } from "./reports/TATReport";
import { TATDashlet } from "./TATDashlet";
import { ReportsBuilder } from "./reports/ReportsBuilder";
import { ReportScheduler } from "./reports/ReportScheduler";
import { PivotTableSettings } from "./settings/PivotTableSettings";
import { ChecklistSetsManager } from "./settings/ChecklistSetsManager";
import { TeamManagementSettings } from "./ChecklistManagement";
import { PortalVisitsReport } from "./reports/PortalVisitsReport";
import { MovementReport } from "./reports/MovementReport";
import { RiskDashboard } from "./RiskDashboard";
import { arrToCrore, formatArrCrRupee, formatCrRupee, sumArrCrore } from "@/lib/arr";
import { openProjectInNewTab } from "@/lib/open-project";

// All nav items that can be toggled
/**
 * A section's sub-pages as cards, in place of a second list in the sidebar.
 *
 * Reports and Settings both hold a dozen-odd pages. Unfolded in the nav they pushed
 * everything else down and gave no room to say what each one does; as cards they get
 * a line of description and the sidebar stays one level deep.
 */
const SubTabCardGrid = ({
  items,
  onSelect,
  groups,
}: {
  items: { key: string; label: string; icon: LucideIcon; description: string }[];
  onSelect: (key: string) => void;
  groups?: { label: string; keys: string[] }[];
}) => {
  const renderCard = ({ key, label, icon: Icon, description }: (typeof items)[0]) => (
    <button
      key={key}
      type="button"
      onClick={() => onSelect(key)}
      className="group flex h-full flex-col rounded-lg border border-border bg-card p-4 text-left shadow-sm transition-all hover:border-primary/40 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="portal-heading text-sm font-semibold text-foreground">{label}</span>
          {description && (
            <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{description}</p>
          )}
        </div>
        <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
    </button>
  );
  if (groups) {
    const itemMap = Object.fromEntries(items.map((i) => [i.key, i]));
    return (
      <div className="space-y-5">
        {groups.map((g) => {
          const groupItems = g.keys.map((k) => itemMap[k]).filter(Boolean);
          if (!groupItems.length) return null;
          return (
            <div key={g.label}>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {g.label}
              </p>
              <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {groupItems.map(renderCard)}
              </div>
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {items.map(renderCard)}
    </div>
  );
};

const ALL_NAV_ITEMS = [
  "dashboard",
  "projects",
  "risks",
  "reports",
  "settings",
  "archived",
  "tenants",
];
const ADMIN_ONLY_SETTINGS = ["users", "integrations"];

const LAST_PROJECT_VIEW_KEY = "manager_last_project_view";

const readLastProjectView = (): ProjectView => {
  try {
    const saved = localStorage.getItem(LAST_PROJECT_VIEW_KEY);
    if (saved === "kanban" || saved === "list" || saved === "golive") return saved;
  } catch {
    /* private mode */
  }
  return DEFAULT_PROJECT_VIEW;
};

export const ManagerDashboard = () => {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const routeState = useMemo(() => parseDashboardPath(pathname), [pathname]);
  const { currentUser, logout } = useAuth();
  const perms = usePermissions();
  const {
    labels: appLabels,
    getLabel,
    teamLabels,
    responsibilityLabels,
    stageLabels,
    stateLabels: stateLabelsFromCtx,
    updateLabels,
  } = useLabels();
  const { checklistTeamSlugs, teamColorMap } = useTeams();
  const arrLabel = getLabel("field_arr");
  const { projects, isLoading, addProject, deleteProject, updateProject, archiveProject } =
    useProjects();
  const { fields: customFields } = useCustomFields();
  const { verdicts: riskVerdicts } = useProjectRiskVerdicts();
  const {
    order: dashletOrder,
    visibleOrder: visibleDashletOrder,
    hidden: hiddenDashlets,
    toggleHidden: toggleDashletHidden,
    custom: customDashlets,
    addCustom: addCustomDashlet,
    removeCustom: removeCustomDashlet,
    dragging: draggingDashlet,
    onDragStart: onDashletDragStart,
    onDragOver: onDashletDragOver,
    onDragEnd: onDashletDragEnd,
  } = useDashletOrder(
    [
      "kpi",
      "revenue-arr",
      "workload",
      "revenue-slippage",
      "revenue-risk",
      "tat",
      "attention",
      "egl",
      "stages",
      "health",
    ],
    "manager_dashboard_dashlet_order",
  );
  const projectIds = useMemo(() => projects.map((p) => p.id), [projects]);
  const { valuesMap: customValuesMap } = useAllCustomFieldValues(projectIds);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [archivedSearch, setArchivedSearch] = useState("");
  const [settingsSearch, setSettingsSearch] = useState("");
  // Search is an icon in the sidebar that reveals its input, rather than a
  // permanent field in a global bar.
  const [searchOpen, setSearchOpen] = useState(false);
  const { data: myAccess = [] } = useMyTenantAccess();
  const enterTenant = useEnterTenant();
  // Tab state is derived from the URL, never stored — that is what keeps the two
  // from drifting apart. "" means the path names no tab, so `/` resolves a default.
  const activeTab = routeState.tab;
  const projectView = routeState.projectView;
  const [projectToolbarHost, setProjectToolbarHost] = useState<HTMLDivElement | null>(null);
  const [teamFilter, setTeamFilter] = useState<string[]>([]);
  const [ownerFilter, setOwnerFilter] = useState<string[]>([]);
  const [stageFilter, setStageFilter] = useState<string[]>([]);
  const [stateFilter, setStateFilter] = useState<string[]>([]);
  const [platformFilter, setPlatformFilter] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [responsibilityFilter, setResponsibilityFilter] = useState<string[]>([]);
  const [underIntegrationFilter, setUnderIntegrationFilter] = useState(false);
  const [funnelStageFilter, setFunnelStageFilter] = useState<string[]>([]);
  const [drillDown, setDrillDown] = useState<{
    title: string;
    description?: string;
    projects: Project[];
  } | null>(null);

  const toggleFilterValue = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    value: string,
  ) => {
    setter((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]));
  };
  const [arrMin, setArrMin] = useState<string>("");
  const [arrMax, setArrMax] = useState<string>("");
  const [kickOffFrom, setKickOffFrom] = useState<string>("");
  const [kickOffTo, setKickOffTo] = useState<string>("");
  const [goLiveFrom, setGoLiveFrom] = useState<string>("");
  const [goLiveTo, setGoLiveTo] = useState<string>("");
  const [expectedGoLiveFrom, setExpectedGoLiveFrom] = useState<string>("");
  const [expectedGoLiveTo, setExpectedGoLiveTo] = useState<string>("");
  const [expectedGoLiveNone, setExpectedGoLiveNone] = useState<boolean>(false);
  const [updatesSearch, setUpdatesSearch] = useState<string>("");
  const [updatesSelectedProject, setUpdatesSelectedProject] = useState<Project | null>(null);
  const reportType = routeState.reportType;
  const reportSubTab = routeState.reportSubTab;
  const settingsSubTab = routeState.settingsSubTab;
  const lastProjectViewRef = useRef<ProjectView>(readLastProjectView());
  useEffect(() => {
    if (routeState.tab !== "projects") return;
    lastProjectViewRef.current = routeState.projectView;
    try {
      localStorage.setItem(LAST_PROJECT_VIEW_KEY, routeState.projectView);
    } catch {
      /* private mode */
    }
  }, [routeState.tab, routeState.projectView]);
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(new Set());
  const [csvDialogOpen, setCsvDialogOpen] = useState(false);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [listEditProject, setListEditProject] = useState<Project | null>(null);
  const [listEditOpen, setListEditOpen] = useState(false);
  const [listAssignProject, setListAssignProject] = useState<Project | null>(null);
  const [listViewDetailsProject, setListViewDetailsProject] = useState<Project | null>(null);
  const [listSortField, setListSortField] = useState<string>("none");
  const [listSortDir, setListSortDir] = useState<"asc" | "desc">("asc");
  const SORTABLE_LIST_KEYS = new Set([
    "merchantName",
    "arr",
    "platform",
    "kickOffDate",
    "owner",
    "status",
    "expectedGoLiveDate",
  ]);
  const toggleListSort = (key: string) => {
    if (listSortField === key) setListSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setListSortField(key);
      setListSortDir("asc");
    }
  };

  // Custom field filters (Projects tab + List View)
  const [customFieldFilters, setCustomFieldFilters] = useState<Record<string, string[]>>({});
  const [lvCustomFieldFilters, setLvCustomFieldFilters] = useState<Record<string, string[]>>({});

  // Independent list view filters
  const [lvTeamFilter, setLvTeamFilter] = useState<string[]>([]);
  const [lvOwnerFilter, setLvOwnerFilter] = useState<string[]>([]);
  const [lvStageFilter, setLvStageFilter] = useState<string[]>([]);
  const [lvStateFilter, setLvStateFilter] = useState<string[]>([]);
  const [lvPlatformFilter, setLvPlatformFilter] = useState<string[]>([]);
  const [lvCategoryFilter, setLvCategoryFilter] = useState<string[]>([]);
  const [lvResponsibilityFilter, setLvResponsibilityFilter] = useState<string[]>([]);
  const [lvFunnelStageFilter, setLvFunnelStageFilter] = useState<string[]>([]);
  const [lvNeedsAttentionOnly, setLvNeedsAttentionOnly] = useState(false);
  const [lvArrMin, setLvArrMin] = useState<string>("");
  const [lvArrMax, setLvArrMax] = useState<string>("");
  const [lvKickOffFrom, setLvKickOffFrom] = useState<string>("");
  const [lvKickOffTo, setLvKickOffTo] = useState<string>("");
  const [lvGoLiveFrom, setLvGoLiveFrom] = useState<string>("");
  const [lvGoLiveTo, setLvGoLiveTo] = useState<string>("");
  const [lvExpectedGoLiveNone, setLvExpectedGoLiveNone] = useState(false);
  const [lvVisibleAdvanced, setLvVisibleAdvanced] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("lv_visible_advanced_filters");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });
  const toggleAdvancedFilter = (key: string) => {
    setLvVisibleAdvanced((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      try { localStorage.setItem("lv_visible_advanced_filters", JSON.stringify(next)); } catch {}
      return next;
    });
  };

  // Sidebar expand state for sub-menus
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // List view column selection
  // Column headers follow the names configured in Settings → Field Labels.
  const LIST_VIEW_COLUMNS = [
    { key: "merchantName", label: getLabel("field_merchant_name") },
    { key: "mid", label: getLabel("field_mid") },
    { key: "platform", label: getLabel("field_platform") },
    { key: "category", label: getLabel("field_category") },
    { key: "merchantState", label: `${getLabel("field_merchant_name")} State` },
    { key: "mintComment", label: getLabel("field_current_stage_comment") },
    { key: "liveDate", label: getLabel("field_actual_go_live_date") },
    { key: "recentComments", label: "Recent Comments" },
    { key: "status", label: "Status" },
    { key: "projectStage", label: getLabel("field_project_stage") },
    { key: "arr", label: getLabel("field_arr") },
    { key: "owner", label: getLabel("field_assigned_owner") },
    { key: "salesSpoc", label: getLabel("field_sales_spoc") },
    { key: "kickOffDate", label: getLabel("field_kick_off_date") },
    { key: "goLiveDate", label: getLabel("field_go_live_date") },
    { key: "expectedGoLiveDate", label: getLabel("field_expected_go_live_date") },
    { key: "integrationType", label: getLabel("field_integration_type") },
    { key: "pgOnboarding", label: getLabel("field_pg_onboarding") },
    { key: "goLivePercent", label: getLabel("field_go_live_percent") },
    { key: "mintNotes", label: getLabel("field_mint_notes") },
    { key: "projectNotes", label: getLabel("field_project_notes") },
    { key: "opsComment", label: "Ops Comment" },
    { key: "stage2Comment", label: getLabel("field_stage2_comment") },
  ];
  const [listViewColumns, setListViewColumns] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("listview_columns");
      // "needsAttention" was briefly a column of its own. The badge is inline
      // beside the merchant name again, so drop the key from saved
      // arrangements — the header and body both map over this list, and a key
      // with no column left would render an empty one. Only this key is
      // pruned: saved arrangements also hold custom-field keys, which are
      // valid and absent from LIST_VIEW_COLUMNS.
      return saved
        ? (JSON.parse(saved) as string[]).filter((c) => c !== "needsAttention")
        : [
            "merchantName",
            "platform",
            "category",
            "merchantState",
            "mintComment",
            "liveDate",
            "recentComments",
            "status",
          ];
    } catch {
      return [
        "merchantName",
        "platform",
        "category",
        "merchantState",
        "mintComment",
        "liveDate",
        "recentComments",
        "status",
      ];
    }
  });
  const [listViewPage, setListViewPage] = useState(1);
  const [listViewPageSize, setListViewPageSize] = useState(25);

  // Nav visibility from labels
  const getNavVisibility = (): Record<string, boolean> => {
    try {
      const saved = appLabels.nav_visibility;
      if (saved) return JSON.parse(saved);
    } catch {}
    return Object.fromEntries(ALL_NAV_ITEMS.map((k) => [k, true]));
  };
  const navVisibility = getNavVisibility();

  // Draggable tab order
  const DEFAULT_TAB_ORDER = ["dashboard", "projects", "risks", "reports", "settings"];
  const [tabOrder, setTabOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("manager_tab_order");
      const parsed = saved ? JSON.parse(saved) : DEFAULT_TAB_ORDER;
      // Saved orders predate listview/kanban/calendar folding into Projects and
      // checklist/users moving into Settings; map them in place so the first
      // visible entry — and therefore the landing tab — does not shift.
      return normalizeTabOrder(parsed);
    } catch {
      return DEFAULT_TAB_ORDER;
    }
  });
  const [draggedTab, setDraggedTab] = useState<string | null>(null);
  const [draggedCol, setDraggedCol] = useState<string | null>(null);

  // AI insights state for inline reports
  const [projectAiInsight, setProjectAiInsight] = useState<string | null>(null);
  const [projectAiLoading, setProjectAiLoading] = useState(false);
  const [teamAiInsight, setTeamAiInsight] = useState<string | null>(null);
  const [teamAiLoading, setTeamAiLoading] = useState(false);

  // Bulk selection state
  const [selectedProjects, setSelectedProjects] = useState<Set<string>>(new Set());
  const [bulkAssignDialogOpen, setBulkAssignDialogOpen] = useState(false);
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);
  const [bulkArchiveDialogOpen, setBulkArchiveDialogOpen] = useState(false);
  const [bulkStateDialogOpen, setBulkStateDialogOpen] = useState(false);
  const [bulkEditDialogOpen, setBulkEditDialogOpen] = useState(false);
  const [bulkStateValue, setBulkStateValue] = useState<ProjectState>("in_progress");

  // Sort state for projects tab
  const [sortField, setSortField] = useState<string>("none");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  // Fetch profiles for owner filter
  const [allProfiles, setAllProfiles] = useState<{ id: string; name: string; team: string }[]>([]);
  useEffect(() => {
    const fetchProfiles = async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, name, team")
        .eq("tenant_id", tenantScope(currentUser?.tenantId));
      setAllProfiles(data || []);
    };
    fetchProfiles();
  }, [currentUser?.tenantId]);

  // A bare "/" names no tab, so send it to Buddy, where everyone starts. Match
  // the exact path rather than "no tab resolved": navigating to a page outside
  // the dashboard (a project workspace, say) also resolves to no tab, and this
  // component is still mounted for that render — keying off the tab would
  // redirect instead of letting the new page take over.
  useEffect(() => {
    if (pathname !== "/") return;
    navigate({ to: pathForTab("hi-there"), replace: true });
  }, [pathname, navigate]);

  // Calculate project time stats helper - FIXED: uses checklist-level time
  const calculateProjectStats = (project: Project) => {
    const checklistTime = calculateTimeFromChecklist(project.checklist);

    const completedChecklist = project.checklist.filter((c) => c.completed).length;
    const totalChecklist = project.checklist.length;

    return {
      projectTime: checklistTime, // Use checklist-aggregated time as the source of truth
      checklistTime,
      completedChecklist,
      totalChecklist,
      checklistProgress:
        totalChecklist > 0 ? Math.round((completedChecklist / totalChecklist) * 100) : 0,
    };
  };

  // Merged Project + Checklist Report
  const projectChecklistReport = useMemo(() => {
    return projects
      .map((project) => {
        const stats = calculateProjectStats(project);
        const teamStats: Record<string, { completed: number; total: number }> = {};
        for (const slug of checklistTeamSlugs) {
          const items = project.checklist.filter((c) => c.ownerTeam === slug);
          teamStats[slug] = { completed: items.filter((c) => c.completed).length, total: items.length };
        }

        const checklistItems = project.checklist.map((item) => {
          const time = calculateTimeByParty(item.responsibilityLog);
          return {
            id: item.id,
            checklistTitle: item.title,
            team: item.ownerTeam,
            gokwikTime: time.gokwik,
            merchantTime: time.merchant,
            totalTime: time.gokwik + time.merchant,
            completed: item.completed,
            responsibility: item.currentResponsibility,
          };
        });

        return {
          ...project,
          stats,
          teamStats,
          checklistItems,
        };
      })
      .sort(
        (a, b) =>
          b.stats.projectTime.gokwik +
          b.stats.projectTime.merchant -
          (a.stats.projectTime.gokwik + a.stats.projectTime.merchant),
      );
  }, [projects]);

  // Merged Team + Owner Report
  const teamOwnerReport = useMemo(() => {
    const teams: TeamRole[] = checklistTeamSlugs as TeamRole[];
    return teams.map((team) => {
      const teamProjects = projects.filter((p) => p.currentOwnerTeam === team);
      let teamGokwikTime = 0;
      let teamMerchantTime = 0;
      let teamCompletedTasks = 0;
      let teamTotalTasks = 0;

      teamProjects.forEach((project) => {
        // Count tasks only for this team's checklist items
        project.checklist.forEach((item) => {
          if (item.ownerTeam === team) {
            teamTotalTasks++;
            if (item.completed) teamCompletedTasks++;
          }
        });
        // Sum time from ALL checklist items in the project (not just this team's)
        const projectTime = calculateTimeFromChecklist(project.checklist);
        teamGokwikTime += projectTime.gokwik;
        teamMerchantTime += projectTime.merchant;
      });

      const ownerMap = new Map<
        string,
        {
          ownerId: string;
          ownerName: string;
          totalProjects: number;
          completedTasks: number;
          totalTasks: number;
          gokwikTime: number;
          merchantTime: number;
          projectNames: string[];
        }
      >();

      teamProjects.forEach((project) => {
        const ownerId = project.assignedOwner || "unassigned";
        const ownerName = project.assignedOwnerName || "Unassigned";
        const existing = ownerMap.get(ownerId) || {
          ownerId,
          ownerName,
          totalProjects: 0,
          completedTasks: 0,
          totalTasks: 0,
          gokwikTime: 0,
          merchantTime: 0,
          projectNames: [],
        };

        existing.totalProjects++;
        existing.projectNames.push(project.merchantName);
        existing.totalTasks += project.checklist.filter((c) => c.ownerTeam === team).length;
        existing.completedTasks += project.checklist.filter(
          (c) => c.ownerTeam === team && c.completed,
        ).length;

        // Sum time from ALL checklist items (not just this team's)
        const ownerProjectTime = calculateTimeFromChecklist(project.checklist);
        existing.gokwikTime += ownerProjectTime.gokwik;
        existing.merchantTime += ownerProjectTime.merchant;

        ownerMap.set(ownerId, existing);
      });

      return {
        team,
        teamLabel: teamLabels[team],
        projectCount: teamProjects.length,
        pendingCount: teamProjects.filter((p) => p.pendingAcceptance).length,
        completedTasks: teamCompletedTasks,
        totalTasks: teamTotalTasks,
        gokwikTime: teamGokwikTime,
        merchantTime: teamMerchantTime,
        owners: Array.from(ownerMap.values()).sort((a, b) => b.totalProjects - a.totalProjects),
      };
    });
  }, [projects]);

  const toggleProjectExpand = (projectId: string) => {
    setExpandedProjects((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(projectId)) newSet.delete(projectId);
      else newSet.add(projectId);
      return newSet;
    });
  };

  const filteredOwners = useMemo(() => {
    const managerProfiles = allProfiles.filter((p) => p.team === "manager");
    if (teamFilter.length === 0) {
      return allProfiles;
    }
    const teamProfiles = allProfiles.filter((p) => teamFilter.includes(p.team));
    managerProfiles.forEach((mp) => {
      if (!teamProfiles.find((tp) => tp.id === mp.id)) {
        teamProfiles.push(mp);
      }
    });
    return teamProfiles;
  }, [allProfiles, teamFilter]);

  // Bulk selection helpers
  const toggleProjectSelection = (projectId: string) => {
    setSelectedProjects((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(projectId)) newSet.delete(projectId);
      else newSet.add(projectId);
      return newSet;
    });
  };

  const toggleSelectAll = (projectIds: string[]) => {
    setSelectedProjects((prev) => {
      const allSelected = projectIds.every((id) => prev.has(id));
      return allSelected ? new Set() : new Set(projectIds);
    });
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedProjects);
    for (const id of ids) {
      deleteProject(id);
    }
    setSelectedProjects(new Set());
    setBulkDeleteDialogOpen(false);
    toast.success(`Deleted ${ids.length} project(s)`);
  };

  const handleBulkArchive = () => {
    const ids = Array.from(selectedProjects);
    for (const id of ids) {
      archiveProject(id, true);
    }
    setSelectedProjects(new Set());
    setBulkArchiveDialogOpen(false);
    toast.success(`Archived ${ids.length} project(s)`);
  };

  const handleBulkStateUpdate = async () => {
    const ids = Array.from(selectedProjects);
    for (const id of ids) {
      const project = projects.find((p) => p.id === id);
      if (project) {
        updateProject({ ...project, projectState: bulkStateValue });
      }
    }
    setSelectedProjects(new Set());
    setBulkStateDialogOpen(false);
    toast.success(
      `Updated ${ids.length} project(s) to ${stateLabelsFromCtx[bulkStateValue] || projectStateLabels[bulkStateValue]}`,
    );
  };

  const handleBulkEdit = async (
    updates: Partial<BulkFieldUpdates>,
    customFieldUpdates?: Record<string, string>,
  ) => {
    const ids = Array.from(selectedProjects);
    for (const id of ids) {
      const project = projects.find((p) => p.id === id);
      if (!project) continue;
      const patched = { ...project };
      if (updates.projectState !== undefined) patched.projectState = updates.projectState;
      if (updates.platform !== undefined) patched.platform = updates.platform;
      if (updates.category !== undefined) patched.category = updates.category;
      if (updates.arr !== undefined) patched.arr = updates.arr;
      if (updates.txnsPerDay !== undefined) patched.txnsPerDay = updates.txnsPerDay;
      if (updates.aov !== undefined) patched.aov = updates.aov;
      if (updates.salesSpoc !== undefined) patched.salesSpoc = updates.salesSpoc;
      if (updates.integrationType !== undefined) patched.integrationType = updates.integrationType;
      if (updates.pgOnboarding !== undefined) patched.pgOnboarding = updates.pgOnboarding;
      if (updates.goLivePercent !== undefined) patched.goLivePercent = updates.goLivePercent;
      if (updates.brandUrl !== undefined)
        patched.links = { ...patched.links, brandUrl: updates.brandUrl };
      if (updates.jiraLink !== undefined)
        patched.links = { ...patched.links, jiraLink: updates.jiraLink };
      if (updates.brdLink !== undefined)
        patched.links = { ...patched.links, brdLink: updates.brdLink };
      if (updates.mintChecklistLink !== undefined)
        patched.links = { ...patched.links, mintChecklistLink: updates.mintChecklistLink };
      if (updates.integrationChecklistLink !== undefined)
        patched.links = {
          ...patched.links,
          integrationChecklistLink: updates.integrationChecklistLink,
        };
      if (updates.kickOffDate !== undefined)
        patched.dates = { ...patched.dates, kickOffDate: updates.kickOffDate };
      if (updates.expectedGoLiveDate !== undefined)
        patched.dates = { ...patched.dates, expectedGoLiveDate: updates.expectedGoLiveDate };
      if (updates.goLiveDate !== undefined)
        patched.dates = { ...patched.dates, goLiveDate: updates.goLiveDate };
      if (updates.mintNotes !== undefined)
        patched.notes = { ...patched.notes, mintNotes: updates.mintNotes };
      if (updates.projectNotes !== undefined)
        patched.notes = { ...patched.notes, projectNotes: updates.projectNotes };
      if (updates.currentStageComment !== undefined)
        patched.notes = { ...patched.notes, currentStageComment: updates.currentStageComment };
      if (updates.stage2Comment !== undefined)
        patched.notes = { ...patched.notes, stage2Comment: updates.stage2Comment };
      updateProject(patched);

      // Save custom field values
      if (customFieldUpdates && Object.keys(customFieldUpdates).length > 0) {
        for (const [fieldId, value] of Object.entries(customFieldUpdates)) {
          const { data: existing } = await supabase
            .from("custom_field_values")
            .select("id")
            .eq("project_id", id)
            .eq("field_id", fieldId)
            .maybeSingle();
          if (existing) {
            await supabase.from("custom_field_values").update({ value }).eq("id", existing.id);
          } else {
            await supabase.from("custom_field_values").insert({
              project_id: id,
              field_id: fieldId,
              value,
              tenant_id: currentUser?.tenantId || null,
            });
          }
        }
      }
    }
    setSelectedProjects(new Set());
    toast.success(`Updated ${ids.length} project(s)`);
  };

  // Helper to get project stage label (next incomplete checklist item from current owner team)
  const getProjectStageLabel = (p: Project) => {
    const teamItems = p.checklist.filter((c) => c.ownerTeam === p.currentOwnerTeam);
    const nextItem = teamItems.find((c) => !c.completed) || p.checklist.find((c) => !c.completed);
    return nextItem ? nextItem.title : "All Complete";
  };

  // Collect unique stage labels for filter dropdown
  const uniqueStageLabels = useMemo(() => {
    const labels = new Set<string>();
    projects.forEach((p) => labels.add(getProjectStageLabel(p)));
    return Array.from(labels).sort();
  }, [projects]);

  const uniquePlatforms = useMemo(() => {
    const vals = new Set<string>();
    projects.forEach((p) => {
      if (p.platform) vals.add(p.platform);
    });
    return Array.from(vals).sort();
  }, [projects]);

  const uniqueCategories = useMemo(() => {
    const vals = new Set<string>();
    projects.forEach((p) => {
      if (p.category) vals.add(p.category);
    });
    return Array.from(vals).sort();
  }, [projects]);

  const lvFilteredOwners = useMemo(() => {
    const managerProfiles = allProfiles.filter((p) => p.team === "manager");
    if (lvTeamFilter.length === 0) return allProfiles;
    const teamProfiles = allProfiles.filter((p) => lvTeamFilter.includes(p.team));
    managerProfiles.forEach((mp) => {
      if (!teamProfiles.find((tp) => tp.id === mp.id)) teamProfiles.push(mp);
    });
    return teamProfiles;
  }, [allProfiles, lvTeamFilter]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <div className="h-12 w-12 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-lg text-muted-foreground">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  // Filter projects with new filters
  const filteredProjects = projects.filter((p) => {
    if (p.archived) return false;
    const matchesSearch =
      p.merchantName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.mid.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesTeam = teamFilter.length === 0 || teamFilter.includes(p.currentOwnerTeam);
    const matchesOwner =
      ownerFilter.length === 0 ||
      (ownerFilter.includes("unassigned")
        ? !p.assignedOwner
        : ownerFilter.includes(p.assignedOwner || ""));
    const matchesStage = stageFilter.length === 0 || stageFilter.includes(getProjectStageLabel(p));
    const matchesState = stateFilter.length === 0 || stateFilter.includes(p.projectState);
    const matchesPlatform =
      platformFilter.length === 0 || platformFilter.includes(p.platform || "");
    const matchesCategory =
      categoryFilter.length === 0 || categoryFilter.includes(p.category || "");
    const matchesResponsibility =
      responsibilityFilter.length === 0 ||
      responsibilityFilter.includes(p.currentResponsibility || "");
    const matchesArrMin = !arrMin || arrToCrore(p.arr) >= parseFloat(arrMin);
    const matchesArrMax = !arrMax || arrToCrore(p.arr) <= parseFloat(arrMax);
    const matchesKickOffFrom = !kickOffFrom || p.dates.kickOffDate >= kickOffFrom;
    const matchesKickOffTo = !kickOffTo || p.dates.kickOffDate <= kickOffTo;
    const matchesGoLiveFrom =
      !goLiveFrom ||
      (p.dates.goLiveDate && p.dates.goLiveDate >= goLiveFrom) ||
      (p.dates.expectedGoLiveDate && p.dates.expectedGoLiveDate >= goLiveFrom);
    const matchesGoLiveTo =
      !goLiveTo ||
      (p.dates.goLiveDate && p.dates.goLiveDate <= goLiveTo) ||
      (p.dates.expectedGoLiveDate && p.dates.expectedGoLiveDate <= goLiveTo);
    const matchesExpectedGoLiveFrom =
      !expectedGoLiveFrom ||
      (p.dates.expectedGoLiveDate && p.dates.expectedGoLiveDate >= expectedGoLiveFrom);
    const matchesExpectedGoLiveTo =
      !expectedGoLiveTo ||
      (p.dates.expectedGoLiveDate && p.dates.expectedGoLiveDate <= expectedGoLiveTo);
    const matchesExpectedGoLiveNone = !expectedGoLiveNone || !p.dates.expectedGoLiveDate;
    const matchesCustomFields = Object.entries(customFieldFilters).every(([fieldId, vals]) => {
      if (!vals || vals.length === 0) return true;
      const v = customValuesMap[p.id]?.[fieldId] || "";
      return vals.includes(v);
    });
    const matchesUnderIntegration = !underIntegrationFilter || isProjectUnderIntegration(p);
    const matchesFunnelStage =
      funnelStageFilter.length === 0 || funnelStageFilter.includes(getProjectFunnelStage(p));
    return (
      matchesSearch &&
      matchesTeam &&
      matchesOwner &&
      matchesStage &&
      matchesState &&
      matchesPlatform &&
      matchesCategory &&
      matchesResponsibility &&
      matchesArrMin &&
      matchesArrMax &&
      matchesKickOffFrom &&
      matchesKickOffTo &&
      matchesGoLiveFrom &&
      matchesGoLiveTo &&
      matchesExpectedGoLiveFrom &&
      matchesExpectedGoLiveTo &&
      matchesExpectedGoLiveNone &&
      matchesCustomFields &&
      matchesUnderIntegration &&
      matchesFunnelStage
    );
  });

  // Stats — filteredProjects already excludes archived (line 538), so always use it
  const displayProjects = filteredProjects;
  // Drill-down popup for clickable dashboard cards
  const totalProjects = displayProjects.length;

  const completedProjects = displayProjects.filter((p) => p.projectState === "live").length;
  const activeProjects = displayProjects.filter(
    (p: Project) => p.projectState === "in_progress",
  ).length;

  // Time distribution - use checklist-level aggregation
  let totalGokwikTime = 0;
  let totalMerchantTime = 0;
  displayProjects.forEach((p) => {
    const time = calculateTimeFromChecklist(p.checklist);
    totalGokwikTime += time.gokwik;
    totalMerchantTime += time.merchant;
  });

  // Pipeline stats for overview
  const totalArr = displayProjects.reduce((s, p) => s + arrToCrore(p.arr), 0);
  const liveArr = displayProjects
    .filter((p) => p.projectState === "live")
    .reduce((s, p) => s + arrToCrore(p.arr), 0);

  const activeArr = displayProjects
    .filter((p: Project) => p.projectState === "in_progress")
    .reduce((s: number, p: Project) => s + arrToCrore(p.arr), 0);
  const blockedProjects = displayProjects.filter((p) => p.projectState === "blocked").length;
  const onHoldProjects = displayProjects.filter((p) => p.projectState === "on_hold").length;
  const inProgressNoExpectedGoLive = displayProjects.filter(
    (p: Project) => p.projectState === "in_progress" && !p.dates.expectedGoLiveDate,
  ).length;

  const underIntegrationCount = displayProjects.filter((p: Project) =>
    isProjectUnderIntegration(p),
  ).length;

  const handleAddProject = (project: Project) => {
    addProject(project);
    toast.success(`Added ${project.merchantName}`);
  };

  const filteredProjectIds = filteredProjects.map((p) => p.id);
  const allFilteredSelected =
    filteredProjectIds.length > 0 && filteredProjectIds.every((id) => selectedProjects.has(id));

  const clearFilters = () => {
    setTeamFilter([]);
    setOwnerFilter([]);
    setStageFilter([]);
    setStateFilter([]);
    setPlatformFilter([]);
    setCategoryFilter([]);
    setResponsibilityFilter([]);
    setArrMin("");
    setArrMax("");
    setKickOffFrom("");
    setKickOffTo("");
    setGoLiveFrom("");
    setGoLiveTo("");
    setExpectedGoLiveFrom("");
    setExpectedGoLiveTo("");
    setExpectedGoLiveNone(false);
    setCustomFieldFilters({});
    setUnderIntegrationFilter(false);
    setFunnelStageFilter([]);
  };

  const navigateToProjectsList = (opts?: { states?: string[]; needsAttention?: boolean; noGoLive?: boolean; upcomingGoLive?: boolean }) => {
    clearLvFilters();
    if (opts?.states) setLvStateFilter(opts.states);
    if (opts?.needsAttention) setLvNeedsAttentionOnly(true);
    if (opts?.noGoLive) {
      setLvExpectedGoLiveNone(true);
    }
    if (opts?.upcomingGoLive) {
      const today = new Date();
      setLvGoLiveFrom(today.toISOString().slice(0, 10));
    }
    openProjectView("list");
  };

  const activeCustomFieldCountTop = Object.values(customFieldFilters).filter(
    (v) => v && v.length > 0,
  ).length;
  const hasActiveFilters =
    teamFilter.length > 0 ||
    ownerFilter.length > 0 ||
    stageFilter.length > 0 ||
    stateFilter.length > 0 ||
    platformFilter.length > 0 ||
    categoryFilter.length > 0 ||
    responsibilityFilter.length > 0 ||
    arrMin ||
    arrMax ||
    kickOffFrom ||
    kickOffTo ||
    goLiveFrom ||
    goLiveTo ||
    expectedGoLiveFrom ||
    expectedGoLiveTo ||
    expectedGoLiveNone ||
    activeCustomFieldCountTop > 0 ||
    underIntegrationFilter ||
    funnelStageFilter.length > 0;

  // Independent list view filtering
  const lvFilteredProjects = projects.filter((p) => {
    if (p.archived) return false;
    const matchesSearch =
      p.merchantName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.mid.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesTeam = lvTeamFilter.length === 0 || lvTeamFilter.includes(p.currentOwnerTeam);
    const matchesOwner =
      lvOwnerFilter.length === 0 ||
      (lvOwnerFilter.includes("unassigned")
        ? !p.assignedOwner
        : lvOwnerFilter.includes(p.assignedOwner || ""));
    const matchesStage =
      lvStageFilter.length === 0 || lvStageFilter.includes(getProjectStageLabel(p));
    const matchesState = lvStateFilter.length === 0 || lvStateFilter.includes(p.projectState);
    const matchesPlatform =
      lvPlatformFilter.length === 0 || lvPlatformFilter.includes(p.platform || "");
    const matchesCategory =
      lvCategoryFilter.length === 0 || lvCategoryFilter.includes(p.category || "");
    const matchesResponsibility =
      lvResponsibilityFilter.length === 0 ||
      lvResponsibilityFilter.includes(p.currentResponsibility || "");
    const matchesArrMin = !lvArrMin || p.arr >= parseFloat(lvArrMin);
    const matchesArrMax = !lvArrMax || p.arr <= parseFloat(lvArrMax);
    const matchesKickOffFrom = !lvKickOffFrom || p.dates.kickOffDate >= lvKickOffFrom;
    const matchesKickOffTo = !lvKickOffTo || p.dates.kickOffDate <= lvKickOffTo;
    const matchesGoLiveFrom =
      !lvGoLiveFrom ||
      (p.dates.goLiveDate && p.dates.goLiveDate >= lvGoLiveFrom) ||
      (p.dates.expectedGoLiveDate && p.dates.expectedGoLiveDate >= lvGoLiveFrom);
    const matchesGoLiveTo =
      !lvGoLiveTo ||
      (p.dates.goLiveDate && p.dates.goLiveDate <= lvGoLiveTo) ||
      (p.dates.expectedGoLiveDate && p.dates.expectedGoLiveDate <= lvGoLiveTo);
    const matchesExpectedGoLiveNone = !lvExpectedGoLiveNone || !p.dates.expectedGoLiveDate;
    const matchesCustomFields = Object.entries(lvCustomFieldFilters).every(([fieldId, vals]) => {
      if (!vals || vals.length === 0) return true;
      const v = customValuesMap[p.id]?.[fieldId] || "";
      return vals.includes(v);
    });
    const matchesFunnelStage =
      lvFunnelStageFilter.length === 0 || lvFunnelStageFilter.includes(getProjectFunnelStage(p));
    const matchesNeedsAttention = !lvNeedsAttentionOnly || riskVerdicts[p.id]?.level === "high";
    return (
      matchesSearch &&
      matchesTeam &&
      matchesOwner &&
      matchesStage &&
      matchesState &&
      matchesPlatform &&
      matchesCategory &&
      matchesResponsibility &&
      matchesArrMin &&
      matchesArrMax &&
      matchesKickOffFrom &&
      matchesKickOffTo &&
      matchesGoLiveFrom &&
      matchesGoLiveTo &&
      matchesExpectedGoLiveNone &&
      matchesCustomFields &&
      matchesFunnelStage &&
      matchesNeedsAttention
    );
  });

  const clearLvFilters = () => {
    setLvTeamFilter([]);
    setLvOwnerFilter([]);
    setLvStageFilter([]);
    setLvStateFilter([]);
    setLvPlatformFilter([]);
    setLvCategoryFilter([]);
    setLvResponsibilityFilter([]);
    setLvArrMin("");
    setLvArrMax("");
    setLvKickOffFrom("");
    setLvKickOffTo("");
    setLvGoLiveFrom("");
    setLvGoLiveTo("");
    setLvExpectedGoLiveNone(false);
    setLvCustomFieldFilters({});
    setLvFunnelStageFilter([]);
    setLvNeedsAttentionOnly(false);
  };

  const lvFilteredProjectIds = lvFilteredProjects.map((project) => project.id);
  const allLvFilteredSelected =
    lvFilteredProjectIds.length > 0 && lvFilteredProjectIds.every((id) => selectedProjects.has(id));

  const lvActiveCustomFieldCount = Object.values(lvCustomFieldFilters).filter(
    (v) => v && v.length > 0,
  ).length;
  const activeCustomFieldCount = Object.values(customFieldFilters).filter(
    (v) => v && v.length > 0,
  ).length;
  const lvHasActiveFilters =
    lvTeamFilter.length > 0 ||
    lvOwnerFilter.length > 0 ||
    lvStageFilter.length > 0 ||
    lvStateFilter.length > 0 ||
    lvPlatformFilter.length > 0 ||
    lvCategoryFilter.length > 0 ||
    lvResponsibilityFilter.length > 0 ||
    lvArrMin ||
    lvArrMax ||
    lvKickOffFrom ||
    lvKickOffTo ||
    lvGoLiveFrom ||
    lvGoLiveTo ||
    lvActiveCustomFieldCount > 0 ||
    lvFunnelStageFilter.length > 0 ||
    lvNeedsAttentionOnly ||
    lvExpectedGoLiveNone;

  // Tab config for sidebar
  const TAB_CONFIG: Record<string, { icon: React.ReactNode; label: string }> = {
    dashboard: { icon: <PieChart className="h-4 w-4" />, label: "Dashboard" },
    projects: { icon: <FolderKanban className="h-4 w-4" />, label: "Projects" },
    listview: { icon: <List className="h-4 w-4" />, label: "List View" },
    calendar: { icon: <CalendarDays className="h-4 w-4" />, label: "Calendar" },
    reports: { icon: <TrendingUp className="h-4 w-4" />, label: "Reports" },
    checklist: { icon: <ListChecks className="h-4 w-4" />, label: "Checklist" },
    users: { icon: <Users className="h-4 w-4" />, label: "Users" },
    settings: { icon: <Settings className="h-4 w-4" />, label: "Settings" },
    risks: { icon: <ShieldAlert className="h-4 w-4" />, label: "Risks" },
    kanban: { icon: <FolderKanban className="h-4 w-4" />, label: "Kanban" },
    tenants: { icon: <Building2 className="h-4 w-4" />, label: "Tenants" },
    archived: { icon: <Archive className="h-4 w-4" />, label: "Archived" },
    golive: { icon: <CalendarDays className="h-4 w-4" />, label: "Go-Live" },
    "hi-there": { icon: <BuddyAvatar size={16} />, label: "Buddy" },
  };

  const SETTINGS_SUB_CONFIG: Record<
    string,
    { label: string; icon: LucideIcon; description: string }
  > = {
    general: {
      label: "General",
      icon: Settings,
      description: "Name, time zone and currency",
    },
    navigation: {
      label: "Navigation",
      icon: LayoutDashboard,
      description: "Reorder or hide menu items",
    },
    "customer-portal": {
      label: "Client portal",
      icon: Globe,
      description: "What clients can see",
    },
    users: {
      label: "Users",
      icon: Users,
      description: "Invite people and set roles",
    },
    fields: {
      label: "Standard fields",
      icon: Tag,
      description: "Rename or hide built-in fields",
    },
    "custom-fields": {
      label: "Custom fields",
      icon: ListPlus,
      description: "Add your own fields",
    },
    "checklist-forms": {
      label: "Checklist forms",
      icon: ClipboardList,
      description: "Questions to answer at each step",
    },
    "checklist-sets": {
      label: "Checklist sets",
      icon: ListChecks,
      description: "Reusable checklists by project type",
    },
    teams: {
      label: "Teams",
      icon: Users,
      description: "Who works on each stage",
    },
    funnel: {
      label: "Custom stages",
      icon: Filter,
      description: "The steps a project moves through",
    },
    workflows: {
      label: "AI workflows",
      icon: Sparkles,
      description: "Let Buddy handle repeat work",
    },
    "risk-rules": {
      label: "Risk rules",
      icon: ShieldAlert,
      description: "When a project is flagged",
    },
    buddy: {
      label: "Buddy",
      icon: Bot,
      description: "What Buddy can read and change",
    },
    "slack-alerts": {
      label: "Slack alerts",
      icon: Bell,
      description: "Which updates go to Slack",
    },
    email: {
      label: "Add new projects",
      icon: Mail,
      description: "Create projects from email or files",
    },
    integrations: {
      label: "Integrations",
      icon: Plug,
      description: "CRM, Jira, calendar and more",
    },
    "pivot-table": {
      label: "Pivot table",
      icon: Table2,
      description: "Explore your data",
    },
    "activity-log": {
      label: "Activity log",
      icon: History,
      description: "Who changed what, and when",
    },
  };

  const REPORTS_SUB_CONFIG: Record<
    string,
    { label: string; icon: LucideIcon; description: string }
  > = {
    predefined: {
      label: "Ready-made reports",
      icon: FileStack,
      description: "Revenue, delivery time and team load",
    },
    builder: {
      label: "Report builder",
      icon: Wrench,
      description: "Choose fields, filters and grouping",
    },
    scheduler: {
      label: "Scheduled reports",
      icon: Clock,
      description: "Email a report daily or weekly",
    },
    "pivot-table": {
      label: "Pivot Table",
      icon: Table2,
      description: "Slice projects by any two dimensions.",
    },
    "portal-visits": {
      label: "Portal visits",
      icon: Eye,
      description: "Which clients opened their portal",
    },
    "daily-report": {
      label: "Daily report",
      icon: CalendarDays,
      description: "What changed since yesterday",
    },
    "weekly-report": {
      label: "Weekly report",
      icon: CalendarRange,
      description: "Progress, slippage and go-lives",
    },
  };

  const handleTabDragStart = (tab: string) => setDraggedTab(tab);
  const handleTabDragOver = (e: React.DragEvent, targetTab: string) => {
    e.preventDefault();
    if (!draggedTab || draggedTab === targetTab) return;
    setTabOrder((prev) => {
      const newOrder = [...prev];
      const fromIdx = newOrder.indexOf(draggedTab);
      const toIdx = newOrder.indexOf(targetTab);
      if (fromIdx === -1 || toIdx === -1) return prev;
      newOrder.splice(fromIdx, 1);
      newOrder.splice(toIdx, 0, draggedTab);
      return newOrder;
    });
  };
  const handleTabDragEnd = () => {
    setDraggedTab(null);
    // Read through the setter: `tabOrder` here is the value from the render that
    // registered this handler, so the last drop would otherwise not be saved.
    setTabOrder((current) => {
      localStorage.setItem("manager_tab_order", JSON.stringify(current));
      return current;
    });
  };

  const handleColDragStart = (col: string) => setDraggedCol(col);
  const handleColDragOver = (targetCol: string) => {
    if (!draggedCol || draggedCol === targetCol) return;
    setListViewColumns((prev: string[]) => {
      const newCols = [...prev];
      const fromIdx = newCols.indexOf(draggedCol);
      const toIdx = newCols.indexOf(targetCol);
      if (fromIdx === -1 || toIdx === -1) return prev;
      newCols.splice(fromIdx, 1);
      newCols.splice(toIdx, 0, draggedCol);
      return newCols;
    });
  };
  const handleColDragEnd = (cols: string[]) => {
    setDraggedCol(null);
    localStorage.setItem("listview_columns", JSON.stringify(cols));
  };

  const handleNavToggle = async (navKey: string, enabled: boolean) => {
    const current = getNavVisibility();
    current[navKey] = enabled;
    await updateLabels({ nav_visibility: JSON.stringify(current) });
  };

  const PORTAL_TAB_ITEMS: { key: string; label: string; note?: string; defaultOff?: boolean }[] = [
    { key: "credentials", label: "Credentials" },
    { key: "my-actions", label: "My Actions" },
    { key: "faq", label: "FAQ & Help" },
    { key: "brd", label: "BRD Form", note: "Only appears when BRD is configured for a project" },
    { key: "simulator", label: "Payment Simulator", note: "Only appears when a simulator link is set on the project" },
    { key: "ai_chatbot", label: "AI Chatbot", note: "Floating assistant in the portal — off by default", defaultOff: true },
  ];

  const getPortalTabVisibility = (): Record<string, boolean> => {
    try {
      const saved = appLabels.portal_tab_visibility;
      if (saved) return JSON.parse(saved);
    } catch {}
    return Object.fromEntries(PORTAL_TAB_ITEMS.map((t) => [t.key, !t.defaultOff]));
  };
  const portalTabVisibility = getPortalTabVisibility();

  const handlePortalTabToggle = async (tabKey: string, enabled: boolean) => {
    const current = getPortalTabVisibility();
    current[tabKey] = enabled;
    await updateLabels({ portal_tab_visibility: JSON.stringify(current) });
  };

  const fetchProjectAiInsight = async () => {
    setProjectAiLoading(true);
    try {
      const topProjects = projectChecklistReport
        .slice(0, 10)
        .map(
          (p) =>
            `${p.merchantName}: ${p.stats.completedChecklist}/${p.stats.totalChecklist} tasks, ${formatDuration(p.stats.projectTime.gokwik + p.stats.projectTime.merchant)} total`,
        )
        .join("; ");
      const result = await fetchAiInsights({
        type: "insights",
        project: {
          merchantName: `Project & Checklist Summary: ${projects.length} total projects. Top by time: ${topProjects}`,
          mid: "PCR",
          currentStage: "overview",
          projectState: "overview",
          arr: 0,
          platform: "All",
          dates: { kickOffDate: "N/A" },
          currentOwnerTeam: "All",
          currentResponsibility: "N/A",
          checklist: [],
          transferHistory: [],
        },
      });
      setProjectAiInsight(result);
    } catch {
      setProjectAiInsight("Failed to generate AI insights.");
    } finally {
      setProjectAiLoading(false);
    }
  };

  const fetchTeamAiInsight = async () => {
    setTeamAiLoading(true);
    try {
      const teamSummary = teamOwnerReport
        .map(
          (t) =>
            `${t.teamLabel}: ${t.projectCount} projects, ${t.completedTasks}/${t.totalTasks} tasks, ${t.owners.length} owners`,
        )
        .join("; ");
      const result = await fetchAiInsights({
        type: "insights",
        project: {
          merchantName: `Team & Owner Summary: ${teamSummary}`,
          mid: "TOR",
          currentStage: "overview",
          projectState: "overview",
          arr: 0,
          platform: "All",
          dates: { kickOffDate: "N/A" },
          currentOwnerTeam: "All",
          currentResponsibility: "N/A",
          checklist: [],
          transferHistory: [],
        },
      });
      setTeamAiInsight(result);
    } catch {
      setTeamAiInsight("Failed to generate AI insights.");
    } finally {
      setTeamAiLoading(false);
    }
  };

  const isGokwikGeneral = currentUser?.team === "gokwik_general";
  // listview/kanban/golive used to be separate nav entries; all three are Projects views now.
  const GOKWIK_GENERAL_TABS = ["dashboard", "projects", "reports"];

  const isManagerOrAdmin = perms.isManagerOrAbove;
  const sidebarTabs = [
    ...tabOrder,
    ...(currentUser?.team === "super_admin" && !tabOrder.includes("tenants") ? ["tenants"] : []),
    ...(isManagerOrAdmin && !tabOrder.includes("archived") ? ["archived"] : []),
    ...(!tabOrder.includes("hi-there") ? ["hi-there"] : []),
  ]
    .filter(
      (tab) => !["listview", "kanban", "calendar", "checklist", "users", "golive"].includes(tab),
    )
    .filter((tab) => tab !== "tenants" || currentUser?.team === "super_admin")
    .filter((tab) => tab !== "archived" || isManagerOrAdmin)
    // Settings belongs to admins; managers run projects, not the workspace.
    .filter((tab) => tab !== "settings" || perms.canManageSettings)
    .filter((tab) => TAB_CONFIG[tab])
    .filter(
      (tab) =>
        navVisibility[tab] !== false ||
        tab === "tenants" ||
        tab === "settings" ||
        tab === "archived",
    )
    .filter((tab) => !isGokwikGeneral || GOKWIK_GENERAL_TABS.includes(tab) || tab === "hi-there")
    // Buddy is always first, whatever order the other tabs were dragged into.
    .sort((a, b) => (a === "hi-there" ? -1 : b === "hi-there" ? 1 : 0));

  const openProjectView = (view: ProjectView) => {
    navigate({ to: projectViewPath(view) });
  };

  // Leaving Projects for another tab drops the view from the URL, so remember it
  // and restore it when the user comes back.
  const openTab = (tab: string) => {
    if (tab === "projects") return openProjectView(lastProjectViewRef.current);
    navigate({ to: pathForTab(tab) });
  };

  // Render a single nav item. Reports and Settings are plain destinations: each
  // opens a page of cards rather than unfolding a second list in the sidebar.
  const renderNavItem = (tab: string) => {
    const isActive = activeTab === tab;

    return (
      <div key={tab}>
        <button
          onClick={() => openTab(tab)}
          draggable
          onDragStart={() => handleTabDragStart(tab)}
          onDragOver={(e) => handleTabDragOver(e, tab)}
          onDragEnd={handleTabDragEnd}
          className={cn(
            "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg transition-all duration-200 text-left group",
            isActive
              ? "bg-primary/10 text-primary font-semibold"
              : "hover:bg-muted/60 text-sidebar-foreground",
            draggedTab === tab ? "opacity-50" : "",
          )}
        >
          <span
            className={cn(
              "flex items-center justify-center h-7 w-7 shrink-0 transition-colors",
              isActive
                ? "text-primary"
                : "text-sidebar-foreground/70 group-hover:text-sidebar-foreground",
            )}
          >
            {TAB_CONFIG[tab].icon}
          </span>
          <span className="text-sm flex-1">{TAB_CONFIG[tab].label}</span>
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-0 flex-1 overflow-hidden bg-[hsl(var(--surface-2))] text-foreground flex">
      {/* Left Sidebar — collapsible */}
      <aside
        className={cn(
          "bg-sidebar text-sidebar-foreground flex flex-col shrink-0 transition-all duration-300 relative border-r border-sidebar-border",
          sidebarCollapsed ? "w-16" : "w-[212px]",
        )}
      >
        {/* Logo & Title */}
        <div className="px-4 py-4">
          <div className="flex items-center gap-3">
            {appLabels.org_logo_url ? (
              <img
                src={appLabels.org_logo_url}
                alt="Logo"
                className={cn(
                  "rounded-xl object-contain shadow-lg ring-2 ring-primary/20",
                  sidebarCollapsed ? "h-8 w-8" : "h-12 w-12",
                )}
              />
            ) : (
              <div
                className={cn(
                  "rounded-xl gradient-primary flex items-center justify-center shadow-[var(--shadow-soft)]",
                  sidebarCollapsed ? "h-8 w-8" : "h-11 w-11",
                )}
              >
                <BarChart3
                  className={cn(
                    sidebarCollapsed ? "h-4 w-4" : "h-5 w-5",
                    "text-primary-foreground",
                  )}
                />
              </div>
            )}
            {!sidebarCollapsed && (
              <>
                <div className="min-w-0 flex-1">
                  <h1 className="font-semibold text-base leading-tight text-sidebar-foreground truncate">
                    {appLabels.app_title}
                  </h1>
                </div>
                <div className="flex shrink-0 items-center gap-0.5 [&_button]:text-sidebar-foreground/70 [&_button:hover]:text-sidebar-foreground">
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    title="Search (⌘K)"
                    aria-label="Search projects"
                    aria-expanded={searchOpen}
                    className={cn(
                      "rounded-md p-1.5 transition-colors hover:bg-sidebar-accent/60",
                      searchOpen || searchQuery ? "!text-primary" : "",
                    )}
                  >
                    <Search className="h-4 w-4" />
                  </button>
                  <NotificationCenter />
                  <button
                    type="button"
                    onClick={() => setSidebarCollapsed(true)}
                    title="Collapse sidebar"
                    aria-label="Collapse sidebar"
                    className="rounded-md p-1.5 transition-colors hover:bg-sidebar-accent/60"
                  >
                    <PanelLeftClose className="h-4 w-4" />
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Collapsed rail: the same three, stacked, since 16 columns cannot
              hold them in a row. */}
          {sidebarCollapsed && (
            <div className="mt-3 flex flex-col items-center gap-1 [&_button]:text-sidebar-foreground/70 [&_button:hover]:text-sidebar-foreground">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                title="Search (⌘K)"
                aria-label="Search projects"
                className="rounded-md p-2 transition-colors hover:bg-sidebar-accent/60"
              >
                <Search className="h-4 w-4" />
              </button>
              <NotificationCenter />
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand sidebar"
                aria-label="Expand sidebar"
                className="rounded-md p-2 transition-colors hover:bg-sidebar-accent/60"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        <GlobalSearch
          open={searchOpen}
          onOpenChange={setSearchOpen}
          projects={projects}
          onFilterList={setSearchQuery}
        />

        {/* Navigation */}
        <nav className="flex-1 px-2 pb-2 pt-8 overflow-y-auto">
          <div className="space-y-0.5">
            {sidebarTabs.map((tab) =>
              sidebarCollapsed ? (
                <button
                  key={tab}
                  onClick={() => openTab(tab)}
                  className={cn(
                    "w-full flex items-center justify-center p-2.5 rounded-lg transition-all duration-200",
                    activeTab === tab
                      ? "bg-primary/10 text-primary"
                      : "hover:bg-muted/60 text-sidebar-foreground",
                  )}
                  title={TAB_CONFIG[tab]?.label}
                >
                  {TAB_CONFIG[tab]?.icon}
                </button>
              ) : (
                renderNavItem(tab)
              ),
            )}
          </div>

          {/* Recent projects */}
          {!sidebarCollapsed && projects.length > 0 && (
            <div className="mt-4 px-1">
              <p className="px-2 pb-1.5 text-xs font-semibold text-sidebar-foreground/50">Recent projects</p>
              <div className="space-y-0.5">
                {[...projects]
                  .filter((p) => !p.archived)
                  .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))
                  .slice(0, 5)
                  .map((p, i) => {
                    const colors = ["bg-indigo-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-purple-500"];
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => navigate({ to: "/projects/$projectId", params: { projectId: p.id } })}
                        className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left hover:bg-muted/60 transition-colors"
                      >
                        <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-xs font-bold text-white", colors[i % colors.length])}>
                          {p.merchantName.charAt(0).toUpperCase()}
                        </span>
                        <span className="text-sm text-sidebar-foreground truncate">{p.merchantName}</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </nav>

        {/* Account — who you are, and the two things you do from here, as icons
            rather than a menu that hid them one click deep. */}
        <div className="p-2">
          <div
            className={cn(
              "flex items-center gap-1 rounded-lg p-1",
              sidebarCollapsed && "flex-col gap-1.5",
            )}
          >
            {/* Support grants still need somewhere to live; the avatar opens them
                when there are any, and is plain identity when there are none. */}
            {myAccess.length > 0 ? (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    title={`${currentUser?.name} — ${teamLabels[currentUser?.team ?? ""] || "Manager"} · Support access`}
                    aria-label="Support access"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground shadow-sm ring-offset-2 ring-offset-sidebar-background transition-shadow hover:ring-2 hover:ring-primary/40 overflow-hidden"
                  >
                    {currentUser?.avatarUrl
                      ? <img src={currentUser.avatarUrl} alt="" className="h-full w-full object-cover" />
                      : currentUser?.name.charAt(0)}
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" align="start" className="w-52 p-1.5">
                  <button
                    type="button"
                    onClick={() => setProfileOpen(true)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted mb-1"
                  >
                    <span className="text-xs font-medium truncate">{currentUser?.name}</span>
                    <span className="ml-auto text-2xs text-muted-foreground">Edit profile</span>
                  </button>
                  <div className="border-t border-border/50 pt-1">
                    <p className="px-2 pb-1 text-2xs font-medium text-muted-foreground">
                      Support access
                    </p>
                    {myAccess.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => enterTenant.mutate(g.tenant_id)}
                        disabled={g.tenant_id === currentUser?.supportTenantId}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted disabled:opacity-50"
                      >
                        <ShieldCheck className="h-4 w-4 shrink-0 text-warning-strong" />
                        <span className="min-w-0 flex-1 truncate">
                          {g.tenants?.name || "Workspace"}
                        </span>
                        {g.tenant_id === currentUser?.supportTenantId && (
                          <span className="shrink-0 text-2xs text-muted-foreground">in</span>
                        )}
                      </button>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            ) : (
              <button
                type="button"
                title="Edit profile"
                onClick={() => setProfileOpen(true)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground shadow-sm hover:ring-2 hover:ring-primary/40 ring-offset-1 ring-offset-sidebar-background transition-shadow overflow-hidden"
              >
                {currentUser?.avatarUrl
                  ? <img src={currentUser.avatarUrl} alt="" className="h-full w-full object-cover" />
                  : currentUser?.name.charAt(0)}
              </button>
            )}

            {!sidebarCollapsed && (
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-xs font-medium leading-tight text-sidebar-foreground">
                  {currentUser?.name}
                </span>
                <span className="block truncate text-2xs leading-tight text-sidebar-foreground/60">
                  {teamLabels[currentUser?.team ?? ""] || "Manager"}
                </span>
              </span>
            )}

            <ThemeToggle className="h-7 w-7 shrink-0 text-sidebar-foreground hover:bg-sidebar-accent/60" />
            <Button
              variant="ghost"
              size="icon"
              onClick={logout}
              title="Logout"
              aria-label="Logout"
              className="h-7 w-7 shrink-0 text-sidebar-foreground/60 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex min-h-0 flex-col min-w-0">
        {/* Content Area — the projects tab fills the viewport and scrolls
            inside its board/tables; every other tab scrolls the page. */}
        <div
          className={cn(
            "min-h-0 flex-1 app-shell-surface",
            activeTab === "projects" || activeTab === "hi-there"
              ? "flex flex-col overflow-hidden"
              : "overflow-auto",
          )}
        >
          <div
            className={cn(
              "p-4 sm:p-6",
              (activeTab === "projects" || activeTab === "hi-there") &&
                "flex min-h-0 flex-1 flex-col",
            )}
          >
            {activeTab === "projects" && (
              <>
              <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1" role="tablist" aria-label="Project views">
                  {[
                    {
                      value: "kanban",
                      label: "Kanban",
                      icon: <GripVertical className="h-3.5 w-3.5" />,
                    },
                    { value: "list", label: "List", icon: <List className="h-3.5 w-3.5" /> },
                    {
                      value: "golive",
                      label: "Go-Live",
                      icon: <CalendarDays className="h-3.5 w-3.5" />,
                    },
                  ].map(({ value, label, icon }) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={projectView === value}
                      onClick={() => openProjectView(value as "kanban" | "list" | "golive")}
                      className={cn(
                        "flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
                        projectView === value
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {icon}
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <div ref={setProjectToolbarHost} className="flex flex-wrap items-center gap-2" />
                  {!isGokwikGeneral && (
                    <div className="flex items-center gap-1 border-l border-border/60 pl-2">
                    <Button
                      onClick={() =>
                        exportProjectsToCSV(
                          projects,
                          {
                            teamLabels,
                            stateLabels: stateLabelsFromCtx,
                            responsibilityLabels,
                            getLabel: (k: string) => appLabels[k] || k,
                          },
                          { fields: customFields, valuesMap: customValuesMap },
                          checklistTeamSlugs,
                        )
                      }
                      variant="outline"
                      size="icon"
                      className="h-8 w-8"
                      title="Export CSV"
                      aria-label="Export CSV"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      onClick={() => setCsvDialogOpen(true)}
                      variant="outline"
                      size="icon"
                      className="h-8 w-8"
                      title="Import CSV"
                      aria-label="Import CSV"
                    >
                      <Upload className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      onClick={() => setAddDialogOpen(true)}
                      size="icon"
                      className="h-8 w-8"
                      title="Add project"
                      aria-label="Add project"
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                    </div>
                  )}
                </div>
              </div>

              {/* Shared filter bar across all project views */}
              <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b bg-muted/30 rounded-md mb-2">
                {/* Needs Attention toggle */}
                <button
                  type="button"
                  onClick={() => setLvNeedsAttentionOnly((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-2xs font-medium transition-colors border",
                    lvNeedsAttentionOnly
                      ? "bg-destructive/10 text-destructive border-destructive/30"
                      : "bg-background text-foreground border-border hover:bg-muted",
                  )}
                >
                  <Eye className="h-3 w-3" />
                  At Risk
                  {lvNeedsAttentionOnly && (
                    <X
                      className="h-2.5 w-2.5 ml-0.5 opacity-70"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLvNeedsAttentionOnly(false);
                      }}
                    />
                  )}
                </button>

                {/* Multi-value filter pills */}
                {[
                  {
                    label: "Team",
                    values: lvTeamFilter,
                    setter: setLvTeamFilter,
                    options: checklistTeamSlugs.map((slug) => ({
                      value: slug,
                      label: teamLabels[slug] || slug,
                    })),
                  },
                  {
                    label: "State",
                    values: lvStateFilter,
                    setter: setLvStateFilter,
                    options: (Object.keys(projectStateLabels) as ProjectState[]).map((s) => ({
                      value: s,
                      label: stateLabelsFromCtx[s] || projectStateLabels[s],
                    })),
                  },
                  {
                    label: "Owner",
                    values: lvOwnerFilter,
                    setter: setLvOwnerFilter,
                    options: [
                      { value: "unassigned", label: "Unassigned" },
                      ...lvFilteredOwners.map((o) => ({ value: o.id, label: o.name })),
                    ],
                  },
                  {
                    label: "Platform",
                    values: lvPlatformFilter,
                    setter: setLvPlatformFilter,
                    options: uniquePlatforms.map((p) => ({ value: p, label: p })),
                  },
                  {
                    label: "Category",
                    values: lvCategoryFilter,
                    setter: setLvCategoryFilter,
                    options: uniqueCategories.map((c) => ({ value: c, label: c })),
                  },
                  {
                    label: "Responsibility",
                    values: lvResponsibilityFilter,
                    setter: setLvResponsibilityFilter,
                    options: [
                      { value: "gokwik", label: responsibilityLabels.gokwik },
                      { value: "merchant", label: responsibilityLabels.merchant },
                      { value: "neutral", label: "Neutral" },
                    ],
                  },
                  {
                    label: "Stage",
                    values: lvFunnelStageFilter,
                    setter: setLvFunnelStageFilter,
                    options: (
                      [
                        "sales",
                        "pre_integration",
                        "under_integration",
                        "live",
                        "none",
                      ] as FunnelStage[]
                    ).map((s) => ({ value: s, label: funnelStageLabels[s] })),
                  },
                ].map(({ label, values, setter, options }) => (
                  <Popover key={label}>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-2xs font-medium transition-colors border",
                          values.length > 0
                            ? "bg-primary/10 text-foreground border-primary/30"
                            : "bg-background text-foreground border-border hover:bg-muted",
                        )}
                      >
                        {values.length > 0 ? `${label}: ${values.length}` : label}
                        <ChevronDown className="h-2.5 w-2.5 opacity-50" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-52 p-2">
                      <div className="max-h-48 overflow-y-auto space-y-0.5">
                        {options.map((opt) => (
                          <label
                            key={opt.value}
                            className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-xs"
                          >
                            <Checkbox
                              checked={values.includes(opt.value)}
                              onCheckedChange={() => toggleFilterValue(setter, opt.value)}
                            />
                            <span className="truncate">{opt.label}</span>
                          </label>
                        ))}
                      </div>
                      {values.length > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="w-full mt-1 h-7 text-xs"
                          onClick={() => setter([])}
                        >
                          Clear
                        </Button>
                      )}
                    </PopoverContent>
                  </Popover>
                ))}

                {/* Active filter pills */}
                {[
                  ...lvTeamFilter.map((v) => ({
                    label: teamLabels[v as keyof typeof teamLabels] || v,
                    clear: () => setLvTeamFilter((p) => p.filter((x) => x !== v)),
                  })),
                  ...lvStateFilter.map((v) => ({
                    label:
                      stateLabelsFromCtx[v as ProjectState] ||
                      projectStateLabels[v as ProjectState] ||
                      v,
                    clear: () => setLvStateFilter((p) => p.filter((x) => x !== v)),
                  })),
                  ...lvOwnerFilter.map((v) => ({
                    label: allProfiles.find((o) => o.id === v)?.name || v,
                    clear: () => setLvOwnerFilter((p) => p.filter((x) => x !== v)),
                  })),
                  ...lvPlatformFilter.map((v) => ({
                    label: v,
                    clear: () => setLvPlatformFilter((p) => p.filter((x) => x !== v)),
                  })),
                  ...lvCategoryFilter.map((v) => ({
                    label: v,
                    clear: () => setLvCategoryFilter((p) => p.filter((x) => x !== v)),
                  })),
                  ...lvResponsibilityFilter.map((v) => ({
                    label: responsibilityLabels[v as keyof typeof responsibilityLabels] || v,
                    clear: () => setLvResponsibilityFilter((p) => p.filter((x) => x !== v)),
                  })),
                  ...lvFunnelStageFilter.map((v) => ({
                    label: funnelStageLabels[v as FunnelStage] || v,
                    clear: () => setLvFunnelStageFilter((p) => p.filter((x) => x !== v)),
                  })),
                ].map(({ label, clear }) => (
                  <span
                    key={label}
                    className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-2xs font-medium bg-primary/10 text-foreground border border-primary/30"
                  >
                    {label}
                    <button
                      type="button"
                      onClick={clear}
                      className="opacity-60 hover:opacity-100"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}

                {/* Advanced filter pills — shown when toggled on via "+ Add filter" */}
                {lvVisibleAdvanced.includes("arr") && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-2xs font-medium transition-colors border",
                          lvArrMin || lvArrMax
                            ? "bg-primary/10 text-foreground border-primary/30"
                            : "bg-background text-foreground border-border hover:bg-muted",
                        )}
                      >
                        {lvArrMin || lvArrMax ? `ARR: ${lvArrMin || "0"}–${lvArrMax || "∞"}` : "ARR"}
                        <ChevronDown className="h-2.5 w-2.5 opacity-50" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-56 p-3 space-y-2">
                      <label className="block text-xs text-foreground font-medium">ARR range (Cr)</label>
                      <div className="flex items-center gap-1.5">
                        <input type="number" placeholder="Min" value={lvArrMin} onChange={(e) => setLvArrMin(e.target.value)} className="flex-1 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary" />
                        <span className="text-xs text-muted-foreground">&ndash;</span>
                        <input type="number" placeholder="Max" value={lvArrMax} onChange={(e) => setLvArrMax(e.target.value)} className="flex-1 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary" />
                      </div>
                      {(lvArrMin || lvArrMax) && (
                        <Button variant="ghost" size="sm" className="w-full mt-1 h-7 text-xs" onClick={() => { setLvArrMin(""); setLvArrMax(""); }}>Clear</Button>
                      )}
                    </PopoverContent>
                  </Popover>
                )}
                {lvVisibleAdvanced.includes("kickoff") && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-2xs font-medium transition-colors border",
                          lvKickOffFrom || lvKickOffTo
                            ? "bg-primary/10 text-foreground border-primary/30"
                            : "bg-background text-foreground border-border hover:bg-muted",
                        )}
                      >
                        {lvKickOffFrom || lvKickOffTo ? `Kick-off: ${lvKickOffFrom || "…"}–${lvKickOffTo || "…"}` : "Kick-off Date"}
                        <ChevronDown className="h-2.5 w-2.5 opacity-50" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-56 p-3 space-y-2">
                      <label className="block text-xs text-foreground font-medium">Kick-off date range</label>
                      <div className="flex items-center gap-1.5">
                        <input type="date" value={lvKickOffFrom} onChange={(e) => setLvKickOffFrom(e.target.value)} className="flex-1 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary" />
                        <span className="text-xs text-muted-foreground">&ndash;</span>
                        <input type="date" value={lvKickOffTo} onChange={(e) => setLvKickOffTo(e.target.value)} className="flex-1 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary" />
                      </div>
                      {(lvKickOffFrom || lvKickOffTo) && (
                        <Button variant="ghost" size="sm" className="w-full mt-1 h-7 text-xs" onClick={() => { setLvKickOffFrom(""); setLvKickOffTo(""); }}>Clear</Button>
                      )}
                    </PopoverContent>
                  </Popover>
                )}
                {lvVisibleAdvanced.includes("golive") && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-2xs font-medium transition-colors border",
                          lvGoLiveFrom || lvGoLiveTo
                            ? "bg-primary/10 text-foreground border-primary/30"
                            : "bg-background text-foreground border-border hover:bg-muted",
                        )}
                      >
                        {lvGoLiveFrom || lvGoLiveTo ? `Go-live: ${lvGoLiveFrom || "…"}–${lvGoLiveTo || "…"}` : "Go-live Date"}
                        <ChevronDown className="h-2.5 w-2.5 opacity-50" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-56 p-3 space-y-2">
                      <label className="block text-xs text-foreground font-medium">Go-live date range</label>
                      <div className="flex items-center gap-1.5">
                        <input type="date" value={lvGoLiveFrom} onChange={(e) => setLvGoLiveFrom(e.target.value)} className="flex-1 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary" />
                        <span className="text-xs text-muted-foreground">&ndash;</span>
                        <input type="date" value={lvGoLiveTo} onChange={(e) => setLvGoLiveTo(e.target.value)} className="flex-1 rounded border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary" />
                      </div>
                      {(lvGoLiveFrom || lvGoLiveTo) && (
                        <Button variant="ghost" size="sm" className="w-full mt-1 h-7 text-xs" onClick={() => { setLvGoLiveFrom(""); setLvGoLiveTo(""); }}>Clear</Button>
                      )}
                    </PopoverContent>
                  </Popover>
                )}
                {lvVisibleAdvanced.includes("noExpectedGoLive") && (
                  <button
                    type="button"
                    onClick={() => setLvExpectedGoLiveNone((v) => !v)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-2xs font-medium transition-colors border",
                      lvExpectedGoLiveNone
                        ? "bg-primary/10 text-foreground border-primary/30"
                        : "bg-background text-foreground border-border hover:bg-muted",
                    )}
                  >
                    No Expected Go-live
                    {lvExpectedGoLiveNone && (
                      <X className="h-2.5 w-2.5 ml-0.5 opacity-70" onClick={(e) => { e.stopPropagation(); setLvExpectedGoLiveNone(false); }} />
                    )}
                  </button>
                )}

                {/* Add filter — shows available fields to toggle on */}
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-2xs font-medium transition-colors border bg-background text-foreground border-border hover:bg-muted border-dashed"
                    >
                      <Plus className="h-2.5 w-2.5" />
                      Add filter
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-52 p-2">
                    <p className="text-xs font-semibold text-muted-foreground px-2 py-1.5">Add a filter</p>
                    <div className="max-h-56 overflow-y-auto space-y-0.5">
                      {[
                        { key: "arr", label: "ARR Range" },
                        { key: "kickoff", label: "Kick-off Date" },
                        { key: "golive", label: "Go-live Date" },
                        { key: "noExpectedGoLive", label: "No Expected Go-live" },
                      ].map((f) => (
                        <label
                          key={f.key}
                          className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer text-xs"
                        >
                          <Checkbox
                            checked={lvVisibleAdvanced.includes(f.key)}
                            onCheckedChange={() => toggleAdvancedFilter(f.key)}
                          />
                          <span>{f.label}</span>
                        </label>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>

                {lvHasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearLvFilters}
                    className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-2xs font-medium text-foreground hover:text-foreground transition-colors"
                  >
                    <X className="h-2.5 w-2.5" />
                    Clear all
                  </button>
                )}
              </div>
              </>
            )}

            {/* ========= OVERVIEW TAB ========= */}
            {/* items-stretch so the two half-width dashlets match each other's height */}
            {activeTab === "dashboard" && (
              <div className="mx-auto max-w-[1500px]">
                {(() => {
                  // Each dashboard section is a named slot so the order can be
                  // rearranged and remembered; see useDashletOrder.
                  const dashlets: Record<string, React.ReactNode> = {
                    kpi: (() => {
                      const stateBoxes: Array<{
                        key: string;
                        state: ProjectState;
                        icon: typeof AlertCircle;
                        tone: string;
                      }> = [
                        {
                          key: "not_started",
                          state: "not_started",
                          icon: FolderKanban,
                          tone: "bg-muted text-foreground/70",
                        },
                        {
                          key: "in_progress",
                          state: "in_progress",
                          icon: Rocket,
                          tone: "bg-pending-soft text-pending-strong",
                        },
                        {
                          key: "on_hold",
                          state: "on_hold",
                          icon: Clock,
                          tone: "bg-warning-soft text-warning-strong",
                        },
                        {
                          key: "blocked",
                          state: "blocked",
                          icon: ShieldAlert,
                          tone: "bg-destructive-soft text-destructive-strong",
                        },
                        {
                          key: "live",
                          state: "live",
                          icon: CheckCircle2,
                          tone: "bg-success-soft text-success-strong",
                        },
                      ];
                      const kpiItems: KpiBoxItem[] = [
                        {
                          key: "all",
                          label: "All projects",
                          value: totalProjects,
                          sub: `Pipeline ${arrLabel}: ${formatCrRupee(totalArr)}`,
                          icon: FolderKanban,
                          tone: "bg-muted text-foreground/70",
                          onClick: () => navigateToProjectsList(),
                        },
                        ...stateBoxes.map(({ key, state, icon, tone }) => {
                          const list = displayProjects.filter((p) => p.projectState === state);
                          const label = stateLabelsFromCtx[state] || projectStateLabels[state];
                          const atRisk = list.filter((p) => riskVerdicts[p.id]?.level === "high");
                          return {
                            key,
                            label: state === "in_progress" ? "In Progress" : label,
                            value: list.length,
                            sub: `${arrLabel}: ${formatCrRupee(list.reduce((s, p) => s + arrToCrore(p.arr), 0))}`,
                            icon,
                            tone,
                            onClick: () => navigateToProjectsList({ states: [state] }),
                            attentionCount: atRisk.length,
                            attentionArr: sumArrCrore(atRisk.map((p) => p.arr)),
                            onAttentionClick: () =>
                              navigateToProjectsList({ states: [state], needsAttention: true }),
                          } satisfies KpiBoxItem;
                        }),
                      ];
                      return <KpiBar items={kpiItems} storageKey="manager_dashboard_kpi_order" />;
                    })(),

                    workload: (
                      <section className="flex h-full min-h-[16rem] flex-col rounded-lg border border-border bg-card shadow-sm">
                        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                          <div>
                            <p className="text-sm font-semibold text-foreground">Team workload</p>
                          </div>
                        </div>
                        <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
                          {teamOwnerReport.map((team) => {
                            const teamProjects = displayProjects.filter(
                              (p) => p.currentOwnerTeam === team.team,
                            );
                            const totalCount = teamProjects.length;
                            const pendingCount = teamProjects.filter(
                              (p) => p.pendingAcceptance,
                            ).length;
                            const isTeamCompleted = (p: Project) => {
                              const teamItems = p.checklist.filter(
                                (c) => c.ownerTeam === team.team,
                              );
                              return teamItems.length > 0 && teamItems.every((c) => c.completed);
                            };
                            const completedCount = teamProjects.filter(isTeamCompleted).length;
                            const activeCount = totalCount - pendingCount - completedCount;
                            const completionRate =
                              totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
                            const teamNeedsAttention = teamProjects.filter(
                              (p) => riskVerdicts[p.id]?.level === "high",
                            );
                            const miniCards = [
                              {
                                label: "active",
                                value: activeCount,
                                tone: "bg-pending-soft text-pending-strong",
                                list: teamProjects.filter(
                                  (p) => !p.pendingAcceptance && !isTeamCompleted(p),
                                ),
                              },
                              {
                                label: "pending",
                                value: pendingCount,
                                tone: "bg-warning-soft text-warning-strong",
                                list: teamProjects.filter((p) => p.pendingAcceptance),
                              },
                              {
                                label: "complete",
                                value: completedCount,
                                tone: "bg-success-soft text-success-strong",
                                list: teamProjects.filter(isTeamCompleted),
                              },
                            ];
                            return (
                              <div
                                key={team.team}
                                className="grid gap-3 px-4 py-2.5 md:grid-cols-[minmax(150px,0.8fr)_minmax(200px,1.1fr)_84px] md:items-center"
                              >
                                <div className="flex items-center gap-2.5">
                                  <div
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-xs font-bold text-white"
                                    style={{ backgroundColor: teamColorMap[team.team] || "#64748b" }}
                                  >
                                    {team.teamLabel.charAt(0)}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="text-xs font-semibold text-foreground">
                                        {team.teamLabel}
                                      </p>
                                      {teamNeedsAttention.length > 0 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setDrillDown({
                                              title: `${team.teamLabel} — needs attention`,
                                              description: `${teamNeedsAttention.length} of ${totalCount} need attention`,
                                              projects: teamNeedsAttention,
                                            })
                                          }
                                          className="rounded-full bg-destructive-soft px-1.5 py-0.5 text-2xs font-semibold text-destructive-strong hover:bg-destructive-soft"
                                        >
                                          {teamNeedsAttention.length} needs attention
                                        </button>
                                      )}
                                    </div>
                                    <p className="text-2xs text-muted-foreground">
                                      {totalCount} owned projects
                                    </p>
                                  </div>
                                </div>
                                <div className="grid grid-cols-3 gap-1.5 text-center">
                                  {miniCards.map((mc) => (
                                    <div
                                      key={mc.label}
                                      role="button"
                                      tabIndex={0}
                                      onClick={() =>
                                        setDrillDown({
                                          title: `${team.teamLabel} · ${mc.label}`,
                                          projects: mc.list,
                                        })
                                      }
                                      className={cn(
                                        "cursor-pointer rounded-md px-1.5 py-1.5 transition-opacity hover:opacity-80",
                                        mc.tone,
                                      )}
                                    >
                                      <p className="text-sm font-semibold leading-tight">
                                        {mc.value}
                                      </p>
                                      <p className="text-2xs opacity-80">{mc.label}</p>
                                    </div>
                                  ))}
                                </div>
                                <div
                                  role="button"
                                  tabIndex={0}
                                  onClick={() =>
                                    setDrillDown({
                                      title: `${team.teamLabel} · all`,
                                      projects: teamProjects,
                                    })
                                  }
                                  className="cursor-pointer md:text-right"
                                >
                                  <p className="text-base font-semibold leading-tight text-foreground">
                                    {completionRate}%
                                  </p>
                                  <p className="text-2xs text-muted-foreground">completion</p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <ProjectDialog
                          project={updatesSelectedProject}
                          open={!!updatesSelectedProject}
                          onOpenChange={(open) => {
                            if (!open) setUpdatesSelectedProject(null);
                          }}
                        />
                      </section>
                    ),
                    "revenue-arr": (
                      <RevenueArrDashlet
                        projects={displayProjects}
                        riskVerdicts={riskVerdicts}
                        onDrillDown={(title) => {
                          if (title === "Live ARR") navigateToProjectsList({ states: ["live"] });
                          else if (title === "Pipeline ARR") navigateToProjectsList({ states: ["not_started", "in_progress", "on_hold"] });
                          else if (title === "Blocked ARR") navigateToProjectsList({ states: ["blocked"] });
                          else if (title === "At-Risk ARR") navigateToProjectsList({ needsAttention: true });
                          else navigateToProjectsList();
                        }}
                      />
                    ),
                    "revenue-slippage": <RevenueSlippageDashlet projects={displayProjects} onDrillDown={(title, projects) => setDrillDown({ title, projects })} />,
                    "revenue-risk": <RevenueAtRiskDashlet projects={displayProjects} />,
                    tat: <TATDashlet projects={displayProjects} />,
                    attention: <AttentionRequiredDashlet />,
                    egl: <EglRiskDashlet />,
                    stages: (
                      <section className="flex h-full max-h-[24rem] flex-col rounded-lg border border-border bg-card shadow-sm">
                        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                          <div>
                            <p className="text-sm font-semibold text-foreground">Delivery stages</p>
                          </div>
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto p-4">
                          <div className="flex h-full items-end gap-3">
                            {(() => {
                              const stageGroups: Record<string, Project[]> = {};
                              displayProjects.forEach((p) => {
                                const teamItems = p.checklist.filter(
                                  (c) => c.ownerTeam === p.currentOwnerTeam,
                                );
                                const nextItem =
                                  teamItems.find((c) => !c.completed) ||
                                  p.checklist.find((c) => !c.completed);
                                const label = nextItem ? nextItem.title : "All Complete";
                                (stageGroups[label] = stageGroups[label] || []).push(p);
                              });
                              const sorted = Object.entries(stageGroups).sort(
                                (a, b) => b[1].length - a[1].length,
                              );
                              return sorted.map(([label, list]) => {
                                const count = list.length;
                                const pct =
                                  totalProjects > 0 ? Math.round((count / totalProjects) * 100) : 0;
                                const barHeight = Math.max(pct, 4);
                                return (
                                  <button
                                    key={label}
                                    type="button"
                                    onClick={() =>
                                      setDrillDown({
                                        title: label,
                                        description: "Next pending checklist item",
                                        projects: list,
                                      })
                                    }
                                    className="flex flex-1 min-w-0 flex-col items-center gap-1.5 rounded-md p-1 hover:bg-muted/50"
                                  >
                                    <span className="text-2xs font-semibold tabular-nums text-foreground">
                                      {count}
                                    </span>
                                    <div
                                      className="w-full flex justify-center"
                                      style={{ height: "120px" }}
                                    >
                                      <div
                                        className="w-full max-w-10 rounded-t-sm bg-primary self-end transition-all"
                                        style={{ height: `${barHeight}%` }}
                                      />
                                    </div>
                                    <span
                                      className="text-2xs font-medium text-muted-foreground text-center truncate w-full"
                                      title={label}
                                    >
                                      {label}
                                    </span>
                                    <span className="text-2xs text-muted-foreground tabular-nums">
                                      {pct}%
                                    </span>
                                  </button>
                                );
                              });
                            })()}
                          </div>
                        </div>
                      </section>
                    ),
                    health: (
                      <section className="flex h-full max-h-[24rem] flex-col rounded-lg border border-border bg-card shadow-sm">
                        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                          <div>
                            <p className="text-sm font-semibold text-foreground">Delivery health</p>
                          </div>
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto p-4">
                          <div className="flex h-full items-end gap-3">
                            {(Object.keys(projectStateLabels) as ProjectState[]).map((state) => {
                              const stateList = displayProjects.filter(
                                (p) => p.projectState === state,
                              );
                              const count = stateList.length;
                              const pct =
                                totalProjects > 0 ? Math.round((count / totalProjects) * 100) : 0;
                              const barHeight = Math.max(pct, 4);
                              return (
                                <button
                                  key={state}
                                  type="button"
                                  onClick={() =>
                                    setDrillDown({
                                      title: stateLabelsFromCtx[state] || projectStateLabels[state],
                                      description: "Project state",
                                      projects: stateList,
                                    })
                                  }
                                  className="flex flex-1 min-w-0 flex-col items-center gap-1.5 rounded-md p-1 hover:bg-muted/50"
                                >
                                  <span className="text-2xs font-semibold tabular-nums text-foreground">
                                    {count}
                                  </span>
                                  <div
                                    className="w-full flex justify-center"
                                    style={{ height: "120px" }}
                                  >
                                    <div
                                      className="w-full max-w-10 rounded-t-sm bg-primary self-end transition-all"
                                      style={{ height: `${barHeight}%` }}
                                    />
                                  </div>
                                  <span className="text-2xs font-medium text-muted-foreground text-center truncate w-full">
                                    {stateLabelsFromCtx[state] || projectStateLabels[state]}
                                  </span>
                                  <span className="text-2xs text-muted-foreground tabular-nums">
                                    {pct}%
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </section>
                    ),
                    "upcoming-golives": (() => {
                      const today = new Date();
                      const upcoming = displayProjects
                        .filter((p) => {
                          const d = p.dates.expectedGoLiveDate;
                          return d && new Date(d) >= today;
                        })
                        .sort((a, b) => new Date(a.dates.expectedGoLiveDate!).getTime() - new Date(b.dates.expectedGoLiveDate!).getTime())
                        .slice(0, 10);
                      const friendlyDateShort = (v: string) =>
                        new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
                      const daysUntil = (v: string) => {
                        const diff = Math.round(
                          (Date.UTC(new Date(v).getUTCFullYear(), new Date(v).getUTCMonth(), new Date(v).getUTCDate()) -
                            Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / 86_400_000,
                        );
                        return diff === 0 ? "today" : diff === 1 ? "tomorrow" : `in ${diff}d`;
                      };
                      return (
                        <section className="flex h-full max-h-[24rem] flex-col rounded-lg border border-border bg-card shadow-sm">
                          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                            <div>
                              <p className="text-sm font-semibold text-foreground">Upcoming go-lives</p>
                              <p className="text-2xs text-muted-foreground">{upcoming.length} project{upcoming.length !== 1 ? "s" : ""} with upcoming go-live dates</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => navigateToProjectsList({ upcomingGoLive: true })}
                              className="text-2xs text-primary hover:underline"
                            >
                              View all
                            </button>
                          </div>
                          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-border">
                            {upcoming.length === 0 ? (
                              <p className="p-4 text-xs text-muted-foreground">No upcoming go-lives.</p>
                            ) : (
                              upcoming.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => navigateToProjectsList({ states: [p.projectState] })}
                                  className="flex w-full items-center justify-between px-4 py-2 text-left hover:bg-muted/40 transition-colors"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-medium text-foreground truncate">{p.merchantName}</p>
                                    <p className="text-2xs text-muted-foreground">{p.assignedOwnerName || "Unassigned"}</p>
                                  </div>
                                  <div className="text-right shrink-0 ml-3">
                                    <p className="text-xs font-medium text-foreground tabular-nums">{friendlyDateShort(p.dates.expectedGoLiveDate!)}</p>
                                    <p className="text-2xs text-muted-foreground">{daysUntil(p.dates.expectedGoLiveDate!)}</p>
                                  </div>
                                </button>
                              ))
                            )}
                          </div>
                        </section>
                      );
                    })(),
                    "no-golive-dates": (() => {
                      const noDate = displayProjects.filter((p) => !p.dates.expectedGoLiveDate && p.projectState !== "live");
                      return (
                        <section className="flex h-full max-h-[24rem] flex-col rounded-lg border border-border bg-card shadow-sm">
                          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                            <div>
                              <p className="text-sm font-semibold text-foreground">No go-live date</p>
                              <p className="text-2xs text-muted-foreground">{noDate.length} project{noDate.length !== 1 ? "s" : ""} without expected go-live</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => navigateToProjectsList({ noGoLive: true })}
                              className="text-2xs text-primary hover:underline"
                            >
                              View all
                            </button>
                          </div>
                          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-border">
                            {noDate.length === 0 ? (
                              <p className="p-4 text-xs text-muted-foreground">All projects have go-live dates set.</p>
                            ) : (
                              noDate.slice(0, 10).map((p) => (
                                <div key={p.id} className="flex items-center justify-between px-4 py-2">
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-medium text-foreground truncate">{p.merchantName}</p>
                                    <p className="text-2xs text-muted-foreground">{p.assignedOwnerName || "Unassigned"}</p>
                                  </div>
                                  <span className="text-2xs text-warning-strong font-medium shrink-0 ml-3">No date set</span>
                                </div>
                              ))
                            )}
                          </div>
                        </section>
                      );
                    })(),
                  };
                  customDashlets.forEach((config) => {
                    dashlets[config.id] = (
                      <CustomFieldDashlet
                        title={config.title}
                        field={config.field}
                        projects={displayProjects}
                        onDrillDown={(title, list) => setDrillDown({ title, projects: list })}
                      />
                    );
                  });
                  const dashletLabels: Record<string, string> = {
                    kpi: "KPI bar",
                    "revenue-arr": "Revenue Overview",
                    workload: "Team workload",
                    "revenue-slippage": "Revenue Slippage",
                    "revenue-risk": "Revenue at Risk",
                    tat: "TAT",
                    attention: "Attention required",
                    egl: "Projects at risk of missing Go-Live",
                    stages: "Delivery stages",
                    "upcoming-golives": "Upcoming go-lives",
                    "no-golive-dates": "No go-live date",
                    health: "Delivery health",
                    ...Object.fromEntries(customDashlets.map((c) => [c.id, c.title])),
                  };
                  const builderItems = dashletOrder
                    .filter((id) => dashletLabels[id])
                    .map((id) => ({ id, label: dashletLabels[id]! }));
                  // The KPI bar and Team workload span the full width; every other
                  // section is a half-width dashlet. Everything stacks below lg.
                  return (
                    <>
                      <div className="mb-4 flex items-end justify-between gap-4">
                        <div>
                          <h1 className="heading-page text-foreground">
                            {greeting()}, {currentUser?.name} — here are your actions for today
                          </h1>
                        </div>
                        <DashletBuilder
                          items={builderItems}
                          hidden={hiddenDashlets}
                          onToggle={toggleDashletHidden}
                          custom={customDashlets}
                          onAddCustom={addCustomDashlet}
                          onRemoveCustom={removeCustomDashlet}
                        />
                      </div>
                      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-2">
                        {visibleDashletOrder.map((id) =>
                          dashlets[id] ? (
                            <DashletSlot
                              key={id}
                              className={
                                id === "kpi" || id === "workload" || id === "revenue-arr"
                                  ? "lg:col-span-2"
                                  : "lg:col-span-1"
                              }
                              isDragging={draggingDashlet === id}
                              onDragStart={() => onDashletDragStart(id)}
                              onDragOver={() => onDashletDragOver(id)}
                              onDragEnd={onDashletDragEnd}
                            >
                              {dashlets[id]}
                            </DashletSlot>
                          ) : null,
                        )}
                      </div>
                    </>
                  );
                })()}

                <ProjectListDialog
                  title={drillDown?.title || ""}
                  description={drillDown?.description}
                  projects={drillDown?.projects || []}
                  open={!!drillDown}
                  onOpenChange={(o) => {
                    if (!o) setDrillDown(null);
                  }}
                />
              </div>
            )}

            {/* ========= LIST VIEW TAB ========= */}
            {activeTab === "projects" && projectView === "list" && (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  {projectToolbarHost
                    ? createPortal(
                        <CardHeader className="w-full border-0 bg-transparent p-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-2 relative"></div>
                            <div className="flex items-center gap-2">
                              {selectedProjects.size > 0 && (
                                <>
                                  <Badge variant="secondary" className="text-xs">
                                    {selectedProjects.size} selected
                                  </Badge>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-1.5 text-xs"
                                    onClick={() => setBulkAssignDialogOpen(true)}
                                  >
                                    <UserPlus className="h-3.5 w-3.5" />
                                    Assign
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-1.5 text-xs"
                                    onClick={() => setBulkEditDialogOpen(true)}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                    Edit
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-1.5 text-xs"
                                    onClick={() => setBulkStateDialogOpen(true)}
                                  >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    State
                                  </Button>
                                  {isManagerOrAdmin && (
                                    <Button
                                      variant="outline"
                                      size="icon"
                                      className="h-8 w-8 text-warning-strong"
                                      onClick={() => setBulkArchiveDialogOpen(true)}
                                      title="Archive selected projects"
                                    >
                                      <Archive className="h-3.5 w-3.5" />
                                    </Button>
                                  )}
                                  <Button
                                    variant="outline"
                                    size="icon"
                                    className="h-8 w-8 text-destructive"
                                    onClick={() => setBulkDeleteDialogOpen(true)}
                                    title="Delete selected projects"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                              {/* Select Columns Popover */}
                              <Popover>
                                <PopoverTrigger asChild>
                                  <ToolbarIconButton
                                    icon={<ListChecks className="h-3.5 w-3.5" />}
                                    label="Select columns"
                                  />
                                </PopoverTrigger>
                                <PopoverContent
                                  className={TOOLBAR_POPOVER.columns}
                                  align="end"
                                  avoidCollisions={false}
                                  side="bottom"
                                >
                                  <p className="text-xs font-semibold text-muted-foreground mb-2 tracking-normal">
                                    Visible Columns
                                  </p>
                                  <div className="space-y-1 max-h-[300px] overflow-auto">
                                    {LIST_VIEW_COLUMNS.map((col) => {
                                      const active = listViewColumns.includes(col.key);
                                      return (
                                        <label
                                          key={col.key}
                                          className="flex items-center gap-2 py-1.5 px-1 cursor-pointer text-sm hover:bg-muted/50 rounded"
                                        >
                                          <Checkbox
                                            checked={active}
                                            onCheckedChange={() => {
                                              const newCols = active
                                                ? listViewColumns.filter((c) => c !== col.key)
                                                : [...listViewColumns, col.key];
                                              setListViewColumns(newCols);
                                              localStorage.setItem(
                                                "listview_columns",
                                                JSON.stringify(newCols),
                                              );
                                            }}
                                            className="h-4 w-4"
                                          />
                                          {col.label}
                                        </label>
                                      );
                                    })}
                                    {customFields.length > 0 && (
                                      <>
                                        <div className="mt-2 pt-2 border-t">
                                          <p className="text-2xs font-semibold text-muted-foreground tracking-normal mb-1">
                                            Custom Fields
                                          </p>
                                        </div>
                                        {customFields.map((cf) => {
                                          const key = `custom_field_${cf.id}`;
                                          const active = listViewColumns.includes(key);
                                          return (
                                            <label
                                              key={key}
                                              className="flex items-center gap-2 py-1.5 px-1 cursor-pointer text-sm hover:bg-muted/50 rounded"
                                            >
                                              <Checkbox
                                                checked={active}
                                                onCheckedChange={() => {
                                                  const newCols = active
                                                    ? listViewColumns.filter((c) => c !== key)
                                                    : [...listViewColumns, key];
                                                  setListViewColumns(newCols);
                                                  localStorage.setItem(
                                                    "listview_columns",
                                                    JSON.stringify(newCols),
                                                  );
                                                }}
                                                className="h-4 w-4"
                                              />
                                              {cf.field_label}
                                            </label>
                                          );
                                        })}
                                      </>
                                    )}
                                  </div>
                                </PopoverContent>
                              </Popover>

                              <Select
                                value={String(listViewPageSize)}
                                onValueChange={(v) => {
                                  setListViewPageSize(Number(v));
                                  setListViewPage(1);
                                }}
                              >
                                <SelectTrigger className="w-[100px] h-8 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="10">10 / Page</SelectItem>
                                  <SelectItem value="25">25 / Page</SelectItem>
                                  <SelectItem value="50">50 / Page</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        </CardHeader>,
                        projectToolbarHost,
                      )
                    : null}
                  <CardContent className="flex min-h-0 flex-1 flex-col p-0">
                    {/* rounded + clipping so the accent bar and header follow the card's corners */}
                    <div className="h-px w-full shrink-0 bg-border" />
                    <div className="min-h-0 flex-1 overflow-auto">
                      <Table wrapperClassName="rounded-none border-0 bg-transparent backdrop-blur-none overflow-visible">
                        <TableHeader className="sticky top-0 z-10 bg-card table-header-tint">
                          <TableRow className="hover:bg-muted/40 border-b">
                            <TableHead className="w-10 h-auto py-2 text-foreground">
                              <Checkbox
                                checked={allLvFilteredSelected}
                                onCheckedChange={() => toggleSelectAll(lvFilteredProjectIds)}
                                aria-label="Select all visible projects"
                              />
                            </TableHead>
                            {listViewColumns.map((colKey) => {
                              const col = LIST_VIEW_COLUMNS.find((c) => c.key === colKey);
                              let label = col?.label;
                              if (!label && colKey.startsWith("custom_field_")) {
                                const cf = customFields.find(
                                  (f) => `custom_field_${f.id}` === colKey,
                                );
                                label = cf?.field_label;
                              }
                              if (!label) return null;
                              const isSortable = SORTABLE_LIST_KEYS.has(colKey);
                              const isActive = listSortField === colKey;
                              return (
                                <TableHead
                                  key={colKey}
                                  draggable
                                  onDragStart={() => handleColDragStart(colKey)}
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    handleColDragOver(colKey);
                                  }}
                                  onDragEnd={() => handleColDragEnd(listViewColumns)}
                                  aria-sort={
                                    isSortable
                                      ? isActive
                                        ? listSortDir === "asc"
                                          ? "ascending"
                                          : "descending"
                                        : "none"
                                      : undefined
                                  }
                                  className={cn(
                                    "whitespace-nowrap text-xs tracking-normal select-none text-foreground p-0",
                                    draggedCol === colKey && "opacity-40",
                                  )}
                                >
                                  {isSortable ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleListSort(colKey);
                                      }}
                                      className={cn(
                                        "group flex h-full w-full items-center gap-1 px-3 py-2 cursor-grab font-semibold transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                                        isActive ? "text-foreground" : "text-muted-foreground",
                                      )}
                                    >
                                      {label}
                                      {isActive ? (
                                        listSortDir === "asc" ? (
                                          <ArrowUp className="h-3 w-3 shrink-0" />
                                        ) : (
                                          <ArrowDown className="h-3 w-3 shrink-0" />
                                        )
                                      ) : (
                                        <ChevronsUpDown className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-50" />
                                      )}
                                    </button>
                                  ) : (
                                    <span className="flex h-full w-full items-center px-3 py-2 cursor-grab font-semibold">
                                      {label}
                                    </span>
                                  )}
                                </TableHead>
                              );
                            })}
                            {!isGokwikGeneral && (
                              <TableHead className="w-32 h-auto py-2 text-xs tracking-normal">
                                Action
                              </TableHead>
                            )}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {(() => {
                            const sorted = [...lvFilteredProjects];
                            if (listSortField !== "none") {
                              sorted.sort((a, b) => {
                                let va = "",
                                  vb = "";
                                switch (listSortField) {
                                  case "merchantName":
                                    va = a.merchantName;
                                    vb = b.merchantName;
                                    break;
                                  case "arr":
                                    return listSortDir === "asc" ? a.arr - b.arr : b.arr - a.arr;
                                  case "platform":
                                    va = a.platform || "";
                                    vb = b.platform || "";
                                    break;
                                  case "kickOffDate":
                                    va = a.dates.kickOffDate;
                                    vb = b.dates.kickOffDate;
                                    break;
                                  case "expectedGoLiveDate":
                                    va = a.dates.expectedGoLiveDate || "";
                                    vb = b.dates.expectedGoLiveDate || "";
                                    break;
                                  case "owner":
                                    va = a.assignedOwnerName || "";
                                    vb = b.assignedOwnerName || "";
                                    break;
                                  case "status":
                                    va = a.projectState;
                                    vb = b.projectState;
                                    break;
                                }
                                return listSortDir === "asc"
                                  ? va.localeCompare(vb)
                                  : vb.localeCompare(va);
                              });
                            }
                            const paged = sorted.slice(
                              (listViewPage - 1) * listViewPageSize,
                              listViewPage * listViewPageSize,
                            );
                            return paged.map((project) => {
                              const getColValue = (key: string) => {
                                switch (key) {
                                  case "merchantName":
                                    return project.merchantName;
                                  case "mid":
                                    return project.mid;
                                  case "platform":
                                    return project.platform || "—";
                                  case "category":
                                    return project.category || "—";
                                  case "merchantState":
                                    return getProjectStageLabel(project);
                                  case "mintComment":
                                    return (
                                      project.notes?.currentStageComment ||
                                      project.notes?.mintNotes ||
                                      "—"
                                    );
                                  case "liveDate":
                                    return (
                                      project.dates.goLiveDate ||
                                      project.dates.expectedGoLiveDate ||
                                      "—"
                                    );
                                  case "recentComments": {
                                    const comments = project.checklist
                                      .filter((c) => c.comment)
                                      .sort((a2, b2) =>
                                        (b2.commentAt || "").localeCompare(a2.commentAt || ""),
                                      )
                                      .slice(0, 3)
                                      .map(
                                        (c) =>
                                          `${c.commentAt?.slice(0, 10) || "NA"} : ${c.comment?.slice(0, 30)}...`,
                                      );
                                    return comments.length > 0 ? comments.join("\n") : "—";
                                  }
                                  case "status":
                                    return (
                                      stateLabelsFromCtx[project.projectState] ||
                                      projectStateLabels[project.projectState]
                                    );
                                  case "arr":
                                    return `${project.arr}`;
                                  case "owner":
                                    return project.assignedOwnerName || "Unassigned";
                                  case "salesSpoc":
                                    return project.salesSpoc || "—";
                                  case "kickOffDate":
                                    return project.dates.kickOffDate;
                                  case "goLiveDate":
                                    return (
                                      project.dates.goLiveDate ||
                                      project.dates.expectedGoLiveDate ||
                                      "—"
                                    );
                                  case "projectStage":
                                    return funnelStageLabels[getProjectFunnelStage(project)] || "—";
                                  case "expectedGoLiveDate":
                                    return formatGoLiveDate(project);
                                  case "integrationType":
                                    return project.integrationType || "—";
                                  case "pgOnboarding":
                                    return project.pgOnboarding || "—";
                                  case "goLivePercent":
                                    return `${project.goLivePercent || 0}%`;
                                  case "mintNotes":
                                    return project.notes?.mintNotes || "—";
                                  case "projectNotes":
                                    return project.notes?.projectNotes || "—";
                                  case "opsComment":
                                    return project.notes?.opsComment || "—";
                                  case "stage2Comment":
                                    return project.notes?.stage2Comment || "—";
                                  default: {
                                    if (key.startsWith("custom_field_")) {
                                      const fieldId = key.replace("custom_field_", "");
                                      return customValuesMap[project.id]?.[fieldId] || "—";
                                    }
                                    return "—";
                                  }
                                }
                              };
                              const statusColor =
                                project.projectState === "in_progress"
                                  ? "text-warning-strong"
                                  : project.projectState === "live"
                                    ? "text-success-strong"
                                    : project.projectState === "blocked"
                                      ? "text-destructive"
                                      : "text-muted-foreground";
                              return (
                                <TableRow
                                  key={project.id}
                                  className="group cursor-pointer hover:bg-muted/50"
                                  onClick={() => openProjectInNewTab(project.id, "list")}
                                >
                                  <TableCell onClick={(event) => event.stopPropagation()}>
                                    <Checkbox
                                      checked={selectedProjects.has(project.id)}
                                      onCheckedChange={() => toggleProjectSelection(project.id)}
                                      aria-label={`Select ${project.merchantName}`}
                                    />
                                  </TableCell>
                                  {listViewColumns.map((colKey) => (
                                    <TableCell
                                      key={colKey}
                                      className={cn(
                                        "text-xs",
                                        colKey === "status" && statusColor,
                                        colKey === "recentComments" && "max-w-[200px]",
                                      )}
                                    >
                                      {colKey === "merchantName" ? (
                                        <span className="inline-flex items-center gap-1.5">
                                          {getColValue(colKey)}
                                          <RiskBadge
                                            projectId={project.id}
                                            verdict={riskVerdicts[project.id]}
                                          />
                                        </span>
                                      ) : [
                                          "mintNotes",
                                          "projectNotes",
                                          "opsComment",
                                          "stage2Comment",
                                        ].includes(colKey) ? (
                                        <span
                                          className="truncate block max-w-[200px]"
                                          title={getColValue(colKey)}
                                        >
                                          {getColValue(colKey)}
                                        </span>
                                      ) : colKey === "recentComments" ? (
                                        <div className="space-y-0.5">
                                          {getColValue(colKey)
                                            .split("\n")
                                            .map((line, i) => (
                                              <div
                                                key={i}
                                                className="text-xs text-muted-foreground truncate"
                                              >
                                                {line}
                                              </div>
                                            ))}
                                        </div>
                                      ) : colKey === "mintComment" ? (
                                        <span
                                          className="truncate block max-w-[180px]"
                                          title={getColValue(colKey)}
                                        >
                                          {getColValue(colKey)}
                                        </span>
                                      ) : colKey === "status" ? (
                                        isGokwikGeneral ? (
                                          <span>{getColValue(colKey)}</span>
                                        ) : (
                                          <div onClick={(e) => e.stopPropagation()}>
                                            <Select
                                              value={project.projectState}
                                              onValueChange={(v) =>
                                                updateProject({
                                                  ...project,
                                                  projectState: v as any,
                                                })
                                              }
                                            >
                                              <SelectTrigger
                                                className={cn(
                                                  "h-7 text-xs w-[130px] border-none shadow-none rounded-full px-2.5 font-medium",
                                                  projectStateColors[
                                                    project.projectState as ProjectState
                                                  ] || "text-muted-foreground",
                                                )}
                                              >
                                                <SelectValue />
                                              </SelectTrigger>
                                              <SelectContent>
                                                {(
                                                  Object.keys(projectStateLabels) as ProjectState[]
                                                ).map((s) => (
                                                  <SelectItem key={s} value={s}>
                                                    <span className="flex items-center gap-2">
                                                      <span
                                                        className={cn(
                                                          "h-2 w-2 rounded-full shrink-0",
                                                          projectStateColors[s]?.includes("bg-")
                                                            ? projectStateColors[s].split(" ")[0]
                                                            : "bg-muted",
                                                        )}
                                                      />
                                                      {stateLabelsFromCtx[s] ||
                                                        projectStateLabels[s]}
                                                    </span>
                                                  </SelectItem>
                                                ))}
                                              </SelectContent>
                                            </Select>
                                          </div>
                                        )
                                      ) : (
                                        getColValue(colKey)
                                      )}
                                    </TableCell>
                                  ))}
                                  {!isGokwikGeneral && (
                                    <TableCell onClick={(e) => e.stopPropagation()}>
                                      <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7"
                                          title="Assign owner"
                                          onClick={() => setListAssignProject(project)}
                                        >
                                          <UserPlus className="h-3.5 w-3.5" />
                                        </Button>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7"
                                          onClick={() => {
                                            setListEditProject(project);
                                            setListEditOpen(true);
                                          }}
                                        >
                                          <Pencil className="h-3.5 w-3.5" />
                                        </Button>
                                        {isManagerOrAdmin && (
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-7 w-7 text-warning-strong hover:text-warning-strong"
                                            title="Archive project"
                                            onClick={() => archiveProject(project.id, true)}
                                          >
                                            <Archive className="h-3.5 w-3.5" />
                                          </Button>
                                        )}
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7 text-destructive hover:text-destructive"
                                          onClick={() => deleteProject(project.id)}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                      </div>
                                    </TableCell>
                                  )}
                                </TableRow>
                              );
                            });
                          })()}
                        </TableBody>
                      </Table>
                    </div>
                    {lvFilteredProjects.length > listViewPageSize && (
                      <div className="flex items-center justify-between px-4 py-3 border-t">
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={listViewPage <= 1}
                            onClick={() => setListViewPage((p) => p - 1)}
                            className="h-8 w-8 p-0"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </Button>
                          {Array.from(
                            { length: Math.ceil(lvFilteredProjects.length / listViewPageSize) },
                            (_, i) => i + 1,
                          )
                            .slice(0, 5)
                            .map((page) => (
                              <Button
                                key={page}
                                variant={listViewPage === page ? "default" : "outline"}
                                size="sm"
                                onClick={() => setListViewPage(page)}
                                className="h-8 w-8 p-0 text-xs"
                              >
                                {page}
                              </Button>
                            ))}
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={
                              listViewPage >=
                              Math.ceil(lvFilteredProjects.length / listViewPageSize)
                            }
                            onClick={() => setListViewPage((p) => p + 1)}
                            className="h-8 w-8 p-0"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </div>
                <EditProjectDialog
                  project={listEditProject}
                  open={listEditOpen}
                  onOpenChange={setListEditOpen}
                  onSave={(p) => {
                    updateProject(p);
                    setListEditOpen(false);
                  }}
                />
                <AssignOwnerDialog
                  project={listAssignProject || undefined}
                  open={!!listAssignProject}
                  onOpenChange={(open) => {
                    if (!open) setListAssignProject(null);
                  }}
                />
              </div>
            )}

            {activeTab === "projects" && projectView === "golive" && (
              <div className="flex min-h-0 flex-1 flex-col">
                <MonthlyGoLiveTracker
                  toolbarContainer={projectToolbarHost}
                  searchQuery={searchQuery}
                  projectsOverride={lvFilteredProjects}
                />
              </div>
            )}

            {activeTab === "projects" && projectView === "kanban" && (
              <div className="flex min-h-0 flex-1 flex-col">
                <KanbanBoard toolbarContainer={projectToolbarHost} searchQuery={searchQuery} projectsOverride={lvFilteredProjects} />
              </div>
            )}

            {/* ========= REPORTS TAB ========= */}
            {activeTab === "reports" && (
              <div className="space-y-6">
                {!reportSubTab && (
                  <div className="flex items-start justify-between gap-4 mb-2">
                    <div>
                      <h2 className="text-2xl font-bold text-foreground">Reports</h2>
                      <p className="text-sm text-muted-foreground mt-0.5">Start from a ready-made report or build your own.</p>
                    </div>
                    <Button
                      onClick={() => navigate({ to: pathForTab("reports", { reportSubTab: "builder", reportType }) })}
                      className="gap-1.5 bg-navy text-primary-foreground hover:bg-navy/90"
                    >
                      <Plus className="h-4 w-4" />
                      Build a report
                    </Button>
                  </div>
                )}
                {!reportSubTab && (
                  <SubTabCardGrid
                    items={Object.entries(REPORTS_SUB_CONFIG)
                      .filter(([key]) => navVisibility[`reports:${key}`] !== false)
                      .map(([key, cfg]) => ({ key, ...cfg }))}
                    onSelect={(key) =>
                      navigate({ to: pathForTab("reports", { reportSubTab: key, reportType }) })
                    }
                    groups={[
                      { label: "Ready to read", keys: ["daily-report", "weekly-report", "predefined", "portal-visits"] },
                      { label: "Automate", keys: ["builder", "scheduler"] },
                    ]}
                  />
                )}

                {/* Inside a report, the way back to the rest of them. */}
                {reportSubTab && (
                  <button
                    type="button"
                    onClick={() => navigate({ to: pathForTab("reports") })}
                    className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    All reports
                    <span className="text-foreground">
                      · {REPORTS_SUB_CONFIG[reportSubTab]?.label}
                    </span>
                  </button>
                )}

                {/* Sub-tab: Pre Defined */}
                {reportSubTab === "predefined" && (
                  <div className="space-y-4">
                    <div className="flex gap-2 flex-wrap">
                      {[
                        { key: "executive", label: "Executive" },
                        { key: "operational", label: "Operational" },
                        { key: "merchant", label: responsibilityLabels.merchant },
                        { key: "tactical", label: "Tactical" },
                        { key: "project", label: "Project & Checklist" },
                        { key: "team", label: "Team & Owner" },
                        { key: "weeks_checklist", label: "Weeks per Checklist" },
                        { key: "tat", label: "TAT" },
                      ].map(({ key, label }) => (
                        <Button
                          key={key}
                          variant={reportType === key ? "default" : "outline"}
                          size="sm"
                          onClick={() =>
                            navigate({
                              to: pathForTab("reports", {
                                reportSubTab: "predefined",
                                reportType: key,
                              }),
                            })
                          }
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                    {reportType === "executive" && (
                      <ExecutiveDashboard projects={displayProjects} />
                    )}
                    {reportType === "operational" && (
                      <OperationalReports projects={displayProjects} />
                    )}
                    {reportType === "merchant" && (
                      <MerchantResponsibility projects={displayProjects} />
                    )}
                    {reportType === "tactical" && <TacticalLists projects={displayProjects} />}
                    {reportType === "weeks_checklist" && (
                      <WeeksPerChecklistReport projects={displayProjects} />
                    )}
                    {reportType === "tat" && <TATReport projects={displayProjects} />}

                    {/* Merged Project + Checklist Report */}
                    {reportType === "project" && (
                      <div className="space-y-3">
                        {/* AI Insights + Download */}
                        <Card className="border-primary/20 bg-gradient-to-r from-primary/5 to-accent/5">
                          <CardHeader className="pb-3">
                            <div className="flex items-center justify-between">
                              <CardTitle className="portal-heading flex items-center gap-2">
                                <Sparkles className="h-4 w-4 text-primary" />
                                AI Project & Checklist Insights
                              </CardTitle>
                              <div className="flex gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    exportProjectChecklistCSV(displayProjects, {
                                      teamLabels,
                                      responsibilityLabels,
                                      stageLabels,
                                      stateLabels: stateLabelsFromCtx,
                                      getLabel,
                                    })
                                  }
                                  className="gap-2"
                                >
                                  <Download className="h-3 w-3" />
                                  Export CSV
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={fetchProjectAiInsight}
                                  disabled={projectAiLoading}
                                  className="gap-2"
                                >
                                  {projectAiLoading ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="h-3 w-3" />
                                  )}
                                  {projectAiInsight ? "Refresh" : "Generate"}
                                </Button>
                              </div>
                            </div>
                          </CardHeader>
                          {projectAiInsight && (
                            <CardContent className="pt-0">
                              <div className="text-sm space-y-1 whitespace-pre-line">
                                {projectAiInsight}
                              </div>
                            </CardContent>
                          )}
                        </Card>
                        {projectChecklistReport.map((project) => (
                          <Collapsible
                            key={project.id}
                            open={expandedProjects.has(project.id)}
                            onOpenChange={() => toggleProjectExpand(project.id)}
                          >
                            <CollapsibleTrigger asChild>
                              <div className="flex items-center justify-between p-4 border rounded-lg cursor-pointer hover:bg-muted/30 transition-colors">
                                <div className="flex items-center gap-3">
                                  {expandedProjects.has(project.id) ? (
                                    <ChevronDown className="h-5 w-5 text-muted-foreground" />
                                  ) : (
                                    <ChevronRight className="h-5 w-5 text-muted-foreground" />
                                  )}
                                  <div>
                                    <span className="font-semibold">{project.merchantName}</span>
                                    <span className="text-xs text-muted-foreground ml-2">
                                      ({project.mid})
                                    </span>
                                    <span className="text-xs text-muted-foreground ml-2">
                                      Start: {project.dates.kickOffDate}
                                    </span>
                                  </div>
                                  <Badge variant="outline">
                                    {teamLabels[project.currentOwnerTeam] ||
                                      project.currentOwnerTeam}
                                  </Badge>
                                  <Badge variant="secondary">
                                    {project.stats.completedChecklist}/
                                    {project.stats.totalChecklist} tasks
                                  </Badge>
                                </div>
                                <div className="flex items-center gap-4">
                                  <div className="text-right text-sm">
                                    <span className="text-primary font-medium">
                                      {formatDuration(project.stats.projectTime.gokwik)}
                                    </span>
                                    <span className="text-muted-foreground mx-1">/</span>
                                    <span className="text-warning-strong font-medium">
                                      {formatDuration(project.stats.projectTime.merchant)}
                                    </span>
                                  </div>
                                  <div className="w-24">
                                    <Progress
                                      value={project.stats.checklistProgress}
                                      className="h-2"
                                    />
                                  </div>
                                  <span className="text-xs text-muted-foreground w-10 text-right">
                                    {project.stats.checklistProgress}%
                                  </span>
                                </div>
                              </div>
                            </CollapsibleTrigger>
                            <CollapsibleContent>
                              <div className="mt-2 ml-8 space-y-3">
                                <div className="grid grid-cols-2 gap-3">
                                  {checklistTeamSlugs.map((slug) => {
                                    const ts = project.teamStats[slug];
                                    if (!ts || ts.total === 0) return null;
                                    return (
                                      <div key={slug} className="bg-muted/30 rounded-lg p-3">
                                        <p className="text-xs text-muted-foreground mb-1">
                                          {teamLabels[slug] || slug} Tasks
                                        </p>
                                        <p className="font-semibold">
                                          {ts.completed}/{ts.total}
                                        </p>
                                      </div>
                                    );
                                  })}
                                </div>
                                <div className="border rounded-lg overflow-hidden">
                                  <Table>
                                    <TableHeader>
                                      <TableRow>
                                        <TableHead>Checklist Item</TableHead>
                                        <TableHead>Team</TableHead>
                                        <TableHead>Responsibility</TableHead>
                                        <TableHead>{responsibilityLabels.gokwik} Time</TableHead>
                                        <TableHead>{responsibilityLabels.merchant} Time</TableHead>
                                        <TableHead>Status</TableHead>
                                      </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                      {project.checklistItems.map((item) => (
                                        <TableRow key={item.id}>
                                          <TableCell className="font-medium">
                                            {item.checklistTitle}
                                          </TableCell>
                                          <TableCell>
                                            <Badge variant="outline">
                                              {teamLabels[item.team] || item.team}
                                            </Badge>
                                          </TableCell>
                                          <TableCell>
                                            {responsibilityLabels[item.responsibility] ||
                                              item.responsibility}
                                          </TableCell>
                                          <TableCell>{formatDuration(item.gokwikTime)}</TableCell>
                                          <TableCell>{formatDuration(item.merchantTime)}</TableCell>
                                          <TableCell>
                                            {item.completed ? (
                                              <Badge className="bg-success/10 text-success-strong">
                                                Done
                                              </Badge>
                                            ) : (
                                              <Badge variant="secondary">Pending</Badge>
                                            )}
                                          </TableCell>
                                        </TableRow>
                                      ))}
                                    </TableBody>
                                  </Table>
                                </div>
                              </div>
                            </CollapsibleContent>
                          </Collapsible>
                        ))}
                      </div>
                    )}

                    {/* Merged Team + Owner Report */}
                    {reportType === "team" && (
                      <div className="space-y-6">
                        {/* AI Insights + Download */}
                        <Card className="border-primary/20 bg-gradient-to-r from-primary/5 to-accent/5">
                          <CardHeader className="pb-3">
                            <div className="flex items-center justify-between">
                              <CardTitle className="portal-heading flex items-center gap-2">
                                <Sparkles className="h-4 w-4 text-primary" />
                                AI Team & Owner Insights
                              </CardTitle>
                              <div className="flex gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    exportTeamOwnerCSV({ responsibilityLabels }, teamOwnerReport)
                                  }
                                  className="gap-2"
                                >
                                  <Download className="h-3 w-3" />
                                  Export CSV
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={fetchTeamAiInsight}
                                  disabled={teamAiLoading}
                                  className="gap-2"
                                >
                                  {teamAiLoading ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Sparkles className="h-3 w-3" />
                                  )}
                                  {teamAiInsight ? "Refresh" : "Generate"}
                                </Button>
                              </div>
                            </div>
                          </CardHeader>
                          {teamAiInsight && (
                            <CardContent className="pt-0">
                              <div className="text-sm space-y-1 whitespace-pre-line">
                                {teamAiInsight}
                              </div>
                            </CardContent>
                          )}
                        </Card>
                        {teamOwnerReport.map((team) => (
                          <Card key={team.team} className="bg-muted/30">
                            <CardContent className="p-6">
                              <div className="flex items-center justify-between mb-4">
                                <div className="flex items-center gap-3">
                                  <div
                                    className={`h-12 w-12 rounded-xl ${teamColorClass(team.team)} flex items-center justify-center text-white font-bold text-lg`}
                                  >
                                    {team.teamLabel.charAt(0)}
                                  </div>
                                  <div>
                                    <p className="font-bold text-lg">{team.teamLabel}</p>
                                    <p className="text-sm text-muted-foreground">
                                      {team.projectCount} projects
                                    </p>
                                  </div>
                                </div>
                                {team.pendingCount > 0 && (
                                  <Badge className="bg-warning text-warning-foreground">
                                    {team.pendingCount} Pending
                                  </Badge>
                                )}
                              </div>
                              <div className="grid grid-cols-4 gap-4 mb-6">
                                <div className="bg-background rounded-lg p-4 text-center">
                                  <p className="text-2xl font-bold">{team.projectCount}</p>
                                  <p className="text-xs text-muted-foreground">Projects</p>
                                </div>
                                <div className="bg-background rounded-lg p-4 text-center">
                                  <p className="text-2xl font-bold">
                                    {team.completedTasks}/{team.totalTasks}
                                  </p>
                                  <p className="text-xs text-muted-foreground">Tasks</p>
                                </div>
                                <div className="bg-background rounded-lg p-4 text-center">
                                  <p className="text-2xl font-bold text-primary">
                                    {formatDuration(team.gokwikTime)}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {responsibilityLabels.gokwik}
                                  </p>
                                </div>
                                <div className="bg-background rounded-lg p-4 text-center">
                                  <p className="text-2xl font-bold text-warning-strong">
                                    {formatDuration(team.merchantTime)}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {responsibilityLabels.merchant}
                                  </p>
                                </div>
                              </div>
                              {team.owners.length > 0 && (
                                <div>
                                  <p className="text-sm font-semibold text-muted-foreground mb-3 flex items-center gap-2">
                                    <User className="h-4 w-4" />
                                    Owners in {team.teamLabel}
                                  </p>
                                  <Table>
                                    <TableHeader>
                                      <TableRow>
                                        <TableHead>Owner</TableHead>
                                        <TableHead>Projects</TableHead>
                                        <TableHead>Tasks</TableHead>
                                        <TableHead>{responsibilityLabels.gokwik} Time</TableHead>
                                        <TableHead>{responsibilityLabels.merchant} Time</TableHead>
                                        <TableHead>Project Names</TableHead>
                                      </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                      {team.owners.map((owner) => (
                                        <TableRow key={owner.ownerId}>
                                          <TableCell className="font-medium">
                                            {owner.ownerName}
                                          </TableCell>
                                          <TableCell>{owner.totalProjects}</TableCell>
                                          <TableCell>
                                            {owner.completedTasks}/{owner.totalTasks}
                                          </TableCell>
                                          <TableCell>{formatDuration(owner.gokwikTime)}</TableCell>
                                          <TableCell>
                                            {formatDuration(owner.merchantTime)}
                                          </TableCell>
                                          <TableCell className="max-w-[200px]">
                                            <span className="text-xs text-muted-foreground truncate block">
                                              {owner.projectNames.join(", ")}
                                            </span>
                                          </TableCell>
                                        </TableRow>
                                      ))}
                                    </TableBody>
                                  </Table>
                                </div>
                              )}
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Sub-tab: Report Builder */}
                {reportSubTab === "builder" && (
                  <ReportsBuilder
                    projects={displayProjects}
                    customFields={customFields}
                    customValuesMap={customValuesMap}
                  />
                )}

                {/* Sub-tab: Scheduler */}
                {reportSubTab === "scheduler" && <ReportScheduler />}

                {/* Sub-tab: Pivot Table */}
                {reportSubTab === "pivot-table" && (
                  <PivotTableSettings
                    projects={displayProjects}
                    customFields={customFields}
                    customValuesMap={customValuesMap}
                  />
                )}

                {reportSubTab === "portal-visits" && <PortalVisitsReport />}

                {reportSubTab === "daily-report" && <MovementReport timeframe="daily" />}

                {reportSubTab === "weekly-report" && <MovementReport timeframe="weekly" />}
              </div>
            )}

            {/* Settings Tab */}
            {activeTab === "settings" && (
              <div className="space-y-6">
                {/* Inside one setting, the way back to the rest of them. */}
                {perms.canManageSettings && settingsSubTab && (
                  <button
                    type="button"
                    onClick={() => navigate({ to: pathForTab("settings") })}
                    className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    All settings
                    <span className="text-foreground">
                      · {SETTINGS_SUB_CONFIG[settingsSubTab]?.label}
                    </span>
                  </button>
                )}

                {!perms.canManageSettings ? (
                  <NoAccessCard />
                ) : !settingsSubTab ? (
                  <>
                    <div className="flex items-start justify-between gap-4 mb-2">
                      <div>
                        <h2 className="text-2xl font-bold text-foreground">Settings</h2>
                      </div>
                      <div className="relative">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                        <Input
                          value={settingsSearch}
                          onChange={(e) => setSettingsSearch(e.target.value)}
                          placeholder="Find a setting"
                          className="h-8 w-52 pl-8 text-xs"
                        />
                      </div>
                    </div>
                    <SubTabCardGrid
                      items={Object.entries(SETTINGS_SUB_CONFIG)
                        .filter(
                          ([key, cfg]) =>
                            ((key === "navigation" || navVisibility[`settings:${key}`] !== false) &&
                            (!ADMIN_ONLY_SETTINGS.includes(key) || perms.canManageUsers)) &&
                            (!settingsSearch || cfg.label.toLowerCase().includes(settingsSearch.toLowerCase()) || cfg.description.toLowerCase().includes(settingsSearch.toLowerCase())),
                        )
                      .map(([key, cfg]) => ({ key, ...cfg }))}
                    onSelect={(key) =>
                      navigate({ to: pathForTab("settings", { settingsSubTab: key }) })
                    }
                    groups={[
                      { label: "Workspace", keys: ["general", "navigation", "customer-portal", "users"] },
                      {
                        label: "Projects",
                        keys: [
                          "fields",
                          "custom-fields",
                          "funnel",
                          "checklist-forms",
                          "checklist-sets",
                          "teams",
                        ],
                      },
                      {
                        label: "Automation",
                        keys: ["workflows", "risk-rules", "buddy", "slack-alerts"],
                      },
                      {
                        label: "Data",
                        keys: ["email", "integrations", "pivot-table", "activity-log"],
                      },
                    ]}
                    />
                  </>
                ) : ADMIN_ONLY_SETTINGS.includes(settingsSubTab) && !perms.canManageUsers ? (
                  <NoAccessCard />
                ) : settingsSubTab === "checklist-sets" ? (
                  <div className="p-6">
                    <ChecklistSetsManager />
                  </div>
                ) : settingsSubTab === "teams" ? (
                  <div className="p-6">
                    <TeamManagementSettings />
                  </div>
                ) : settingsSubTab === "users" ? (
                  <UserManagement />
                ) : settingsSubTab === "navigation" ? (
                  <Card className="flex min-h-0 flex-1 flex-col overflow-hidden shadow-sm border-border">
                    <CardHeader className="border-b bg-muted/30">
                      <CardTitle className="portal-heading flex items-center gap-2">
                        <Settings className="h-5 w-5 text-primary" />
                        Navigation Visibility
                      </CardTitle>
                      <CardDescription>
                        Enable or disable navigation items for the sidebar
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="p-6">
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                        {ALL_NAV_ITEMS.map((navKey) => {
                          const isLocked = navKey === "settings";
                          return (
                            <div
                              key={navKey}
                              className={cn(
                                "flex items-center justify-between p-3 border rounded-lg",
                                isLocked && "bg-muted/40",
                              )}
                            >
                              <div className="flex items-center gap-2">
                                {TAB_CONFIG[navKey]?.icon}
                                <span className="text-sm font-medium">
                                  {TAB_CONFIG[navKey]?.label || navKey}
                                </span>
                                {isLocked && (
                                  <Badge variant="outline" className="text-2xs px-1.5 py-0">
                                    Always Visible
                                  </Badge>
                                )}
                              </div>
                              <Checkbox
                                checked={isLocked ? true : navVisibility[navKey] !== false}
                                onCheckedChange={(checked) =>
                                  !isLocked && handleNavToggle(navKey, !!checked)
                                }
                                disabled={isLocked}
                              />
                            </div>
                          );
                        })}
                      </div>

                      <div className="mt-8">
                        <h4 className="text-sm font-semibold mb-1">Reports Sub-tabs</h4>
                        <p className="text-xs text-muted-foreground mb-3">
                          Show or hide sub-navigation items under Reports
                        </p>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                          {Object.entries(REPORTS_SUB_CONFIG).map(([key, cfg]) => {
                            const navKey = `reports:${key}`;
                            return (
                              <div
                                key={navKey}
                                className="flex items-center justify-between p-3 border rounded-lg"
                              >
                                <span className="text-sm font-medium">{cfg.label}</span>
                                <Checkbox
                                  checked={navVisibility[navKey] !== false}
                                  onCheckedChange={(checked) => handleNavToggle(navKey, !!checked)}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="mt-8">
                        <h4 className="text-sm font-semibold mb-1">Settings Sub-tabs</h4>
                        <p className="text-xs text-muted-foreground mb-3">
                          Show or hide sub-navigation items under Settings
                        </p>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                          {Object.entries(SETTINGS_SUB_CONFIG).map(([key, { label }]) => {
                            const navKey = `settings:${key}`;
                            const isLocked = key === "navigation";
                            return (
                              <div
                                key={navKey}
                                className={cn(
                                  "flex items-center justify-between p-3 border rounded-lg",
                                  isLocked && "bg-muted/40",
                                )}
                              >
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-medium">{label}</span>
                                  {isLocked && (
                                    <Badge variant="outline" className="text-2xs px-1.5 py-0">
                                      Always Visible
                                    </Badge>
                                  )}
                                </div>
                                <Checkbox
                                  checked={isLocked ? true : navVisibility[navKey] !== false}
                                  onCheckedChange={(checked) =>
                                    !isLocked && handleNavToggle(navKey, !!checked)
                                  }
                                  disabled={isLocked}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ) : settingsSubTab === "customer-portal" ? (
                  <Card className="flex min-h-0 flex-1 flex-col overflow-hidden shadow-sm border-border">
                    <CardHeader className="border-b bg-muted/30">
                      <CardTitle className="portal-heading flex items-center gap-2">
                        <Globe className="h-5 w-5 text-primary" />
                        Customer Portal Tabs
                      </CardTitle>
                      <CardDescription>
                        Enable or disable tabs in the merchant-facing portal. "My Integration" is always visible.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="p-6">
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                        <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/40">
                          <span className="text-sm font-medium">My Integration</span>
                          <Badge variant="outline" className="text-2xs px-1.5 py-0">Always Visible</Badge>
                        </div>
                        {PORTAL_TAB_ITEMS.map(({ key, label, note }) => (
                          <div key={key} className="flex items-center justify-between p-3 border rounded-lg">
                            <div>
                              <span className="text-sm font-medium">{label}</span>
                              {note && <p className="text-xs text-muted-foreground mt-0.5">{note}</p>}
                            </div>
                            <Checkbox
                              checked={portalTabVisibility[key] !== false}
                              onCheckedChange={(checked) => handlePortalTabToggle(key, !!checked)}
                            />
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <SettingsPanel activeSubTab={settingsSubTab} />
                )}
              </div>
            )}

            {/* Risks Tab */}
            <div className={activeTab === "hi-there" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <AiChatBot />
            </div>

            {activeTab === "risks" && <RiskDashboard />}

            {/* Emails Tab */}
            {activeTab === "golive" && <MonthlyGoLiveTracker />}

            {/* Tenants Tab (Super Admin only) */}
            {activeTab === "tenants" &&
              (currentUser?.team === "super_admin" ? <TenantManagement /> : <NoAccessCard />)}

            {/* Archived Projects Tab (Manager / Super Admin only) */}
            {activeTab === "archived" && !isManagerOrAdmin && <NoAccessCard />}
            {activeTab === "archived" &&
              isManagerOrAdmin &&
              (() => {
                const all = projects.filter((p) => p.archived);
                const q = archivedSearch.trim().toLowerCase();
                const archivedProjects = q
                  ? all.filter((p) =>
                      [p.merchantName, p.mid, p.platform, p.assignedOwnerName, p.projectState].some(
                        (field) => (field || "").toLowerCase().includes(q),
                      ),
                    )
                  : all;
                return (
                  <div className="space-y-4">
                    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden shadow-sm border-border">
                      <CardHeader className="border-b bg-muted/30 py-3">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <CardTitle className="portal-heading flex items-center gap-2">
                            <Archive className="h-5 w-5 text-primary" />
                            Archived Projects
                            <Badge variant="secondary" className="ml-1">
                              {q ? `${archivedProjects.length} of ${all.length}` : all.length}
                            </Badge>
                          </CardTitle>
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="relative">
                              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                              <Input
                                value={archivedSearch}
                                onChange={(e) => setArchivedSearch(e.target.value)}
                                placeholder="Search name, MID, platform, owner..."
                                aria-label="Search archived projects"
                                className="h-9 w-72 pl-8"
                              />
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Archived projects are hidden from all other views. Restore them to
                              make them active again.
                            </p>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="p-0">
                        {archivedProjects.length === 0 ? (
                          <div className="text-center py-20">
                            <Archive className="h-16 w-16 mx-auto text-muted-foreground/30 mb-4" />
                            <h3 className="heading-section mb-2">
                              {q ? "No matches" : "No Archived Projects"}
                            </h3>
                            <p className="text-muted-foreground text-sm">
                              {q
                                ? `Nothing archived matches "${archivedSearch}".`
                                : "Projects you archive will appear here."}
                            </p>
                          </div>
                        ) : (
                          <div className="divide-y divide-border/50">
                            {archivedProjects.map((project) => (
                              <div
                                key={project.id}
                                className="flex items-center justify-between px-5 py-3 hover:bg-muted/30 transition-colors"
                              >
                                <div className="flex-1 min-w-0 space-y-0.5">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-medium text-sm">
                                      {project.merchantName}
                                    </span>
                                    <Badge variant="outline" className="text-2xs h-4 px-1.5">
                                      {project.mid}
                                    </Badge>
                                    {project.platform && (
                                      <Badge variant="outline" className="text-2xs h-4 px-1.5">
                                        {project.platform}
                                      </Badge>
                                    )}
                                    <Badge variant="secondary" className="text-2xs h-4 px-1.5">
                                      {project.projectState}
                                    </Badge>
                                  </div>
                                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                                    <span>
                                      {arrLabel}: {formatArrCrRupee(project.arr)}
                                    </span>
                                    {project.assignedOwnerName && (
                                      <span>Owner: {project.assignedOwnerName}</span>
                                    )}
                                    {project.archivedAt && (
                                      <span>Archived: {fmtDate(project.archivedAt)}</span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 ml-4 shrink-0">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="gap-1.5 text-xs h-8 text-success-strong border-success/30 hover:bg-success-soft hover:text-success-strong"
                                    onClick={() => archiveProject(project.id, false)}
                                  >
                                    <ArchiveRestore className="h-3.5 w-3.5" />
                                    Restore
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="gap-1.5 text-xs h-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                    onClick={() => deleteProject(project.id)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Delete
                                  </Button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                );
              })()}
          </div>
        </div>
      </main>

      <UserProfileDialog open={profileOpen} onOpenChange={setProfileOpen} />
      <CSVUploadDialog open={csvDialogOpen} onOpenChange={setCsvDialogOpen} />
      <AddProjectDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        onSave={handleAddProject}
      />

      {/* Bulk Edit Dialog */}
      <BulkEditDialog
        open={bulkEditDialogOpen}
        onOpenChange={setBulkEditDialogOpen}
        selectedCount={selectedProjects.size}
        onSave={handleBulkEdit}
      />

      {/* Bulk Assign Dialog */}
      {bulkAssignDialogOpen && (
        <AssignOwnerDialog
          open={bulkAssignDialogOpen}
          onOpenChange={setBulkAssignDialogOpen}
          projectIds={Array.from(selectedProjects)}
          onAssigned={() => setSelectedProjects(new Set())}
        />
      )}

      {/* Bulk Delete Confirmation */}
      <AlertDialog open={bulkArchiveDialogOpen} onOpenChange={setBulkArchiveDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {selectedProjects.size} project(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              Archived projects are hidden from all views. You can restore them anytime from the
              Archived tab.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkArchive}
              className="bg-warning text-warning-foreground hover:bg-warning"
            >
              Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={bulkDeleteDialogOpen} onOpenChange={setBulkDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selectedProjects.size} project(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove the selected projects and all associated data. This
              action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete All
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk State Update */}
      <AlertDialog open={bulkStateDialogOpen} onOpenChange={setBulkStateDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Update state for {selectedProjects.size} project(s)</AlertDialogTitle>
            <AlertDialogDescription>
              Select the new project state to apply to all selected projects.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-4">
            <Select
              value={bulkStateValue}
              onValueChange={(v) => setBulkStateValue(v as ProjectState)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(projectStateLabels) as ProjectState[]).map((s) => (
                  <SelectItem key={s} value={s}>
                    {stateLabelsFromCtx[s] || projectStateLabels[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleBulkStateUpdate}>Update All</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
