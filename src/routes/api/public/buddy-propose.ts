import { createFileRoute } from "@tanstack/react-router";
import {
  buddyCaller,
  corsHeaders,
  json,
  todayIso,
  type BuddyCaller,
} from "@/lib/buddy/scope.server";
import { loadBuddySettings } from "@/lib/buddy/settings.server";
import {
  RISK_SETTINGS_KEY,
  evaluateRisk,
  parseRiskRules,
  withManualRisks,
} from "@/data/riskRules";

const AGENTS_KEY = "buddy_agents";

interface AgentTrigger {
  type: string;
  config: Record<string, unknown>;
}

interface AgentConfig {
  id: string;
  name: string;
  slug: string;
  enabled: boolean;
  triggers: AgentTrigger[];
  allowed_actions: string[];
  auto_propose: boolean;
  instructions: string;
}

interface ProposalCandidate {
  agent_name: string;
  project_id: string;
  title: string;
  detail: string;
  action_name: string;
  action_params: Record<string, unknown>;
  before_label: string;
  after_label: string;
  checks: { name: string; status: "pass" | "fail" | "pending"; detail?: string }[];
}

async function loadSetting(caller: BuddyCaller, key: string): Promise<string | null> {
  const { data } = await caller.client
    .from("app_settings")
    .select("value")
    .eq("key", key)
    .eq("tenant_id", caller.tenantId)
    .maybeSingle();
  return (data as { value?: string } | null)?.value ?? null;
}

async function loadTeamNames(caller: BuddyCaller): Promise<Record<string, string>> {
  const { data } = await caller.client
    .from("teams")
    .select("slug, name")
    .eq("tenant_id", caller.tenantId)
    .order("sort_order");
  const names: Record<string, string> = {
    mint: "Sales",
    integration: "MINT",
    ms: "Merchant Success",
  };
  for (const t of (data || []) as { slug: string; name: string }[])
    if (t.name) names[t.slug] = t.name;
  return names;
}

async function loadNextTeamMap(caller: BuddyCaller): Promise<Record<string, string>> {
  const { data } = await caller.client
    .from("teams")
    .select("slug")
    .eq("tenant_id", caller.tenantId)
    .order("sort_order");
  const slugs = (data || []).map((t: any) => t.slug as string);
  if (slugs.length === 0) return { mint: "integration", integration: "ms" };
  const map: Record<string, string> = {};
  for (let i = 0; i < slugs.length - 1; i++) map[slugs[i]] = slugs[i + 1];
  return map;
}

async function loadLastActivity(caller: BuddyCaller): Promise<Map<string, string>> {
  const { data } = await caller.client.rpc(
    "project_last_activity" as never,
    { _tenant_id: caller.tenantId } as never,
  );
  const map = new Map<string, string>();
  for (const row of (data || []) as { project_id: string; last_comment_at: string }[]) {
    if (row.last_comment_at) map.set(row.project_id, row.last_comment_at);
  }
  return map;
}

async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders(req) });
  const caller = await buddyCaller(req);
  if (!caller) return json({ error: "Unauthorized" }, 401, corsHeaders(req));
  if (!caller.canAct) return json({ error: "Not authorized to manage agents" }, 403, corsHeaders(req));

  const c = caller.client;
  const today = todayIso();
  const now = Date.now();

  const agentsRaw = await loadSetting(caller, AGENTS_KEY);
  let agents: AgentConfig[] = [];
  try {
    const parsed = agentsRaw ? JSON.parse(agentsRaw) : [];
    if (Array.isArray(parsed)) agents = parsed;
  } catch { /* use empty */ }
  const enabledAgents = agents.filter((a) => a.enabled && a.auto_propose);
  if (enabledAgents.length === 0) {
    return json({ proposals: 0, message: "No enabled agents" }, 200, corsHeaders(req));
  }

  const [{ data: projectRows }, riskRaw, teamNames, nextTeamMap, lastActivity] = await Promise.all([
    c.from("projects")
      .select("id, merchant_name, project_state, current_owner_team, expected_go_live_date, expected_go_live_is_manual, updated_at, assigned_owner, arr, pending_acceptance")
      .eq("tenant_id", caller.tenantId)
      .eq("archived", false)
      .neq("project_state", "live")
      .limit(2000),
    loadSetting(caller, RISK_SETTINGS_KEY),
    loadTeamNames(caller),
    loadNextTeamMap(caller),
    loadLastActivity(caller),
  ]);
  const projects = (projectRows || []) as any[];
  const ids = projects.map((p: any) => p.id);
  const riskRules = parseRiskRules(riskRaw);

  type Item = { completed: boolean; dueDate: string | null; isTask: boolean; merchant: boolean; ownerTeam: string };
  const checklists = new Map<string, Item[]>(ids.map((id: string) => [id, []]));
  const manualRisks = new Map<string, { id: string; title: string; severity: string }[]>();

  if (ids.length) {
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data } = await c
        .from("checklist_items")
        .select("id, project_id, completed, due_date, is_task, current_responsibility, owner_team")
        .eq("tenant_id", caller.tenantId)
        .in("project_id", ids)
        .order("id")
        .range(from, from + PAGE - 1);
      for (const i of (data || []) as any[]) {
        checklists.get(i.project_id)?.push({
          completed: !!i.completed,
          dueDate: i.due_date ?? null,
          isTask: !!i.is_task,
          merchant: i.current_responsibility === "merchant",
          ownerTeam: (i.owner_team || "").toLowerCase(),
        });
      }
      if (!data || data.length < PAGE) break;
    }
    const { data: risks } = await c
      .from("project_risks")
      .select("id, project_id, title, severity, trigger_type")
      .eq("tenant_id", caller.tenantId)
      .in("project_id", ids)
      .in("status", ["open", "mitigating"]);
    for (const r of (risks || []) as any[]) {
      if (r.trigger_type && r.trigger_type !== "manual") continue;
      const list = manualRisks.get(r.project_id) || [];
      list.push({ id: r.id, title: r.title, severity: r.severity });
      manualRisks.set(r.project_id, list);
    }
  }

  // Check existing open proposals to avoid duplicates
  const { data: existingRows } = await c
    .from("buddy_proposals" as any)
    .select("project_id, action_name, agent_name")
    .eq("tenant_id", caller.tenantId)
    .eq("status", "open");
  const existingKeys = new Set(
    ((existingRows || []) as any[]).map((r: any) => `${r.agent_name}:${r.project_id}:${r.action_name}`),
  );

  const candidates: ProposalCandidate[] = [];
  const nowDate = new Date(now);

  for (const p of projects) {
    const checklist = checklists.get(p.id) || [];
    const teamItems = checklist.filter((i) => i.ownerTeam === (p.current_owner_team || "").toLowerCase());
    const teamDone = teamItems.length > 0 && teamItems.every((i) => i.completed);
    const overdue = checklist.filter((i) => !i.completed && i.dueDate && i.dueDate < today);
    const lastAct = lastActivity.get(p.id);
    const daysSinceActivity = lastAct ? Math.floor((now - new Date(lastAct).getTime()) / 86_400_000) : 999;
    const riskVerdict = withManualRisks(
      evaluateRisk({
        projectState: p.project_state || "not_started",
        expectedGoLiveDate: p.expected_go_live_date ?? null,
        expectedGoLiveDateIsDerived: !p.expected_go_live_is_manual,
        checklist,
        lastActivityAt: lastAct ?? null,
        updatedAt: p.updated_at ?? null,
        pendingAcceptance: !!p.pending_acceptance,
        assignedOwner: p.assigned_owner ?? null,
        now: nowDate,
      }, riskRules),
      manualRisks.get(p.id) || [],
    );
    const daysToGoLive = p.expected_go_live_date
      ? Math.floor((new Date(p.expected_go_live_date).getTime() - now) / 86_400_000)
      : null;

    for (const agent of enabledAgents) {
      for (const trigger of agent.triggers) {
        const key = `${agent.slug}:${p.id}`;

        switch (trigger.type) {
          case "checklist_complete": {
            if (!teamDone) break;
            const nextTeam = nextTeamMap[p.current_owner_team];
            if (!nextTeam) break;
            const nextName = teamNames[nextTeam] || nextTeam;
            if (existingKeys.has(`${agent.slug}:${p.id}:transfer_project`)) break;
            if (!agent.allowed_actions.includes("transfer_project")) break;
            candidates.push({
              agent_name: agent.slug,
              project_id: p.id,
              title: `Hand ${p.merchant_name} over to ${nextName}`,
              detail: `The ${teamNames[p.current_owner_team] || p.current_owner_team} team's checklist is complete.`,
              action_name: "transfer_project",
              action_params: {
                project_id: p.id,
                to_team: nextTeam,
                changes: [
                  { field: "Team", before: teamNames[p.current_owner_team] || p.current_owner_team, after: nextName },
                ],
              },
              before_label: teamNames[p.current_owner_team] || p.current_owner_team,
              after_label: nextName,
              checks: [
                {
                  name: "Checklist complete",
                  status: "pass" as const,
                  detail: `All ${teamItems.length} items done`,
                },
                {
                  name: "No overdue items",
                  status: overdue.length === 0 ? "pass" as const : "fail" as const,
                  detail: overdue.length > 0 ? `${overdue.length} overdue` : undefined,
                },
              ],
            });
            break;
          }

          case "risk_detected": {
            if (riskVerdict.level !== "high") break;
            if (existingKeys.has(`${agent.slug}:${p.id}:flag_risk`)) break;
            if (!agent.allowed_actions.includes("flag_risk")) break;
            const detail = riskVerdict.findings[0]?.detail || "Risk detected";
            candidates.push({
              agent_name: agent.slug,
              project_id: p.id,
              title: `${p.merchant_name}: ${detail.toLowerCase()}`,
              detail: `Risk level: ${riskVerdict.level}. ${riskVerdict.findings.length} issue${riskVerdict.findings.length === 1 ? "" : "s"} found.`,
              action_name: "flag_risk",
              action_params: {
                project_id: p.id,
                reason: detail,
                changes: [
                  { field: "Risk level", before: "None", after: `${riskVerdict.level} risk` },
                ],
              },
              before_label: "",
              after_label: `${riskVerdict.level} risk`,
              checks: riskVerdict.findings.map((f) => ({
                name: f.label,
                status: "fail" as const,
                detail: f.detail,
              })),
            });
            break;
          }

          case "go_live_approaching": {
            const withinDays = Number(trigger.config.days) || 7;
            if (daysToGoLive === null || daysToGoLive > withinDays || daysToGoLive < 0) break;
            if (existingKeys.has(`${agent.slug}:${p.id}:update_project_field`)) break;
            const incomplete = checklist.filter((i) => !i.completed && !i.isTask);
            candidates.push({
              agent_name: agent.slug,
              project_id: p.id,
              title: `${p.merchant_name}: go-live in ${daysToGoLive} day${daysToGoLive === 1 ? "" : "s"}`,
              detail: `${incomplete.length} checklist item${incomplete.length === 1 ? "" : "s"} still open.`,
              action_name: "update_project_field",
              action_params: { project_id: p.id },
              before_label: `${daysToGoLive}d to go-live`,
              after_label: `${incomplete.length} open items`,
              checks: [
                {
                  name: "Items completed",
                  status: incomplete.length === 0 ? "pass" as const : "pending" as const,
                  detail: `${checklist.filter((i) => i.completed).length}/${checklist.length}`,
                },
              ],
            });
            break;
          }

          case "no_activity": {
            const threshold = Number(trigger.config.days) || 3;
            if (daysSinceActivity < threshold) break;
            if (existingKeys.has(`${agent.slug}:${p.id}:add_checklist_comment`)) break;
            if (!agent.allowed_actions.includes("add_checklist_comment")) break;
            candidates.push({
              agent_name: agent.slug,
              project_id: p.id,
              title: `${p.merchant_name}: no activity for ${daysSinceActivity} days`,
              detail: `Last activity was ${daysSinceActivity} day${daysSinceActivity === 1 ? "" : "s"} ago.`,
              action_name: "add_checklist_comment",
              action_params: { project_id: p.id },
              before_label: `${daysSinceActivity}d inactive`,
              after_label: "Needs follow-up",
              checks: [
                {
                  name: "Activity check",
                  status: "fail" as const,
                  detail: `No updates since ${lastAct ? new Date(lastAct).toLocaleDateString() : "unknown"}`,
                },
              ],
            });
            break;
          }

          case "field_missing": {
            const missing: string[] = [];
            if (!p.assigned_owner) missing.push("owner");
            if (!p.expected_go_live_date) missing.push("expected go-live date");
            if (missing.length === 0) break;
            const actionName = !p.assigned_owner ? "assign_owner" : "update_project_field";
            if (existingKeys.has(`${agent.slug}:${p.id}:${actionName}`)) break;
            if (!agent.allowed_actions.includes(actionName)) break;
            candidates.push({
              agent_name: agent.slug,
              project_id: p.id,
              title: `Give ${p.merchant_name} ${missing.length === 1 ? `an ${missing[0]}` : "missing fields"}`,
              detail: `Missing: ${missing.join(", ")}`,
              action_name: actionName,
              action_params: {
                project_id: p.id,
                missing,
                changes: missing.map((f) => ({
                  field: f === "owner" ? "Owner" : "Go-live date",
                  before: "Not set",
                  after: f === "owner" ? "Needs assignment" : "Needs date",
                })),
              },
              before_label: `No ${missing[0]}`,
              after_label: missing[0] === "owner" ? "Assign" : "Set date",
              checks: missing.map((f) => ({
                name: f,
                status: "fail" as const,
                detail: `${f} is not set`,
              })),
            });
            break;
          }

          case "state_change": {
            const states = (trigger.config.states as string[]) || [];
            if (states.length > 0 && !states.includes(p.project_state)) break;
            if (existingKeys.has(`${agent.slug}:${p.id}:update_project_field`)) break;
            break;
          }
        }
      }
    }
  }

  // Insert proposals
  if (candidates.length > 0) {
    const rows = candidates.map((c) => ({
      tenant_id: caller.tenantId,
      project_id: c.project_id,
      agent_name: c.agent_name,
      title: c.title,
      detail: c.detail,
      action_name: c.action_name,
      action_params: c.action_params,
      before_label: c.before_label,
      after_label: c.after_label,
      checks: c.checks,
      status: "open",
    }));
    await caller.client.from("buddy_proposals" as any).insert(rows as any);
  }

  return json(
    { proposals: candidates.length, message: `Created ${candidates.length} proposal(s)` },
    200,
    corsHeaders(req),
  );
}

export const Route = createFileRoute("/api/public/buddy-propose")({
  server: {
    handlers: {
      POST: ({ request }) => handler(request),
      OPTIONS: ({ request }) => handler(request),
    },
  },
});
