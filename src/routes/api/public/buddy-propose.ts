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

interface ProposalAction {
  action_name: string;
  action_params: Record<string, unknown>;
  label?: string;
}

interface ProposalCandidate {
  agent_name: string;
  project_id: string;
  title: string;
  detail: string;
  action_name: string;
  action_params: Record<string, unknown>;
  actions?: ProposalAction[];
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
            const canNotifyNext = nextOwner && agent.allowed_actions.includes("send_notification");
            const completedCount = teamItems.length;
            candidates.push({
              agent_name: agent.slug,
              project_id: p.id,
              title: `Hand ${p.merchant_name} over to ${nextName}`,
              detail: nextOwner
                ? `${p.merchant_name} is ready to move on. All ${completedCount} ${currentTeamLabel} steps are done${overdue.length > 0 ? ` (though ${overdue.length} item${overdue.length === 1 ? " is" : "s are"} overdue)` : ""}. ${canNotifyNext ? `This will transfer to ${nextName}, assign ${nextOwner.name}, and notify them by email.` : `Suggesting ${nextOwner.name} from ${nextName} as the new owner.`}`
                : `${p.merchant_name} is ready to move on. All ${completedCount} ${currentTeamLabel} steps are done. The project will transfer to ${nextName}.`,
              action_name: "transfer_project",
              action_params: {
                project_id: p.id,
                to_team: nextTeam,
                next_owner_id: nextOwner?.id || null,
                next_owner_name: nextOwner?.name || null,
                changes: [
                  { field: "Team", before: currentTeamLabel, after: nextName },
                  ...(nextOwner ? [{ field: "Owner", before: p.assigned_owner ? "Current owner" : "Unassigned", after: nextOwner.name }] : []),
                ],
              },
              actions: canNotifyNext ? [
                {
                  action_name: "transfer_project",
                  action_params: {
                    project_id: p.id,
                    to_team: nextTeam,
                    next_owner_id: nextOwner.id,
                    next_owner_name: nextOwner.name,
                  },
                  label: `Transfer to ${nextName}`,
                },
                {
                  action_name: "send_notification",
                  action_params: {
                    project_id: p.id,
                    user_ids: [nextOwner.id],
                    title: `${p.merchant_name} has been handed over to you`,
                    body: `All ${completedCount} ${currentTeamLabel} checklist items are complete. Please review and pick up the project.`,
                    also_email: true,
                  },
                  label: `Notify ${nextOwner.name}`,
                },
              ] : undefined,
              before_label: currentTeamLabel,
              after_label: nextOwner ? `${nextName} · ${nextOwner.name}` : nextName,
              checks: [
                {
                  name: `${currentTeamLabel} checklist`,
                  status: "pass" as const,
                  detail: `All ${completedCount} items done`,
                },
                {
                  name: "Overdue items",
                  status: overdue.length === 0 ? "pass" as const : "fail" as const,
                  detail: overdue.length > 0 ? `${overdue.length} overdue` : "None",
                },
              ],
            });
            break;
          }

          case "risk_detected": {
            if (riskVerdict.level !== "high") break;
            const ownerProfile = teamMembers.find((m) => m.id === p.assigned_owner);
            const ownerName = ownerProfile?.name || null;
            const teamName = teamNames[p.current_owner_team] || p.current_owner_team || "Unknown";
            const findings = riskVerdict.findings;
            const findingNarrative = findings.map((f) => f.detail).join(". ");

            // If owner exists → notify them. Otherwise → suggest assigning one.
            if (ownerProfile && agent.allowed_actions.includes("send_notification")) {
              if (existingKeys.has(`${agent.slug}:${p.id}:send_notification`)) break;
              const goLiveNote = p.expected_go_live_date
                ? ` Go-live is ${new Date(p.expected_go_live_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}.`
                : "";
              const notifTitle = `${p.merchant_name} needs your attention — ${findings[0]?.label?.toLowerCase() || "risk detected"}`;
              const notifBody = `${findingNarrative}.${goLiveNote} Please review and take action.`;
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Notify ${ownerName} about ${p.merchant_name}`,
                detail: `${p.merchant_name} has ${findings.length} issue${findings.length === 1 ? "" : "s"}: ${findingNarrative}.${goLiveNote} This will send ${ownerName} a notification${ownerProfile ? " and email" : ""} asking them to review.`,
                action_name: "send_notification",
                action_params: {
                  project_id: p.id,
                  user_ids: [ownerProfile.id],
                  title: notifTitle,
                  body: notifBody,
                  also_email: true,
                  changes: findings.map((f) => ({
                    field: f.label,
                    before: "Open",
                    after: f.detail,
                  })),
                },
                before_label: `${findings.length} open issue${findings.length === 1 ? "" : "s"}`,
                after_label: `Notify ${ownerName}`,
                checks: findings.map((f) => ({
                  name: f.label,
                  status: "fail" as const,
                  detail: f.detail,
                })),
              });
            } else if (!p.assigned_owner && agent.allowed_actions.includes("assign_owner")) {
              if (existingKeys.has(`${agent.slug}:${p.id}:assign_owner`)) break;
              const suggested = pickLeastLoadedMember(teamMembers, p.current_owner_team || "", ownerProjectCounts);
              const suggestedName = suggested?.name || "a team member";
              const canNotify = suggested && agent.allowed_actions.includes("send_notification");
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: canNotify
                  ? `Assign ${p.merchant_name} to ${suggestedName} and notify them`
                  : `Assign ${p.merchant_name} to ${suggestedName} — high risk, no owner`,
                detail: `${p.merchant_name} has ${findings.length} issue${findings.length === 1 ? "" : "s"} (${findingNarrative}) but no owner to handle ${findings.length === 1 ? "it" : "them"}. ${canNotify ? `This will assign ${suggestedName} and send them a notification with the details.` : `Assigning to ${suggestedName} on the ${teamName} team.`}`,
                action_name: "assign_owner",
                action_params: {
                  project_id: p.id,
                  owner_id: suggested?.id || null,
                  owner_name: suggestedName,
                  changes: [
                    { field: "Owner", before: "Unassigned", after: suggestedName },
                    ...findings.map((f) => ({ field: f.label, before: "Open", after: f.detail })),
                  ],
                },
                actions: canNotify ? [
                  {
                    action_name: "assign_owner",
                    action_params: { project_id: p.id, owner_id: suggested.id, owner_name: suggested.name },
                    label: `Assign to ${suggestedName}`,
                  },
                  {
                    action_name: "send_notification",
                    action_params: {
                      project_id: p.id,
                      user_ids: [suggested.id],
                      title: `You've been assigned to ${p.merchant_name} — ${findings.length} issue${findings.length === 1 ? "" : "s"} need attention`,
                      body: `${findingNarrative}. Please review and take action.`,
                      also_email: true,
                    },
                    label: `Notify ${suggestedName}`,
                  },
                ] : undefined,
                before_label: "Unassigned · high risk",
                after_label: canNotify ? `${suggestedName} + notified` : suggestedName,
                checks: [
                  { name: "Owner", status: "fail" as const, detail: "No owner assigned" },
                  ...findings.map((f) => ({ name: f.label, status: "fail" as const, detail: f.detail })),
                ],
              });
            } else {
              if (existingKeys.has(`${agent.slug}:${p.id}:flag_risk`)) break;
              if (!agent.allowed_actions.includes("flag_risk")) break;
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Flag ${p.merchant_name} as high risk`,
                detail: `${p.merchant_name} has ${findings.length} issue${findings.length === 1 ? "" : "s"}: ${findingNarrative}. This will flag the project so it appears in the risk dashboard.`,
                action_name: "flag_risk",
                action_params: {
                  project_id: p.id,
                  reason: findings[0]?.detail || "High risk detected",
                  changes: findings.map((f) => ({ field: f.label, before: "Open", after: f.detail })),
                },
                before_label: "Not flagged",
                after_label: "Flagged as high risk",
                checks: findings.map((f) => ({ name: f.label, status: "fail" as const, detail: f.detail })),
              });
            }
            break;
          }

          case "go_live_approaching": {
            const withinDays = Number(trigger.config.days) || 7;
            if (daysToGoLive === null || daysToGoLive > withinDays) break;
            const incomplete = checklist.filter((i) => !i.completed && !i.isTask);
            const completed = checklist.filter((i) => i.completed);
            const ownerProfile = teamMembers.find((m) => m.id === p.assigned_owner);
            const ownerName = ownerProfile?.name || "Unassigned";
            const teamName = teamNames[p.current_owner_team] || p.current_owner_team || "Unknown";
            const goLiveDate = new Date(p.expected_go_live_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
            const readiness = checklist.length > 0 ? Math.round((completed.length / checklist.length) * 100) : 0;
            const isLate = daysToGoLive < 0;
            const daysLabel = isLate ? `${Math.abs(daysToGoLive)} day${Math.abs(daysToGoLive) === 1 ? "" : "s"} late` : `${daysToGoLive} day${daysToGoLive === 1 ? "" : "s"} away`;

            if (isLate && incomplete.length > 0) {
              // Go-live is MISSED — propose rescheduling
              if (existingKeys.has(`${agent.slug}:${p.id}:update_project_field`)) break;
              if (!agent.allowed_actions.includes("update_project_field")) break;
              const newDate = new Date(now + 14 * 86_400_000).toISOString().slice(0, 10);
              const newDateLabel = new Date(newDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Move ${p.merchant_name}'s go-live date`,
                detail: `${p.merchant_name}'s go-live was ${goLiveDate} but it's ${Math.abs(daysToGoLive)} days overdue with ${incomplete.length} item${incomplete.length === 1 ? "" : "s"} still open (${readiness}% complete). ${ownerName !== "Unassigned" ? `${ownerName} owns this.` : "No owner assigned."} Suggesting ${newDateLabel} to give the team time to close the remaining items.`,
                action_name: "update_project_field",
                action_params: {
                  project_id: p.id,
                  field: "expected_go_live_date",
                  value: newDate,
                  changes: [
                    { field: "Go-live date", before: `${goLiveDate} (${daysLabel})`, after: newDateLabel },
                    { field: "Readiness", before: `${readiness}%`, after: `${incomplete.length} items remaining` },
                  ],
                },
                before_label: `${goLiveDate} (${daysLabel})`,
                after_label: newDateLabel,
                checks: [
                  { name: "Go-live date", status: "fail" as const, detail: `Expected ${goLiveDate}, now ${daysLabel}` },
                  { name: "Readiness", status: readiness >= 70 ? "pending" as const : "fail" as const, detail: `${completed.length}/${checklist.length} items complete (${readiness}%)` },
                  ...(overdue.length > 0 ? [{ name: "Overdue items", status: "fail" as "fail", detail: `${overdue.length} item${overdue.length === 1 ? "" : "s"} past due` }] : []),
                ],
              });
            } else if (ownerProfile && agent.allowed_actions.includes("send_notification")) {
              // Go-live is coming up — notify the owner with readiness status
              if (existingKeys.has(`${agent.slug}:${p.id}:send_notification`)) break;
              const urgency = isLate ? "overdue" : daysToGoLive <= 2 ? "urgent" : "approaching";
              const notifTitle = isLate
                ? `${p.merchant_name}: go-live was ${goLiveDate}, now ${Math.abs(daysToGoLive)} days overdue`
                : `${p.merchant_name} goes live ${goLiveDate} — ${readiness}% ready`;
              const notifBody = incomplete.length > 0
                ? `${incomplete.length} checklist item${incomplete.length === 1 ? " is" : "s are"} still open. Please prioritise closing them before go-live.`
                : `All checklist items are complete. Ready to go live.`;
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Notify ${ownerName}: ${p.merchant_name} go-live ${isLate ? "overdue" : `in ${daysToGoLive}d`}`,
                detail: `${p.merchant_name}'s go-live is ${goLiveDate} (${daysLabel}). ${incomplete.length > 0 ? `${incomplete.length} checklist item${incomplete.length === 1 ? " is" : "s are"} still open and the project is ${readiness}% ready.` : `All items are done — ${readiness}% ready.`} This will notify ${ownerName} by notification and email to ${incomplete.length > 0 ? "close the remaining items" : "confirm go-live"}.`,
                action_name: "send_notification",
                action_params: {
                  project_id: p.id,
                  user_ids: [ownerProfile.id],
                  title: notifTitle,
                  body: notifBody,
                  also_email: true,
                  changes: [
                    { field: "Go-live", before: goLiveDate, after: daysLabel },
                    { field: "Readiness", before: `${readiness}%`, after: `${completed.length}/${checklist.length} done` },
                  ],
                },
                before_label: `${daysLabel}`,
                after_label: `Notify ${ownerName}`,
                checks: [
                  { name: "Readiness", status: readiness === 100 ? "pass" as const : readiness >= 70 ? "pending" as const : "fail" as const, detail: `${completed.length}/${checklist.length} items complete (${readiness}%)` },
                  { name: "Owner", status: p.assigned_owner ? "pass" as const : "fail" as const, detail: p.assigned_owner ? `${ownerName} (${teamName})` : "No owner assigned" },
                  ...(overdue.length > 0 ? [{ name: "Overdue items", status: "fail" as "fail", detail: `${overdue.length} item${overdue.length === 1 ? "" : "s"} past due` }] : []),
                ],
              });
            }
            break;
          }

          case "no_activity": {
            const threshold = Number(trigger.config.days) || 3;
            if (daysSinceActivity < threshold) break;
            const ownerProfile = teamMembers.find((m) => m.id === p.assigned_owner);
            const ownerName = ownerProfile?.name || "Unassigned";
            const ownerTeamName = teamNames[p.current_owner_team] || p.current_owner_team || "Unknown";
            const lastDate = lastAct ? new Date(lastAct).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null;
            const goLiveLabel = p.expected_go_live_date
              ? new Date(p.expected_go_live_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
              : null;
            const isStale = daysSinceActivity > 30;

            if (ownerProfile && agent.allowed_actions.includes("send_notification")) {
              // Notify the owner to follow up or escalate
              if (existingKeys.has(`${agent.slug}:${p.id}:send_notification`)) break;
              const notifTitle = isStale
                ? `${p.merchant_name} has had no activity for ${daysSinceActivity} days — please update or escalate`
                : `${p.merchant_name} needs a status update — ${daysSinceActivity} days since last activity`;
              const notifBody = `${lastDate ? `Last activity was ${lastDate}.` : "No recorded activity."} ${goLiveLabel ? `Go-live is ${goLiveLabel}.` : ""} Please check in and update the project status.`;
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: isStale
                  ? `Escalate ${p.merchant_name} to ${ownerName} — silent for ${daysSinceActivity} days`
                  : `Ask ${ownerName} for a status update on ${p.merchant_name}`,
                detail: `${p.merchant_name} hasn't had any activity for ${daysSinceActivity} days${lastDate ? ` (last update ${lastDate})` : ""}. ${ownerName} on the ${ownerTeamName} team owns this project.${goLiveLabel ? ` Go-live is ${goLiveLabel}${daysToGoLive !== null && daysToGoLive < 0 ? " (overdue)" : ""}.` : ""} This will send ${ownerName} a notification and email asking for a status update.`,
                action_name: "send_notification",
                action_params: {
                  project_id: p.id,
                  user_ids: [ownerProfile.id],
                  title: notifTitle,
                  body: notifBody,
                  also_email: true,
                  changes: [
                    { field: "Last activity", before: lastDate || "None", after: `${daysSinceActivity} days ago` },
                    { field: "Action", before: "No follow-up", after: `Notify ${ownerName}` },
                  ],
                },
                before_label: `${daysSinceActivity}d inactive`,
                after_label: `Notify ${ownerName}`,
                checks: [
                  { name: "Last activity", status: "fail" as const, detail: lastDate ? `${lastDate} (${daysSinceActivity}d ago)` : "No recorded activity" },
                  { name: "Owner", status: "pass" as const, detail: `${ownerName} (${ownerTeamName})` },
                  ...(goLiveLabel ? [{ name: "Go-live", status: (daysToGoLive !== null && daysToGoLive < 0 ? "fail" : "pending") as "fail" | "pending", detail: daysToGoLive !== null && daysToGoLive < 0 ? `${goLiveLabel} (overdue)` : goLiveLabel }] : []),
                ],
              });
            } else if (!p.assigned_owner && agent.allowed_actions.includes("assign_owner")) {
              // No owner — assign one so someone can follow up
              if (existingKeys.has(`${agent.slug}:${p.id}:assign_owner`)) break;
              const suggested = pickLeastLoadedMember(teamMembers, p.current_owner_team || "", ownerProjectCounts);
              const suggestedName = suggested?.name || "a team member";
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Give ${p.merchant_name} an owner — ${daysSinceActivity}d with no activity and no owner`,
                detail: `${p.merchant_name} has had no activity for ${daysSinceActivity} days and has no owner assigned. Nobody is accountable for following up. Suggesting ${suggestedName} from the ${ownerTeamName} team.`,
                action_name: "assign_owner",
                action_params: {
                  project_id: p.id,
                  owner_id: suggested?.id || null,
                  owner_name: suggestedName,
                  changes: [
                    { field: "Owner", before: "Unassigned", after: suggestedName },
                    { field: "Last activity", before: lastDate || "None", after: `${daysSinceActivity}d ago` },
                  ],
                },
                before_label: `No owner · ${daysSinceActivity}d inactive`,
                after_label: suggestedName,
                checks: [
                  { name: "Owner", status: "fail" as const, detail: "No owner — nobody is following up" },
                  { name: "Last activity", status: "fail" as const, detail: lastDate ? `${lastDate} (${daysSinceActivity}d ago)` : "No recorded activity" },
                ],
              });
            } else {
              // Fallback: add a comment
              if (existingKeys.has(`${agent.slug}:${p.id}:add_checklist_comment`)) break;
              if (!agent.allowed_actions.includes("add_checklist_comment")) break;
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Log a follow-up note on ${p.merchant_name}`,
                detail: `${p.merchant_name} has had no activity for ${daysSinceActivity} days. This will add a note to the project's checklist flagging that follow-up is needed.`,
                action_name: "add_checklist_comment",
                action_params: {
                  project_id: p.id,
                  comment: `No activity for ${daysSinceActivity} days. Follow-up needed.`,
                },
                before_label: `${daysSinceActivity}d inactive`,
                after_label: "Follow-up logged",
                checks: [
                  { name: "Last activity", status: "fail" as const, detail: lastDate ? `${lastDate} (${daysSinceActivity}d ago)` : "No recorded activity" },
                ],
              });
            }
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
            const stateLabel = STATE_LABELS[p.project_state] || p.project_state;
            const ownerProfile = teamMembers.find((m) => m.id === p.assigned_owner);
            const ownerName = ownerProfile?.name || "Unassigned";
            const teamName = teamNames[p.current_owner_team] || p.current_owner_team || "Unknown";
            const incomplete = checklist.filter((i) => !i.completed && !i.isTask);

            if (p.project_state === "blocked" && ownerProfile && agent.allowed_actions.includes("send_notification")) {
              // Blocked → notify the owner to unblock
              if (existingKeys.has(`${agent.slug}:${p.id}:send_notification`)) break;
              const goLiveNote = p.expected_go_live_date
                ? ` Go-live is ${new Date(p.expected_go_live_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}${daysToGoLive !== null && daysToGoLive < 0 ? " (overdue)" : ""}.`
                : "";
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Notify ${ownerName}: ${p.merchant_name} is blocked`,
                detail: `${p.merchant_name} is blocked and needs ${ownerName}'s attention.${goLiveNote} ${incomplete.length > 0 ? `${incomplete.length} checklist item${incomplete.length === 1 ? " is" : "s are"} still open.` : ""} This will send ${ownerName} a notification and email to resolve the blocker.`,
                action_name: "send_notification",
                action_params: {
                  project_id: p.id,
                  user_ids: [ownerProfile.id],
                  title: `${p.merchant_name} is blocked — please review and unblock`,
                  body: `The project is currently blocked.${goLiveNote} Please check what's holding it up and update the status.`,
                  also_email: true,
                  changes: [
                    { field: "State", before: stateLabel, after: `Notify ${ownerName}` },
                  ],
                },
                before_label: "Blocked",
                after_label: `Notify ${ownerName}`,
                checks: [
                  { name: "State", status: "fail" as const, detail: "Blocked" },
                  { name: "Owner", status: "pass" as const, detail: `${ownerName} (${teamName})` },
                  ...(incomplete.length > 0 ? [{ name: "Open items", status: "pending" as "pending", detail: `${incomplete.length} item${incomplete.length === 1 ? "" : "s"}` }] : []),
                ],
              });
            } else if (p.project_state === "on_hold" && agent.allowed_actions.includes("update_project_field")) {
              // On hold → propose resuming or archiving
              if (existingKeys.has(`${agent.slug}:${p.id}:update_project_field`)) break;
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Resume ${p.merchant_name} — currently on hold`,
                detail: `${p.merchant_name} has been on hold. ${ownerName !== "Unassigned" ? `${ownerName} owns this project.` : "No owner is assigned."} ${incomplete.length > 0 ? `${incomplete.length} checklist item${incomplete.length === 1 ? " is" : "s are"} waiting.` : ""} If the hold reason is resolved, moving it back to "In progress" will put it back on the team's radar.`,
                action_name: "update_project_field",
                action_params: {
                  project_id: p.id,
                  field: "project_state",
                  value: "in_progress",
                  changes: [
                    { field: "State", before: stateLabel, after: "In progress" },
                  ],
                },
                before_label: "On hold",
                after_label: "In progress",
                checks: [
                  { name: "State", status: "fail" as const, detail: "On hold" },
                  { name: "Owner", status: p.assigned_owner ? "pass" as const : "fail" as const, detail: p.assigned_owner ? `${ownerName} (${teamName})` : "No owner" },
                ],
              });
            } else if (p.project_state === "not_started" && !p.assigned_owner && agent.allowed_actions.includes("assign_owner")) {
              // Not started + no owner → assign an owner to get it moving
              if (existingKeys.has(`${agent.slug}:${p.id}:assign_owner`)) break;
              const suggested = pickLeastLoadedMember(teamMembers, p.current_owner_team || "", ownerProjectCounts);
              const suggestedName = suggested?.name || "a team member";
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Give ${p.merchant_name} an owner`,
                detail: `${p.merchant_name} hasn't started and has no owner. Nobody is driving it forward. ${suggested ? `${suggestedName} on the ${teamName} team has the lightest load right now.` : `No members found on the ${teamName} team.`}`,
                action_name: "assign_owner",
                action_params: {
                  project_id: p.id,
                  owner_id: suggested?.id || null,
                  owner_name: suggestedName,
                  changes: [
                    { field: "Owner", before: "No owner", after: suggestedName },
                  ],
                },
                before_label: "No owner",
                after_label: suggestedName,
                checks: [
                  { name: "Owner", status: "fail" as const, detail: "Nobody assigned" },
                  { name: "State", status: "pending" as const, detail: "Not started" },
                ],
              });
            } else if (p.project_state === "not_started" && ownerProfile && agent.allowed_actions.includes("send_notification")) {
              // Not started + has owner → nudge them to begin
              if (existingKeys.has(`${agent.slug}:${p.id}:send_notification`)) break;
              candidates.push({
                agent_name: agent.slug,
                project_id: p.id,
                title: `Nudge ${ownerName} to start ${p.merchant_name}`,
                detail: `${p.merchant_name} is assigned to ${ownerName} but hasn't started yet. ${incomplete.length > 0 ? `${incomplete.length} checklist item${incomplete.length === 1 ? " is" : "s are"} waiting.` : ""} This will send them a notification to kick things off.`,
                action_name: "send_notification",
                action_params: {
                  project_id: p.id,
                  user_ids: [ownerProfile.id],
                  title: `${p.merchant_name} is waiting to start — can you kick it off?`,
                  body: `This project is assigned to you but hasn't started yet. ${incomplete.length > 0 ? `There are ${incomplete.length} checklist items ready.` : ""} Please review and get it moving.`,
                  also_email: true,
                  changes: [
                    { field: "State", before: "Not started", after: `Notify ${ownerName}` },
                  ],
                },
                before_label: "Not started",
                after_label: `Notify ${ownerName}`,
                checks: [
                  { name: "State", status: "pending" as const, detail: "Not started" },
                  { name: "Owner", status: "pass" as const, detail: `${ownerName} (${teamName})` },
                ],
              });
            }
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
      action_params: {
        ...c.action_params,
        ...(c.actions ? { _actions: c.actions } : {}),
      },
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
