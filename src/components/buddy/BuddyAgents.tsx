import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  ChevronDown,
  Edit2,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { tenantScope } from "@/lib/tenant-scope";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { ACTION_LABELS } from "./actionLabels";

const SETTINGS_KEY = "buddy_agents";

export interface AgentTrigger {
  type: "checklist_complete" | "risk_detected" | "go_live_approaching" | "no_activity" | "state_change" | "field_missing";
  config: Record<string, unknown>;
}

export interface BuddyAgentConfig {
  id: string;
  name: string;
  slug: string;
  description: string;
  enabled: boolean;
  color: string;
  triggers: AgentTrigger[];
  allowed_actions: string[];
  auto_propose: boolean;
  instructions: string;
}

const TRIGGER_LABELS: Record<AgentTrigger["type"], string> = {
  checklist_complete: "Team checklist complete",
  risk_detected: "Risk detected on project",
  go_live_approaching: "Go-live date approaching",
  no_activity: "No activity for N days",
  state_change: "Project state changes",
  field_missing: "Required field missing",
};

const TRIGGER_DESCRIPTIONS: Record<AgentTrigger["type"], string> = {
  checklist_complete: "Fires when the current team's checklist items are all done",
  risk_detected: "Fires when a risk rule evaluates to high or critical",
  go_live_approaching: "Fires when the expected go-live date is within N days",
  no_activity: "Fires when there's been no checklist comment for N days",
  state_change: "Fires when a project moves to a specific state",
  field_missing: "Fires when a project is missing expected go-live date, owner, or other fields",
};

const COLORS = [
  { value: "bg-blue-700", label: "Blue" },
  { value: "bg-amber-700", label: "Amber" },
  { value: "bg-purple-700", label: "Purple" },
  { value: "bg-emerald-700", label: "Emerald" },
  { value: "bg-rose-700", label: "Rose" },
  { value: "bg-primary", label: "Default" },
];

const DEFAULT_AGENTS: BuddyAgentConfig[] = [
  {
    id: "delivery",
    name: "Buddy Delivery",
    slug: "buddy_delivery",
    description: "Proposes handovers when a team's checklist is complete",
    enabled: true,
    color: "bg-blue-700",
    triggers: [{ type: "checklist_complete", config: {} }],
    allowed_actions: ["transfer_project", "assign_owner", "update_project_field"],
    auto_propose: true,
    instructions: "",
  },
  {
    id: "intake",
    name: "Buddy Intake",
    slug: "buddy_intake",
    description: "Assigns owners and fills in missing fields for new projects",
    enabled: true,
    color: "bg-amber-700",
    triggers: [{ type: "field_missing", config: {} }, { type: "state_change", config: { states: ["not_started"] } }],
    allowed_actions: ["assign_owner", "update_project_field"],
    auto_propose: true,
    instructions: "",
  },
  {
    id: "quality",
    name: "Buddy Quality",
    slug: "buddy_quality",
    description: "Flags risks and proposes state changes when things look stuck",
    enabled: true,
    color: "bg-purple-700",
    triggers: [{ type: "risk_detected", config: {} }, { type: "no_activity", config: { days: 3 } }],
    allowed_actions: ["flag_risk", "update_project_field", "add_checklist_comment"],
    auto_propose: true,
    instructions: "",
  },
];

const genId = () => Math.random().toString(36).slice(2, 10);

const parseAgents = (raw: unknown): BuddyAgentConfig[] => {
  let v: any = raw;
  if (typeof raw === "string") {
    try { v = JSON.parse(raw); } catch { v = null; }
  }
  if (Array.isArray(v) && v.length > 0) return v as BuddyAgentConfig[];
  return [];
};

export const BuddyAgents = () => {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const tenantId = currentUser?.tenantId;
  const [agents, setAgents] = useState<BuddyAgentConfig[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data: saved, isLoading } = useQuery({
    queryKey: ["buddy-agents", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      const { data } = await supabase
        .from("app_settings")
        .select("value")
        .eq("tenant_id", tenantScope(tenantId))
        .eq("key", SETTINGS_KEY)
        .maybeSingle();
      const parsed = parseAgents((data as { value?: string } | null)?.value);
      return parsed.length > 0 ? parsed : DEFAULT_AGENTS;
    },
  });

  useEffect(() => {
    if (saved) setAgents(saved);
  }, [saved]);

  const save = async (updated: BuddyAgentConfig[]) => {
    if (!tenantId) return;
    setSaving(true);
    const { error } = await supabase
      .from("app_settings")
      .upsert(
        { key: SETTINGS_KEY, value: JSON.stringify(updated), category: "buddy", tenant_id: tenantId },
        { onConflict: "key,tenant_id" },
      );
    setSaving(false);
    if (error) {
      toast.error("Couldn't save agents.", { description: error.message });
      return;
    }
    toast.success("Agents saved");
    setAgents(updated);
    void queryClient.invalidateQueries({ queryKey: ["buddy-agents", tenantId] });
  };

  const addAgent = () => {
    const id = genId();
    const newAgent: BuddyAgentConfig = {
      id,
      name: "New Agent",
      slug: `buddy_${id}`,
      description: "",
      enabled: true,
      color: "bg-primary",
      triggers: [],
      allowed_actions: [],
      auto_propose: true,
      instructions: "",
    };
    const updated = [...agents, newAgent];
    setAgents(updated);
    setEditing(id);
  };

  const removeAgent = (id: string) => {
    const updated = agents.filter((a) => a.id !== id);
    void save(updated);
    if (editing === id) setEditing(null);
  };

  const updateAgent = (id: string, patch: Partial<BuddyAgentConfig>) => {
    setAgents((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  if (isLoading) {
    return <div className="h-64 animate-pulse rounded-xl border border-border bg-muted/40" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-foreground">Buddy Agents</h3>
          <p className="text-xs text-muted-foreground">
            Agents proactively scan your projects and propose changes for your review.
          </p>
        </div>
        <Button size="sm" onClick={addAgent} className="gap-1.5">
          <Plus className="h-3.5 w-3.5" />
          Add agent
        </Button>
      </div>

      <div className="space-y-3">
        {agents.map((agent) => (
          <div
            key={agent.id}
            className="rounded-xl border border-border bg-card shadow-sm overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center gap-3 px-4 py-3">
              <div
                className={cn(
                  "h-9 w-9 shrink-0 rounded-lg flex items-center justify-center",
                  agent.color,
                )}
              >
                <Bot className="h-4 w-4 text-white" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{agent.name}</p>
                <p className="text-xs text-muted-foreground truncate">{agent.description || "No description"}</p>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={agent.enabled}
                  onCheckedChange={(v) => {
                    const updated = agents.map((a) =>
                      a.id === agent.id ? { ...a, enabled: v } : a,
                    );
                    void save(updated);
                  }}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setEditing(editing === agent.id ? null : agent.id)}
                >
                  <Edit2 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive hover:text-destructive"
                  onClick={() => removeAgent(agent.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            {/* Trigger & action badges */}
            <div className="flex flex-wrap gap-1.5 px-4 pb-3">
              {agent.triggers.map((t, i) => (
                <span
                  key={i}
                  className="rounded-full bg-info-soft px-2 py-0.5 text-2xs font-medium text-info-strong border border-info/20"
                >
                  {TRIGGER_LABELS[t.type]}
                </span>
              ))}
              {agent.allowed_actions.map((a) => (
                <span
                  key={a}
                  className="rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-muted-foreground"
                >
                  {ACTION_LABELS[a] || a}
                </span>
              ))}
            </div>

            {/* Editor */}
            {editing === agent.id && (
              <AgentEditor
                agent={agent}
                onChange={(patch) => updateAgent(agent.id, patch)}
                onSave={() => {
                  void save(agents);
                  setEditing(null);
                }}
                onCancel={() => {
                  if (saved) setAgents(saved);
                  setEditing(null);
                }}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

const AgentEditor = ({
  agent,
  onChange,
  onSave,
  onCancel,
}: {
  agent: BuddyAgentConfig;
  onChange: (patch: Partial<BuddyAgentConfig>) => void;
  onSave: () => void;
  onCancel: () => void;
}) => {
  const toggleAction = (name: string) => {
    const has = agent.allowed_actions.includes(name);
    onChange({
      allowed_actions: has
        ? agent.allowed_actions.filter((a) => a !== name)
        : [...agent.allowed_actions, name],
    });
  };

  const addTrigger = (type: AgentTrigger["type"]) => {
    if (agent.triggers.some((t) => t.type === type)) return;
    onChange({ triggers: [...agent.triggers, { type, config: {} }] });
  };

  const removeTrigger = (idx: number) => {
    onChange({ triggers: agent.triggers.filter((_, i) => i !== idx) });
  };

  const updateTriggerConfig = (idx: number, config: Record<string, unknown>) => {
    onChange({
      triggers: agent.triggers.map((t, i) => (i === idx ? { ...t, config } : t)),
    });
  };

  return (
    <div className="border-t border-border bg-muted/20 px-4 py-4 space-y-4">
      {/* Name & Description */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="text-xs font-medium text-foreground">Name</label>
          <Input
            value={agent.name}
            onChange={(e) => onChange({ name: e.target.value })}
            className="mt-1 h-8 text-sm"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-foreground">Color</label>
          <Select value={agent.color} onValueChange={(v) => onChange({ color: v })}>
            <SelectTrigger className="mt-1 h-8 text-sm">
              <div className="flex items-center gap-2">
                <div className={cn("h-3 w-3 rounded-sm", agent.color)} />
                <SelectValue />
              </div>
            </SelectTrigger>
            <SelectContent>
              {COLORS.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  <div className="flex items-center gap-2">
                    <div className={cn("h-3 w-3 rounded-sm", c.value)} />
                    {c.label}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div>
        <label className="text-xs font-medium text-foreground">Description</label>
        <Input
          value={agent.description}
          onChange={(e) => onChange({ description: e.target.value })}
          className="mt-1 h-8 text-sm"
          placeholder="What this agent does"
        />
      </div>

      {/* Triggers */}
      <div>
        <label className="text-xs font-medium text-foreground">Triggers</label>
        <p className="text-2xs text-muted-foreground mb-2">
          Conditions that cause this agent to scan projects and propose changes.
        </p>
        <div className="space-y-2">
          {agent.triggers.map((t, idx) => (
            <div
              key={idx}
              className="flex items-start gap-2 rounded-lg border border-border bg-card p-2.5"
            >
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-foreground">{TRIGGER_LABELS[t.type]}</p>
                <p className="text-2xs text-muted-foreground">{TRIGGER_DESCRIPTIONS[t.type]}</p>
                {t.type === "no_activity" && (
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span className="text-2xs text-muted-foreground">Days:</span>
                    <Input
                      type="number"
                      value={String(t.config.days || 3)}
                      onChange={(e) => updateTriggerConfig(idx, { ...t.config, days: Number(e.target.value) })}
                      className="h-6 w-16 text-xs"
                    />
                  </div>
                )}
                {t.type === "go_live_approaching" && (
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span className="text-2xs text-muted-foreground">Within days:</span>
                    <Input
                      type="number"
                      value={String(t.config.days || 7)}
                      onChange={(e) => updateTriggerConfig(idx, { ...t.config, days: Number(e.target.value) })}
                      className="h-6 w-16 text-xs"
                    />
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => removeTrigger(idx)}
                className="p-1 text-muted-foreground hover:text-destructive"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
        <Select
          value=""
          onValueChange={(v) => addTrigger(v as AgentTrigger["type"])}
        >
          <SelectTrigger className="mt-2 h-8 text-xs text-muted-foreground border-dashed">
            <Plus className="h-3 w-3 mr-1" />
            <SelectValue placeholder="Add trigger" />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(TRIGGER_LABELS) as AgentTrigger["type"][])
              .filter((type) => !agent.triggers.some((t) => t.type === type))
              .map((type) => (
                <SelectItem key={type} value={type}>
                  {TRIGGER_LABELS[type]}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>

      {/* Allowed actions */}
      <div>
        <label className="text-xs font-medium text-foreground">Actions this agent can propose</label>
        <div className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
          {Object.entries(ACTION_LABELS).map(([name, label]) => (
            <label
              key={name}
              className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/60 cursor-pointer"
            >
              <Checkbox
                checked={agent.allowed_actions.includes(name)}
                onCheckedChange={() => toggleAction(name)}
              />
              <span className="text-xs text-foreground">{label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Instructions */}
      <div>
        <label className="text-xs font-medium text-foreground">Custom instructions</label>
        <Textarea
          value={agent.instructions}
          onChange={(e) => onChange({ instructions: e.target.value })}
          className="mt-1 text-sm"
          rows={3}
          placeholder="Optional: specific instructions for this agent (e.g., 'Always assign new projects to the integration team first')"
        />
      </div>

      {/* Auto-propose */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-medium text-foreground">Auto-propose</p>
          <p className="text-2xs text-muted-foreground">
            Automatically create proposals when triggers fire (otherwise only on request)
          </p>
        </div>
        <Switch
          checked={agent.auto_propose}
          onCheckedChange={(v) => onChange({ auto_propose: v })}
        />
      </div>

      {/* Save / Cancel */}
      <div className="flex items-center gap-2 pt-2">
        <Button size="sm" onClick={onSave} className="gap-1.5">
          <Save className="h-3.5 w-3.5" />
          Save
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
};
