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

import {
  RISK_SETTINGS_KEY,
  evaluateRisk,
  parseRiskRules,
  withManualRisks,
} from "@/data/riskRules";
import { runProposalAgent } from "@/lib/buddy/headless-agent.server";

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
    // Fall back to API-key auth or cron token so the engine can be triggered externally
    const apiAuth = await authenticateApiKey(req);
    const cronToken = req.headers.get("x-cron-token");
    const isCron = cronToken && cronToken === (process.env["CRON_SECRET"] ?? process.env["LOVABLE_CRON_SECRET"]);
    if (!apiAuth && !isCron) return json({ error: "Unauthorized" }, 401, corsHeaders(req));
    const admin = adminClient();
    // Resolve the tenant: cron passes tenant_id in body, API key uses its own
    let bodyTenantId: string | null = null;
    if (isCron) {
      try {
        const b = await req.clone().json();
        bodyTenantId = (b as any)?.tenant_id || null;
      } catch {}
    }
    let resolvedTenant = bodyTenantId || (apiAuth?.tenantId ?? "");
    const agentQuery = admin
      .from("app_settings")
      .select("tenant_id")
      .eq("key", AGENTS_KEY);
    if (resolvedTenant) agentQuery.eq("tenant_id", resolvedTenant);
    const { data: agentRow } = await agentQuery.maybeSingle();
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

  // Parse body for event-driven mode: specific project_ids and/or agent_filter
  let bodyData: Record<string, unknown> = {};
  try { bodyData = (await req.clone().json()) as Record<string, unknown>; } catch {}
  const eventProjectIds = Array.isArray(bodyData.project_ids) ? bodyData.project_ids as string[] : null;
  const agentFilter = typeof bodyData.agent_filter === "string" ? bodyData.agent_filter : null;

  // ?refresh=true clears existing open proposals before creating new ones
  const url = new URL(req.url);
  if (url.searchParams.get("refresh") === "true") {
    // Resolve all open proposals as superseded
    await c.rpc("resolve_proposals_by_action" as any, {
      p_tenant_id: caller.tenantId,
      p_status: "superseded",
    }).then(() => {}, () => {});
    // Backward-compat
    void c.from("buddy_proposals" as any)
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
  const enabledAgents = agents.filter((a) => {
    if (!a.enabled || !a.auto_propose) return false;
    if (agentFilter && a.slug !== agentFilter) return false;
    return true;
  });
  if (enabledAgents.length === 0) {
    return json({ proposals: 0, message: "No enabled agents" }, 200, corsHeaders(req));
  }

  let projectQuery = c.from("projects")
    .select("id, merchant_name, project_state, current_owner_team, expected_go_live_date, expected_go_live_is_manual, updated_at, assigned_owner, arr, pending_acceptance, project_notes")
    .eq("tenant_id", caller.tenantId)
    .eq("archived", false);
  if (eventProjectIds) {
    projectQuery = projectQuery.in("id", eventProjectIds);
  } else {
    projectQuery = projectQuery.neq("project_state", "live").limit(2000);
  }

  const [{ data: projectRows }, riskRaw, teamNames, nextTeamMap, lastActivity, teamMembers] = await Promise.all([
    projectQuery,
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
    .from("proposals_v" as any)
    .select("project_id, action_name, agent_name")
    .eq("tenant_id", caller.tenantId)
    .eq("status", "open");
  const existingKeys = new Set(
    ((existingRows || []) as any[]).map((r: any) => `${r.agent_name}:${r.project_id}:${r.action_name}`),
  );

  // ── Phase 1: Cheap filter — flag projects that might need attention ──
  const nowDate = new Date(now);
  type FlaggedInfo = {
    project: any;
    checklist: any[];
    riskVerdict: any;
    daysSinceActivity: number;
    daysToGoLive: number | null;
    teamDone: boolean;
    lastAct: string | null;
  };
  const flaggedProjects = new Map<string, FlaggedInfo>();

  for (const p of projects) {
    const checklist = checklists.get(p.id) || [];
    const teamItems = checklist.filter((i) => i.ownerTeam === (p.current_owner_team || "").toLowerCase());
    const teamDone = teamItems.length > 0 && teamItems.every((i) => i.completed);
    const lastAct = lastActivity.get(p.id) || null;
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

    // In event-driven mode, skip the cheap filter — analyze all requested projects
    const needsAttention = eventProjectIds
      ? true
      : riskVerdict.level === "high" ||
        daysSinceActivity >= 3 ||
        !p.assigned_owner ||
        teamDone ||
        (daysToGoLive !== null && daysToGoLive <= 7) ||
        p.project_state === "blocked" ||
        p.project_state === "not_started" ||
        !p.expected_go_live_date;

    if (needsAttention) {
      flaggedProjects.set(p.id, { project: p, checklist, riskVerdict, daysSinceActivity, daysToGoLive, teamDone, lastAct });
    }

    // (switch/case removed — LLM reasoning handles all trigger logic below)
  }

  // ── Phase 2: Filter projects per agent trigger ──
  const flaggedIds = [...flaggedProjects.keys()];

  // Load recently dismissed proposals for feedback
  const { data: dismissedRows } = await c.from("proposals_v" as any)
    .select("project_id, action_name, title, resolved_at, execution_result")
    .eq("tenant_id", caller.tenantId)
    .eq("status", "dismissed")
    .order("resolved_at", { ascending: false })
    .limit(100);

  const candidates: ProposalCandidate[] = [];
  const BATCH_SIZE = 25;

  for (const agent of enabledAgents) {
    // Filter to projects relevant to this agent's triggers
    const relevantIds = flaggedIds.filter((pid) => {
      const hasExisting = agent.allowed_actions.some((a: string) =>
        existingKeys.has(`${agent.slug}:${pid}:${a}`),
      );
      if (hasExisting) return false;

      const f = flaggedProjects.get(pid)!;
      for (const trigger of agent.triggers) {
        switch (trigger.type) {
          case "checklist_complete":
            if (f.teamDone && nextTeamMap[f.project.current_owner_team]) return true;
            break;
          case "risk_detected":
            if (f.riskVerdict.level === "high") return true;
            break;
          case "go_live_approaching": {
            const days = Number(trigger.config.days) || 7;
            if (f.daysToGoLive !== null && f.daysToGoLive <= days) return true;
            break;
          }
          case "no_activity": {
            const days = Number(trigger.config.days) || 3;
            if (f.daysSinceActivity >= days && f.project.project_state !== "on_hold") return true;
            break;
          }
          case "field_missing":
            if (!f.project.assigned_owner || !f.project.expected_go_live_date) return true;
            break;
          case "state_change": {
            const states = (trigger.config.states as string[]) || [];
            if (f.project.project_state && states.includes(f.project.project_state)) return true;
            break;
          }
        }
      }
      return false;
    });

    if (relevantIds.length === 0) continue;

    // Build dismissed context for this agent
    const agentDismissed = ((dismissedRows || []) as any[])
      .filter((r: any) => agent.allowed_actions.includes(r.action_name))
      .map((r: any) => {
        const reason = (r.execution_result as any)?.dismiss_reason || (r.execution_result as any)?.review_note || "";
        return `- ${r.project_id}: "${r.title}" (${r.action_name}) dismissed ${r.resolved_at || ""}${reason ? ` — reason: ${reason}` : ""}`;
      });
    const dismissedContext = agentDismissed.length > 0
      ? `RECENTLY DISMISSED (do not repeat unless circumstances changed):\n${agentDismissed.join("\n")}`
      : "";

    // ── Phase 3: Headless agent gathers its own context via read tools ──
    for (let i = 0; i < relevantIds.length; i += BATCH_SIZE) {
      const batch = relevantIds.slice(i, i + BATCH_SIZE);
      try {
        const proposals = await runProposalAgent(
          caller,
          {
            slug: agent.slug,
            name: agent.name,
            instructions: agent.instructions || "",
            allowedActions: agent.allowed_actions,
          },
          batch,
          dismissedContext,
        );

        for (const rp of proposals) {
          if (!agent.allowed_actions.includes(rp.actionName)) continue;
          candidates.push({
            agent_name: agent.slug,
            project_id: rp.projectId,
            title: rp.title,
            detail: rp.detail,
            action_name: rp.actionName,
            action_params: rp.actionParams,
            before_label: rp.beforeLabel,
            after_label: rp.afterLabel,
            checks: [],
          });
        }
      } catch (err) {
        console.error(`Agent ${agent.slug} headless run failed for batch:`, err);
      }
    }
  }

  // Insert proposals
  if (candidates.length > 0) {
    // Primary store: chat_messages with full proposal metadata
    const SYSTEM_UUID = "00000000-0000-0000-0000-000000000000";
    const chatRows = candidates.map((c) => ({
      user_id: SYSTEM_UUID,
      conversation_id: crypto.randomUUID(),
      role: "assistant",
      content: `**${c.title}**\n${c.detail || ""}\n\nAction: ${c.action_name} on project ${c.project_id}\nBefore: ${c.before_label} → After: ${c.after_label}`,
      tenant_id: caller.tenantId,
      metadata: {
        agent: c.agent_name,
        headless: true,
        proposal: true,
        status: "open",
        title: c.title,
        detail: c.detail || null,
        action_name: c.action_name,
        action_params: {
          ...c.action_params,
          ...(c.actions ? { _actions: c.actions } : {}),
        },
        project_id: c.project_id,
        before_label: c.before_label,
        after_label: c.after_label,
        checks: c.checks,
      },
    }));
    await caller.client.from("chat_messages").insert(chatRows as any);

    // Backward-compat: buddy_proposals (reads still query this table)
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
    void caller.client.from("buddy_proposals" as any).insert(rows as any);

    // Notify project owners about new proposals
    const projectLookup = new Map(projects.map((p: any) => [p.id, p]));
    const notifRows = candidates.map((c) => {
      const proj = projectLookup.get(c.project_id);
      const ownerId = proj?.assigned_owner;
      if (!ownerId) return null;
      return {
        user_id: ownerId,
        type: "agent_proposal",
        title: `Agent suggestion: ${c.title}`,
        body: c.detail || `${c.agent_name} agent recommends a change on ${proj.merchant_name}`,
        actor_name: `${c.agent_name} agent`,
        project_id: c.project_id,
        project_name: proj.merchant_name,
        tenant_id: caller.tenantId,
      };
    }).filter(Boolean);
    if (notifRows.length > 0) {
      void caller.client.from("notifications").insert(notifRows as any);
    }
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

  // Compute hit rate per agent (last 7 days) and alert admins if below 30%
  const hitRates: Record<string, { approved: number; dismissed: number; rate: number }> = {};
  const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: recentResolved } = await caller.client
    .from("proposals_v" as any)
    .select("agent_name, status")
    .eq("tenant_id", caller.tenantId)
    .in("status", ["applied", "dismissed"])
    .gte("resolved_at", sevenDaysAgo);

  for (const r of (recentResolved || []) as any[]) {
    if (!hitRates[r.agent_name]) hitRates[r.agent_name] = { approved: 0, dismissed: 0, rate: 0 };
    if (r.status === "applied") hitRates[r.agent_name].approved++;
    else hitRates[r.agent_name].dismissed++;
  }
  const lowHitAgents: string[] = [];
  for (const [slug, stats] of Object.entries(hitRates)) {
    const total = stats.approved + stats.dismissed;
    stats.rate = total > 0 ? Math.round((stats.approved / total) * 100) : 0;
    if (total >= 5 && stats.rate < 30) lowHitAgents.push(slug);
  }

  // Alert admins about underperforming agents
  if (lowHitAgents.length > 0) {
    const { data: admins } = await caller.client
      .from("user_roles" as any)
      .select("user_id")
      .eq("tenant_id", caller.tenantId)
      .eq("role", "admin");
    if (admins && admins.length > 0) {
      const alertRows = (admins as any[]).flatMap((a: any) =>
        lowHitAgents.map((slug) => ({
          user_id: a.user_id,
          type: "agent_low_hit_rate",
          title: `Agent "${slug}" has a low approval rate`,
          body: `Only ${hitRates[slug].rate}% of proposals were approved this week (${hitRates[slug].approved}/${hitRates[slug].approved + hitRates[slug].dismissed}). Consider tuning or disabling it.`,
          actor_name: "System",
          tenant_id: caller.tenantId,
        })),
      );
      void caller.client.from("notifications").insert(alertRows);
    }
  }

  return json(
    {
      proposals: candidates.length,
      message: `Created ${candidates.length} proposal(s)`,
      hit_rates: hitRates,
    },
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
