import { useMemo, useState, useEffect } from "react";
import {
  Project,
  ProjectState,
  projectStateLabels,
} from "@/data/projectsData";
import { useProjects } from "@/contexts/ProjectContext";
import { useLabels } from "@/contexts/LabelsContext";
import { useProfilesLookup } from "@/hooks/useLookups";
import { useMerchantPortalUploads } from "@/hooks/useMerchantPortalUploads";
import { formatArrCr } from "@/lib/arr";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Plus,
  ExternalLink,
  FileStack,
  FileText,
} from "lucide-react";

const STATE_TONE: Record<string, string> = {
  not_started: "bg-muted text-muted-foreground",
  on_hold: "bg-warning-soft text-warning-strong",
  in_progress: "bg-info-soft text-info-strong",
  live: "bg-success-soft text-success-strong",
  blocked: "bg-destructive-soft text-destructive-strong",
};

const friendlyDate = (v?: string | null) =>
  v
    ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "—";

const daysRelative = (v?: string | null) => {
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  const diff = Math.round(
    (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) -
      Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())) /
      86_400_000,
  );
  if (diff === 0) return "today";
  return diff > 0 ? `${diff} days` : `${Math.abs(diff)} days late`;
};

type FieldDef = { key: string; label: string };

const DETAILS_FIELDS: FieldDef[] = [
  { key: "project_state", label: "Project state" },
  { key: "expected_golive", label: "Expected go-live" },
  { key: "next_action", label: "Next action" },
  { key: "revenue", label: "Revenue" },
  { key: "project_owner", label: "Project owner" },
  { key: "client", label: "Client" },
  { key: "description", label: "Description" },
  { key: "mid", label: "MID" },
  { key: "platform", label: "Platform" },
  { key: "integration_type", label: "Integration type" },
  { key: "pg_onboarding", label: "PG Onboarding" },
  { key: "txns_per_day", label: "Txns/Day" },
  { key: "aov", label: "AOV" },
  { key: "category", label: "Category" },
  { key: "sales_spoc", label: "Sales SPOC" },
  { key: "brand_url", label: "Brand URL" },
  { key: "kick_off_date", label: "Kick-off date" },
  { key: "go_live_date", label: "Go-live date" },
];

const PEOPLE_FIELDS: FieldDef[] = [
  { key: "project_owner", label: "Project owner" },
  { key: "sales_spoc", label: "Sales SPOC" },
  { key: "contact_email", label: "Contact email" },
  { key: "current_team", label: "Current team" },
  { key: "current_stage", label: "Current stage" },
];

const DETAILS_DEFAULTS = ["project_state", "expected_golive", "next_action", "revenue", "project_owner", "client", "description"];
const PEOPLE_DEFAULTS = ["project_owner", "sales_spoc", "contact_email", "current_team"];

function loadFields(key: string, defaults: string[]): string[] {
  try {
    const v = localStorage.getItem(key);
    if (v) return JSON.parse(v) as string[];
  } catch { /* ignore */ }
  return defaults;
}

function saveFields(key: string, value: string[]) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

function FieldPickerDialog({
  open,
  onOpenChange,
  title,
  allFields,
  selected,
  onApply,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  allFields: FieldDef[];
  selected: string[];
  onApply: (keys: string[]) => void;
}) {
  const [draft, setDraft] = useState<string[]>(selected);
  useEffect(() => { if (open) setDraft(selected); }, [open, selected]);

  const toggle = (key: string) =>
    setDraft((prev) => prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xs p-0 gap-0">
        <DialogHeader className="px-4 pt-4 pb-3 border-b">
          <DialogTitle className="text-sm font-semibold">{title}</DialogTitle>
          <p className="text-xs text-muted-foreground mt-0.5">Select which fields to show</p>
        </DialogHeader>
        <div className="px-4 py-3 space-y-2 max-h-72 overflow-y-auto">
          {allFields.map((f) => (
            <label key={f.key} className="flex items-center gap-2.5 cursor-pointer group">
              <Checkbox
                checked={draft.includes(f.key)}
                onCheckedChange={() => toggle(f.key)}
                className="h-3.5 w-3.5"
              />
              <span className="text-xs group-hover:text-foreground text-muted-foreground transition-colors">
                {f.label}
              </span>
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2 px-4 py-3 border-t">
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button size="sm" className="h-7 text-xs" onClick={() => { onApply(draft); onOpenChange(false); }}>Apply</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface Props {
  project: Project;
}

export function ProjectDetailsPanel({ project }: Props) {
  const { updateProject } = useProjects();
  const { teamLabels, stageLabels } = useLabels();
  const { profiles } = useProfilesLookup();
  const { data: portalUploads = [] } = useMerchantPortalUploads(project.id);
  const customerUploads = portalUploads.filter((u) => u.upload_type === "customer_document" || u.uploaded_by === "merchant");

  const getTeamLabel = (slug: string) =>
    teamLabels[slug as keyof typeof teamLabels] || slug;

  const [detailsTab, setDetailsTab] = useState<"details" | "people">("details");
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const [visibleDetailsFields, setVisibleDetailsFields] = useState<string[]>(() => loadFields("checklist_details_fields", DETAILS_DEFAULTS));
  const [visiblePeopleFields, setVisiblePeopleFields] = useState<string[]>(() => loadFields("checklist_people_fields", PEOPLE_DEFAULTS));
  const [detailsPickerOpen, setDetailsPickerOpen] = useState(false);
  const [peoplePickerOpen, setPeoplePickerOpen] = useState(false);

  const applyDetailsFields = (keys: string[]) => { setVisibleDetailsFields(keys); saveFields("checklist_details_fields", keys); };
  const applyPeopleFields = (keys: string[]) => { setVisiblePeopleFields(keys); saveFields("checklist_people_fields", keys); };

  const nextStep = useMemo(() => {
    const open = (project.checklist || []).filter((item) => !item.completed && !item.isTask);
    if (open.length === 0)
      return { label: "All checklist items complete", hint: undefined as string | undefined };
    const pool = open;
    const pick = [...pool].sort(
      (a, b) =>
        (a.dueDate ? new Date(a.dueDate).getTime() : Infinity) -
        (b.dueDate ? new Date(b.dueDate).getTime() : Infinity),
    )[0];
    const overdue = pick.dueDate ? new Date(pick.dueDate) < new Date() : false;
    return {
      label: pick.title,
      hint: overdue ? "Overdue" : pick.dueDate ? `due ${friendlyDate(pick.dueDate)}` : undefined,
    };
  }, [project]);

  const startEdit = (field: string, currentValue: string) => {
    setEditingField(field);
    setEditValue(currentValue);
  };

  const saveEdit = (field: string, value: string) => {
    setEditingField(null);
    const v = value.trim();
    const p: Project = structuredClone(project);
    switch (field) {
      case "expected_golive": p.dates.expectedGoLiveDate = v || undefined; break;
      case "revenue": p.arr = Number(v) || 0; break;
      case "client": p.merchantName = v; break;
      case "description": p.notes.projectNotes = v; break;
      case "mid": p.mid = v; break;
      case "platform": p.platform = v; break;
      case "integration_type": p.integrationType = v; break;
      case "pg_onboarding": p.pgOnboarding = v; break;
      case "txns_per_day": p.txnsPerDay = Number(v) || 0; break;
      case "aov": p.aov = Number(v) || 0; break;
      case "category": p.category = v; break;
      case "sales_spoc": p.salesSpoc = v; break;
      case "brand_url": p.links.brandUrl = v; break;
      case "kick_off_date": p.dates.kickOffDate = v; break;
      case "go_live_date": p.dates.goLiveDate = v || undefined; break;
      case "contact_email": p.contactEmail = v; break;
      default: return;
    }
    updateProject(p, { onSuccess: () => toast.success("Updated") });
  };

  const cancelEdit = () => setEditingField(null);

  const renderEditable = (field: string, displayValue: string, opts?: { type?: string; placeholder?: string }) => {
    if (editingField === field) {
      return (
        <Input
          autoFocus
          type={opts?.type || "text"}
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={() => saveEdit(field, editValue)}
          onKeyDown={(e) => { if (e.key === "Enter") saveEdit(field, editValue); if (e.key === "Escape") cancelEdit(); }}
          className="h-6 text-xs px-1.5 py-0"
          placeholder={opts?.placeholder}
        />
      );
    }
    return (
      <button
        className="text-xs font-semibold text-foreground text-left hover:bg-muted/60 rounded px-1 -mx-1 py-0.5 transition-colors cursor-pointer w-full truncate"
        onClick={() => startEdit(field, displayValue === "—" ? "" : displayValue)}
        title="Click to edit"
      >
        {displayValue || "—"}
      </button>
    );
  };

  const renderEditableDate = (field: string, currentValue?: string | null) => {
    if (editingField === field) {
      return (
        <Input
          autoFocus
          type="date"
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={() => saveEdit(field, editValue)}
          onKeyDown={(e) => { if (e.key === "Enter") saveEdit(field, editValue); if (e.key === "Escape") cancelEdit(); }}
          className="h-6 text-xs px-1.5 py-0"
        />
      );
    }
    return (
      <button
        className="text-xs font-semibold text-foreground text-left hover:bg-muted/60 rounded px-1 -mx-1 py-0.5 transition-colors cursor-pointer"
        onClick={() => startEdit(field, currentValue || "")}
        title="Click to edit"
      >
        {currentValue ? friendlyDate(currentValue) : "—"}
        {field === "expected_golive" && currentValue && (
          <span className="text-muted-foreground font-normal ml-1">({daysRelative(currentValue)})</span>
        )}
      </button>
    );
  };

  return (
    <>
      <div className="w-80 shrink-0 border-l border-border/60 flex flex-col overflow-hidden bg-card">
        <Tabs
          value={detailsTab}
          onValueChange={(v) => setDetailsTab(v as typeof detailsTab)}
          className="flex flex-1 flex-col overflow-hidden"
        >
          <TabsList className="shrink-0 rounded-none border-b border-border/50 bg-transparent px-1 justify-start gap-0 h-auto">
            <TabsTrigger
              value="details"
              className="rounded-none border-b-2 border-transparent px-3 py-2 text-xs font-medium data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
            >
              Details
            </TabsTrigger>
            <TabsTrigger
              value="people"
              className="rounded-none border-b-2 border-transparent px-3 py-2 text-xs font-medium data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
            >
              People
            </TabsTrigger>
          </TabsList>

          <ScrollArea className="flex-1 min-h-0">
            <TabsContent value="details" className="m-0 p-3">
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-semibold text-foreground">Project details</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
                  onClick={() => setDetailsPickerOpen(true)}
                  title="Customize visible fields"
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>

              <dl className="space-y-2">
                {visibleDetailsFields.includes("project_state") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Project state</dt>
                    <dd>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium cursor-pointer hover:opacity-80 transition-opacity", STATE_TONE[project.projectState] || "bg-muted text-muted-foreground")}>
                            {projectStateLabels[project.projectState as ProjectState] || project.projectState}
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-40">
                          {(["not_started", "in_progress", "on_hold", "blocked", "live"] as ProjectState[]).map((s) => (
                            <DropdownMenuItem
                              key={s}
                              onSelect={() => updateProject({ ...project, projectState: s }, { onSuccess: () => toast.success(`State updated to ${projectStateLabels[s]}`) })}
                              className={cn("text-xs gap-2", project.projectState === s && "font-semibold")}
                            >
                              <span className={cn("h-2 w-2 rounded-full shrink-0", {
                                "bg-muted-foreground": s === "not_started",
                                "bg-blue-500": s === "in_progress",
                                "bg-yellow-500": s === "on_hold",
                                "bg-red-500": s === "blocked",
                                "bg-green-500": s === "live",
                              })} />
                              {projectStateLabels[s]}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </dd>
                  </div>
                )}
                {visibleDetailsFields.includes("expected_golive") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Expected go-live</dt>
                    <dd>{renderEditableDate("expected_golive", project.dates.expectedGoLiveDate)}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("next_action") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-start">
                    <dt className="text-xs text-muted-foreground pt-0.5">Next action</dt>
                    <dd className="text-xs font-semibold text-foreground">
                      {nextStep.label}
                      {nextStep.hint && (
                        <span className={cn("block text-2xs mt-0.5 font-normal", nextStep.hint === "Overdue" ? "text-destructive font-medium" : "text-muted-foreground")}>
                          {nextStep.hint === "Overdue" ? "◆ Overdue" : nextStep.hint}
                        </span>
                      )}
                    </dd>
                  </div>
                )}
                {visibleDetailsFields.includes("revenue") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Revenue</dt>
                    <dd>{renderEditable("revenue", String(project.arr || 0), { type: "number", placeholder: "0" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("project_owner") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Project owner</dt>
                    <dd>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className="flex items-center gap-1.5 text-xs font-semibold text-foreground hover:bg-muted/60 rounded px-1 -mx-1 py-0.5 transition-colors cursor-pointer">
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-2xs font-semibold text-primary-foreground shrink-0">
                              {(project.assignedOwnerName || "U").charAt(0).toUpperCase()}
                            </span>
                            {project.assignedOwnerName || "Unassigned"}
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-48 max-h-56 overflow-y-auto">
                          <DropdownMenuItem
                            onSelect={() => updateProject({ ...project, assignedOwner: undefined, assignedOwnerName: undefined }, { onSuccess: () => toast.success("Owner cleared") })}
                            className="text-xs text-muted-foreground"
                          >
                            Unassigned
                          </DropdownMenuItem>
                          {profiles.map((p) => (
                            <DropdownMenuItem
                              key={p.id}
                              onSelect={() => updateProject({ ...project, assignedOwner: p.id, assignedOwnerName: p.name }, { onSuccess: () => toast.success(`Owner set to ${p.name}`) })}
                              className={cn("text-xs gap-2", project.assignedOwner === p.id && "font-semibold")}
                            >
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-muted text-2xs font-semibold shrink-0">
                                {(p.name || "?").charAt(0).toUpperCase()}
                              </span>
                              {p.name}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </dd>
                  </div>
                )}
                {visibleDetailsFields.includes("client") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Client</dt>
                    <dd>{renderEditable("client", project.merchantName)}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("description") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-start">
                    <dt className="text-xs text-muted-foreground pt-0.5">Description</dt>
                    <dd>{renderEditable("description", project.notes.projectNotes || "", { placeholder: "Add description…" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("mid") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">MID</dt>
                    <dd>{renderEditable("mid", project.mid || "", { placeholder: "Add MID…" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("platform") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Platform</dt>
                    <dd>{renderEditable("platform", project.platform || "", { placeholder: "Add platform…" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("integration_type") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Integration type</dt>
                    <dd>{renderEditable("integration_type", project.integrationType || "", { placeholder: "Add type…" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("pg_onboarding") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">PG Onboarding</dt>
                    <dd>{renderEditable("pg_onboarding", project.pgOnboarding || "", { placeholder: "Add PG…" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("txns_per_day") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Txns/Day</dt>
                    <dd>{renderEditable("txns_per_day", String(project.txnsPerDay ?? ""), { type: "number", placeholder: "0" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("aov") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">AOV</dt>
                    <dd>{renderEditable("aov", String(project.aov ?? ""), { type: "number", placeholder: "0" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("category") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Category</dt>
                    <dd>{renderEditable("category", project.category || "", { placeholder: "Add category…" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("sales_spoc") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Sales SPOC</dt>
                    <dd>{renderEditable("sales_spoc", project.salesSpoc || "", { placeholder: "Add SPOC…" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("brand_url") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Brand URL</dt>
                    <dd>{renderEditable("brand_url", project.links.brandUrl || "", { placeholder: "https://…" })}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("kick_off_date") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Kick-off date</dt>
                    <dd>{renderEditableDate("kick_off_date", project.dates.kickOffDate)}</dd>
                  </div>
                )}
                {visibleDetailsFields.includes("go_live_date") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Go-live date</dt>
                    <dd>{renderEditableDate("go_live_date", project.dates.goLiveDate)}</dd>
                  </div>
                )}
              </dl>

              {/* Attachments section */}
              <div className="mt-4 border-t border-border/50 pt-3 space-y-3">
                <div>
                  <span className="text-2xs font-semibold uppercase tracking-widest text-muted-foreground/60">Internal</span>
                  <div className="mt-1 space-y-0.5">
                    {project.links.brdLink && (
                      <a href={project.links.brdLink} target="_blank" rel="noreferrer"
                        className="flex items-center gap-2 p-1.5 rounded-md hover:bg-muted/40 transition-colors">
                        <FileStack className="h-4 w-4 text-destructive shrink-0" />
                        <div className="flex-1 min-w-0"><p className="text-xs font-medium truncate">BRD Document</p></div>
                        <ExternalLink className="h-3 w-3 text-muted-foreground shrink-0" />
                      </a>
                    )}
                    {project.links.sowLink && (
                      <a href={project.links.sowLink} target="_blank" rel="noreferrer"
                        className="flex items-center gap-2 p-1.5 rounded-md hover:bg-muted/40 transition-colors">
                        <FileText className="h-4 w-4 text-info shrink-0" />
                        <div className="flex-1 min-w-0"><p className="text-xs font-medium truncate">SOW Document</p></div>
                        <ExternalLink className="h-3 w-3 text-muted-foreground shrink-0" />
                      </a>
                    )}
                    {!project.links.brdLink && !project.links.sowLink && (
                      <p className="text-xs text-muted-foreground/60 px-1.5">None yet.</p>
                    )}
                  </div>
                </div>

                <div>
                  <span className="text-2xs font-semibold uppercase tracking-widest text-muted-foreground/60">Customer uploads</span>
                  <div className="mt-1 space-y-0.5">
                    {customerUploads.length > 0 ? customerUploads.map((u) => (
                      <a key={u.id} href={u.file_url} target="_blank" rel="noreferrer"
                        className="flex items-center gap-2 p-1.5 rounded-md hover:bg-muted/40 transition-colors">
                        <FileText className="h-4 w-4 text-primary/70 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium truncate">{u.file_name}</p>
                          <p className="text-2xs text-muted-foreground/60">{new Date(u.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</p>
                        </div>
                        <ExternalLink className="h-3 w-3 text-muted-foreground shrink-0" />
                      </a>
                    )) : (
                      <p className="text-xs text-muted-foreground/60 px-1.5">No customer uploads yet.</p>
                    )}
                  </div>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="people" className="m-0 p-3">
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-semibold text-foreground">People</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
                  onClick={() => setPeoplePickerOpen(true)}
                  title="Customize visible fields"
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
              <dl className="space-y-2">
                {visiblePeopleFields.includes("project_owner") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Project owner</dt>
                    <dd>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className="flex items-center gap-1.5 text-xs font-semibold text-foreground hover:bg-muted/60 rounded px-1 -mx-1 py-0.5 transition-colors cursor-pointer">
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-2xs font-semibold text-primary-foreground shrink-0">
                              {(project.assignedOwnerName || "U").charAt(0).toUpperCase()}
                            </span>
                            {project.assignedOwnerName || "Unassigned"}
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-48 max-h-56 overflow-y-auto">
                          <DropdownMenuItem
                            onSelect={() => updateProject({ ...project, assignedOwner: undefined, assignedOwnerName: undefined }, { onSuccess: () => toast.success("Owner cleared") })}
                            className="text-xs text-muted-foreground"
                          >
                            Unassigned
                          </DropdownMenuItem>
                          {profiles.map((p) => (
                            <DropdownMenuItem
                              key={p.id}
                              onSelect={() => updateProject({ ...project, assignedOwner: p.id, assignedOwnerName: p.name }, { onSuccess: () => toast.success(`Owner set to ${p.name}`) })}
                              className={cn("text-xs gap-2", project.assignedOwner === p.id && "font-semibold")}
                            >
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-muted text-2xs font-semibold shrink-0">
                                {(p.name || "?").charAt(0).toUpperCase()}
                              </span>
                              {p.name}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </dd>
                  </div>
                )}
                {visiblePeopleFields.includes("sales_spoc") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Sales SPOC</dt>
                    <dd>{renderEditable("sales_spoc", project.salesSpoc || "", { placeholder: "Add SPOC…" })}</dd>
                  </div>
                )}
                {visiblePeopleFields.includes("contact_email") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Contact email</dt>
                    <dd>{renderEditable("contact_email", project.contactEmail || "", { placeholder: "Add email…" })}</dd>
                  </div>
                )}
                {visiblePeopleFields.includes("current_team") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Current team</dt>
                    <dd className="text-xs font-semibold text-foreground">{getTeamLabel(project.currentOwnerTeam)}</dd>
                  </div>
                )}
                {visiblePeopleFields.includes("current_stage") && (
                  <div className="grid grid-cols-[7rem_1fr] gap-x-3 items-center">
                    <dt className="text-xs text-muted-foreground">Current stage</dt>
                    <dd className="text-xs font-semibold text-foreground">{stageLabels[project.currentStage] || project.currentStage}</dd>
                  </div>
                )}
              </dl>
            </TabsContent>
          </ScrollArea>
        </Tabs>
      </div>

      <FieldPickerDialog
        open={detailsPickerOpen}
        onOpenChange={setDetailsPickerOpen}
        title="Customize Details fields"
        allFields={DETAILS_FIELDS}
        selected={visibleDetailsFields}
        onApply={applyDetailsFields}
      />
      <FieldPickerDialog
        open={peoplePickerOpen}
        onOpenChange={setPeoplePickerOpen}
        title="Customize People fields"
        allFields={PEOPLE_FIELDS}
        selected={visiblePeopleFields}
        onApply={applyPeopleFields}
      />
    </>
  );
}
