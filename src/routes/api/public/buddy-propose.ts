import { createFileRoute } from "@tanstack/react-router";
import {
  buddyCaller,
  corsHeaders,
  json,
  STATE_LABELS,
  todayIso,
  type BuddyCaller,
} from "@/lib/buddy/scope.server";
import { adminClient } from "@/lib/tenant-integrations.server";
import { authenticateApiKey } from "@/lib/api-keys.server";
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
  if (data) return (data as { value?: string }).value ?? null;

  // Tenant mismatch fallback: if no row found, try without tenant filter (single-tenant setups)
  const { data: fallback } = await adminClient()
    .from("app_settings")
    .select("value, tenant_id")
    .eq("key", key)
    .limit(1)
    .maybeSingle();
  return (fallback as { value?: string } | null)?.value ?? null;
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

interface TeamMember {
  id: string;
  name: string;
  team: string;
}

async function loadTeamMembers(caller: BuddyCaller): Promise<TeamMember[]> {
  const { data } = await caller.client
    .from("profiles")
    .select("id, name, team")
    .eq("tenant_id", caller.tenantId)
    .order("name");
  return (data || []) as TeamMember[];
}

function pickLeastLoadedMember(
  members: TeamMember[],
  team: string,
  projectCounts: Map<string, number>,
): TeamMember | null {
  const teamMembers = members.filter((m) => m.team === team);
  if (teamMembers.length === 0) return null;
  return teamMembers.reduce((best, m) => {
    const bestCount = projectCounts.get(best.id) || 0;
    const mCount = projectCounts.get(m.id) || 0;
    return mCount < bestCount ? m : best;
  });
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
  let caller = await buddyCaller(req);
  if (!caller) {
    // Fall back to API-key auth so the engine can be triggered externally
    const apiAuth = await authenticateApiKey(req);
    if (!apiAuth) return json({ error: "Unauthorized" }, 401, corsHeaders(req));
    const admin = adminClient();
    // Resolve the actual tenant that has agent configs — the API key's tenant_id
    // may not match the tenant where agents were saved via the UI
    let resolvedTenant = apiAuth.tenantId;
    const { data: agentRow } = await admin
      .from("app_settings")
      .select("tenant_id")
      .eq("key", AGENTS_KEY)
      .eq("tenant_id", apiAuth.tenantId)
      .maybeSingle();
    if (!agentRow) {
      const { data: fallbackRow } = await admin
        .from("app_settings")
        .select("tenant_id")
        .eq("key", AGENTS_KEY)
        .limit(1)
        .maybeSingle();
      if (fallbackRow) resolvedTenant = (fallbackRow as { tenant_id: string }).tenant_id;
    }
    caller = {
      client: admin,
      userId: "system",
      name: "System",
      email: "",
      tenantId: resolvedTenant,
      roles: ["admin"],
      canAct: true,
      portfolio: true,
      ownScopeOnly: false,
    };
  }
  if (!caller.canAct) return json({ error: "Not authorized to manage agents" }, 403, corsHeaders(req));

  const c = caller.client;
  const today = todayIso();
  const now = Date.now();

  // ?refresh=true clears existing open proposals before creating new ones
  const url = new URL(req.url);
  if (url.searchParams.get("refresh") === "true") {
    await c.from("buddy_proposals" as any)
      .delete()
      .eq("tenant_id", caller.tenantId)
      .eq("status", "open");
  }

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

  const [{ data: projectRows }, riskRaw, teamNames, nextTeamMap, lastActivity, teamMembers] = await Promise.all([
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
    loadTeamMembers(caller),
  ]);
  const projects = (projectRows || []) as any[];
  const ids = projects.map((p: any) => p.id);
  const riskRules = parseRiskRules(riskRaw);


  // Count projects per owner to find least-loaded members
  const ownerProjectCounts = new Map<string, number>();
  for (const p of projects) {
    if (p.assigned_owner) {
      ownerProjectCounts.set(p.assigned_owner, (ownerProjectCounts.get(p.assigned_owner) || 0) + 1);
    }
  }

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
            const nextOwner = pickLeastLoadedMember(teamMembers, nextTeam, ownerProjectCounts);
            const currentTeamLabel = teamNames[p.current_owner_team] || p.current_owner_team;
            const changes: { field: string; before: string; after: string }[] = [
              { field: "Team", before: currentTeamLabel, after: nextName },
            ];
            if (nextOwner) {
              changes.push({ field: "Owner", before: p.assigned_owner ? "Current owner" : "Unassigned", after: nextOwner.name });
            }
            candidates.push({
              agent_name: agent.slug,
              project_id: p.id,
              title: `Hand ${p.merchant_name} over to ${nextName}`,
              detail: nextOwner
                ? `The ${currentTeamLabel} team's checklist is complete. Suggesting ${nextOwner.name} from ${nextName} as the new owner.`
                : `The ${currentTeamLabel} team's checklist is complete.`,
              action_name: "transfer_project",
              action_params: {
                project_id: p.id,
                to_team: nextTeam,
                next_owner_id: nextOwner?.id || null,
                next_owner_name: nextOwner?.name || null,
                changes,
              },
              before_label: currentTeamLabel,
              after_label: nextOwner ? `${nextName} · ${nextOwner.name}` : nextName,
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
            if (existingKeys.has(`${agent.slug}:${p.id}:add_checklist_comment`)) break;
            if (!agent.allowed_actions.includes("add_checklist_comment")) break;
            const incomplete = checklist.filter((i) => !i.completed && !i.isTask);
            const completed = checklist.filter((i) => i.completed);
            const ownerProfile = teamMembers.find((m) => m.id === p.assigned_owner);
            const ownerName = ownerProfile?.name || "Unassigned";
            const teamName = teamNames[p.current_owner_team] || p.current_owner_team || "Unknown";
            const goLiveDate = new Date(p.expected_go_live_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
            const readiness = checklist.length > 0 ? Math.round((completed.length / checklist.length) * 100) : 0;
            const suggestion = incomplete.length > 0
              ? `Go-live is ${goLiveDate} (${daysToGoLive}d away) but ${incomplete.length} checklist item${incomplete.length === 1 ? " is" : "s are"} still open. ${ownerName} on the ${teamName} team should prioritise closing them.`
              : `Go-live is ${goLiveDate} (${daysToGoLive}d away) and the checklist is complete. Ready to go live.`;
            candidates.push({
              agent_name: agent.slug,
              project_id: p.id,
              title: `${p.merchant_name} goes live in ${daysToGoLive} day${daysToGoLive === 1 ? "" : "s"} — ${readiness}% ready`,
              detail: suggestion,
              action_name: "add_checklist_comment",
              action_params: {
                project_id: p.id,
                comment: `Go-live reminder: ${goLiveDate} is ${daysToGoLive} day${daysToGoLive === 1 ? "" : "s"} away. ${incomplete.length} item${incomplete.length === 1 ? "" : "s"} open.`,
                changes: [
                  { field: "Go-live", before: goLiveDate, after: `${daysToGoLive} day${daysToGoLive === 1 ? "" : "s"} away` },
                  { field: "Readiness", before: `${readiness}%`, after: `${completed.length}/${checklist.length} items done` },
                  { field: "Owner", before: ownerName, after: `${ownerName} (${teamName})` },
                ],
              },
              before_label: `${daysToGoLive}d to go-live`,
              after_label: `${readiness}% ready · ${ownerName}`,
              checks: [
                {
                  name: "Readiness",
                  status: readiness === 100 ? "pass" as const : readiness >= 70 ? "pending" as const : "fail" as const,
                  detail: `${completed.length}/${checklist.length} items complete (${readiness}%)`,
                },
                {
                  name: "Owner",
                  status: p.assigned_owner ? "pass" as const : "fail" as const,
                  detail: p.assigned_owner ? `${ownerName} (${teamName})` : "No owner assigned",
                },
                ...(overdue.length > 0 ? [{
                  name: "Overdue items",
                  status: "fail" as "fail",
                  detail: `${overdue.length} item${overdue.length === 1 ? "" : "s"} past due`,
                }] : []),
              ],
            });
            break;
          }

          case "no_activity": {
            const threshold = Number(trigger.config.days) || 3;
            if (daysSinceActivity < threshold) break;
            if (existingKeys.has(`${agent.slug}:${p.id}:add_checklist_comment`)) break;
            if (!agent.allowed_actions.includes("add_checklist_comment")) break;
            const ownerProfile = teamMembers.find((m) => m.id === p.assigned_owner);
            const ownerName = ownerProfile?.name || "Unassigned";
            const ownerTeamName = teamNames[p.current_owner_team] || p.current_owner_team || "Unknown";
            const lastDate = lastAct ? new Date(lastAct).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null;
            const goLiveLabel = p.expected_go_live_date
              ? new Date(p.expected_go_live_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
              : null;
            const isStale = daysSinceActivity > 30;
            const suggestion = isStale
              ? `Escalate to ${ownerName} — project has been silent for over a month.`
              : `Follow up with ${ownerName} on the ${ownerTeamName} team for a status update.`;
            candidates.push({
              agent_name: agent.slug,
              project_id: p.id,
              title: `Follow up on ${p.merchant_name} — ${daysSinceActivity}d inactive`,
              detail: suggestion,
              action_name: "add_checklist_comment",
              action_params: {
                project_id: p.id,
                comment: `No activity for ${daysSinceActivity} days. ${suggestion}`,
                changes: [
                  { field: "Last activity", before: lastDate || "No recorded activity", after: `${daysSinceActivity} days ago` },
                  { field: "Owner", before: ownerName, after: ownerName },
                  { field: "Status", before: "Inactive", after: isStale ? "Needs escalation" : "Needs follow-up" },
                ],
              },
              before_label: `${daysSinceActivity}d inactive`,
              after_label: isStale ? `Escalate · ${ownerName}` : `Follow up · ${ownerName}`,
              checks: [
                {
                  name: "Activity check",
                  status: "fail" as const,
                  detail: lastDate ? `No updates since ${lastDate}` : "No recorded activity",
                },
                {
                  name: "Owner",
                  status: p.assigned_owner ? "pass" as const : "fail" as const,
                  detail: p.assigned_owner ? `${ownerName} (${ownerTeamName})` : "No owner assigned",
                },
                ...(goLiveLabel ? [{
                  name: "Go-live",
                  status: (daysToGoLive !== null && daysToGoLive < 0 ? "fail" : "pending") as "fail" | "pending",
                  detail: daysToGoLive !== null && daysToGoLive < 0 ? `Missed: ${goLiveLabel}` : goLiveLabel,
                }] : []),
              ],
            });
            break;
          }

          case "field_missing": {
            if (!p.assigned_owner) {
              // Suggest a specific person from the project's team
              const projectTeam = p.current_owner_team || "";
              const suggested = pickLeastLoadedMember(teamMembers, projectTeam, ownerProjectCounts);
              const actionName = "assign_owner";
              if (existingKeys.has(`${agent.slug}:${p.id}:${actionName}`)) break;
              if (!agent.allowed_actions.includes(actionName)) break;
              const suggestedName = suggested?.name || "a team member";
              const suggestedLoad = suggested ? (ownerProjectCounts.get(suggested.id) || 0) : 0;
              const teamName = teamNames[projectTeam] || projectTeam;
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Assign ${p.merchant_name} to ${suggestedName}`,
                detail: suggested
                  ? `${suggestedName} is on the ${teamName} team with ${suggestedLoad} active project${suggestedLoad === 1 ? "" : "s"} — the least loaded on the team.`
                  : `No team members found on the ${teamName} team.`,
                action_name: actionName,
                action_params: {
                  project_id: p.id,
                  owner_id: suggested?.id || null,
                  owner_name: suggestedName,
                  team: projectTeam,
                  changes: [
                    { field: "Owner", before: "Unassigned", after: suggestedName },
                    { field: "Team", before: teamName, after: teamName },
                  ],
                },
                before_label: "Unassigned",
                after_label: suggestedName,
                checks: [
                  {
                    name: "Owner",
                    status: suggested ? "pass" as const : "fail" as const,
                    detail: suggested
                      ? `${suggestedName} (${suggestedLoad} project${suggestedLoad === 1 ? "" : "s"})`
                      : "No team members available",
                  },
                  {
                    name: "Team",
                    status: "pass" as const,
                    detail: teamName,
                  },
                ],
              });
            }
            if (!p.expected_go_live_date) {
              const actionName = "update_project_field";
              if (existingKeys.has(`${agent.slug}:${p.id}:${actionName}`)) break;
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Set a go-live date for ${p.merchant_name}`,
                detail: "No expected go-live date has been set for this project.",
                action_name: actionName,
                action_params: {
                  project_id: p.id,
                  field: "expected_go_live_date",
                  changes: [
                    { field: "Go-live date", before: "Not set", after: "Needs date" },
                  ],
                },
                before_label: "No date",
                after_label: "Set date",
                checks: [
                  {
                    name: "Go-live date",
                    status: "fail" as const,
                    detail: "Not set — project timeline is unknown",
                  },
                ],
              });
            }
            break;
          }

          case "state_change": {
            const states = (trigger.config.states as string[]) || [];
            if (states.length > 0 && !states.includes(p.project_state)) break;
            if (existingKeys.has(`${agent.slug}:${p.id}:update_project_field`)) break;
            if (!agent.allowed_actions.includes("update_project_field")) break;
            const stateLabel = STATE_LABELS[p.project_state] || p.project_state;
            const ownerProfile = teamMembers.find((m) => m.id === p.assigned_owner);
            const ownerName = ownerProfile?.name || "Unassigned";
            const teamName = teamNames[p.current_owner_team] || p.current_owner_team || "Unknown";
            const incomplete = checklist.filter((i) => !i.completed && !i.isTask);
            const suggestion = p.project_state === "not_started"
              ? `Project is still in "${stateLabel}". ${p.assigned_owner ? `Assigned to ${ownerName} (${teamName}).` : "No owner assigned yet."} ${incomplete.length > 0 ? `${incomplete.length} checklist items pending.` : "Checklist is empty."}`
              : p.project_state === "on_hold"
                ? `Project has been on hold. ${ownerName !== "Unassigned" ? `${ownerName} should review whether to resume or archive.` : "Consider assigning an owner to review."}`
                : p.project_state === "blocked"
                  ? `Project is blocked. ${ownerName !== "Unassigned" ? `${ownerName} needs to resolve the blocker.` : "Assign an owner to resolve."}`
                  : `Project is in "${stateLabel}" — review if next steps are needed.`;
            candidates.push({
              agent_name: agent.slug,
              project_id: p.id,
              title: `${p.merchant_name} is ${stateLabel.toLowerCase()} — needs attention`,
              detail: suggestion,
              action_name: "update_project_field",
              action_params: {
                project_id: p.id,
                changes: [
                  { field: "State", before: stateLabel, after: stateLabel },
                  { field: "Owner", before: ownerName, after: ownerName },
                  { field: "Open items", before: `${incomplete.length}`, after: `${incomplete.length} pending` },
                ],
              },
              before_label: stateLabel,
              after_label: `Review needed · ${ownerName}`,
              checks: [
                {
                  name: "State",
                  status: (p.project_state === "not_started" || p.project_state === "on_hold" || p.project_state === "blocked") ? "fail" as const : "pending" as const,
                  detail: stateLabel,
                },
                {
                  name: "Owner",
                  status: p.assigned_owner ? "pass" as const : "fail" as const,
                  detail: p.assigned_owner ? `${ownerName} (${teamName})` : "No owner",
                },
                ...(incomplete.length > 0 ? [{
                  name: "Checklist",
                  status: "pending" as "pending",
                  detail: `${incomplete.length} item${incomplete.length === 1 ? "" : "s"} open`,
                }] : []),
              ],
            });
            break;
          }
        }
      }
    }
  }

  // Append agent instructions to proposal detail when present
  const agentInstructions = new Map(enabledAgents.map((a) => [a.slug, a.instructions?.trim() || ""]));
  for (const c of candidates) {
    const instr = agentInstructions.get(c.agent_name);
    if (instr) c.detail = `${c.detail}\n\nAgent guidance: ${instr}`;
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

  // Log agent run to activity_logs
  const agentSummary = enabledAgents.map((a) => {
    const count = candidates.filter((c) => c.agent_name === a.slug).length;
    return `${a.name}: ${count}`;
  }).join(", ");
  void caller.client.from("activity_logs").insert({
    tenant_id: caller.tenantId,
    user_id: caller.userId === "system" ? null : caller.userId,
    action_type: "ai",
    category: "agent_run",
    description: `Agents scanned ${projects.length} projects, created ${candidates.length} proposal(s)`,
    metadata: {
      agents: enabledAgents.map((a) => a.slug),
      projects_scanned: projects.length,
      proposals_created: candidates.length,
      breakdown: agentSummary,
    },
  } as any);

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
