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
import {
  reasonAboutProjects,
  type ProjectContext,
  type DismissedProposal,
} from "@/lib/buddy/agent-reason.server";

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
      .select("id, merchant_name, project_state, current_owner_team, expected_go_live_date, expected_go_live_is_manual, updated_at, assigned_owner, arr, pending_acceptance, project_notes")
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

    const needsAttention =
      riskVerdict.level === "high" ||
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

  // ── Phase 2: Load enrichment data for flagged projects ──
  const flaggedIds = [...flaggedProjects.keys()];
  type JiraSummary = { project_id: string; jira_key: string; summary: string; status: string; priority: string; assignee_name: string | null };
  type MeetingRow = { project_id: string; title: string; scheduled_at: string; status: string; transcript: string | null };
  type PortalComment = { project_id: string; author_name: string; content: string; created_at: string };
  type PortalVisitRow = { project_id: string; visited_at: string };
  type ChecklistCommentRow = { checklist_item_id: string; user_name: string; comment: string; created_at: string };
  type TaskRow = { project_id: string; title: string; status: string; priority: string; due_date: string | null; assigned_to: string | null };
  type FormResponseRow = { project_id: string; value: string | null; field_id: string };
  type ActivityRow = { entity_id: string; user_name: string | null; action_type: string; category: string; description: string; created_at: string };

  let jiraRows: JiraSummary[] = [];
  let meetingRows: MeetingRow[] = [];
  let portalCommentRows: PortalComment[] = [];
  let portalVisitRows: PortalVisitRow[] = [];
  let checklistCommentRows: (ChecklistCommentRow & { project_id: string })[] = [];
  let taskRows: TaskRow[] = [];
  let formResponseRows: FormResponseRow[] = [];
  let formFieldMap = new Map<string, string>();
  let activityRows: ActivityRow[] = [];

  if (flaggedIds.length > 0) {
    const [jiraRes, meetingRes, portalCommentRes, portalVisitRes, checklistCommentRes, taskRes, formRes, activityRes] = await Promise.all([
      c.from("project_jira_tickets")
        .select("project_id, jira_key, summary, status, priority, assignee_name")
        .eq("tenant_id", caller.tenantId)
        .in("project_id", flaggedIds)
        .limit(500),
      c.from("checklist_meetings")
        .select("project_id, title, scheduled_at, status, transcript")
        .eq("tenant_id", caller.tenantId)
        .in("project_id", flaggedIds)
        .order("scheduled_at", { ascending: false })
        .limit(500),
      c.from("project_comment_logs")
        .select("project_id, author_name, content, created_at")
        .eq("tenant_id", caller.tenantId)
        .in("project_id", flaggedIds)
        .order("created_at", { ascending: false })
        .limit(500),
      c.from("merchant_portal_visits")
        .select("project_id, visited_at")
        .eq("tenant_id", caller.tenantId)
        .in("project_id", flaggedIds)
        .order("visited_at", { ascending: false })
        .limit(1000),
      c.from("checklist_comments")
        .select("checklist_item_id, user_name, comment, created_at, checklist_items!inner(project_id)")
        .eq("tenant_id", caller.tenantId)
        .order("created_at", { ascending: false })
        .limit(500),
      c.from("checklist_tasks")
        .select("project_id, title, status, priority, due_date, assigned_to")
        .eq("tenant_id", caller.tenantId)
        .in("project_id", flaggedIds)
        .in("status", ["open", "in_progress", "blocked"])
        .limit(500),
      c.from("checklist_form_responses")
        .select("project_id, field_id, value")
        .eq("tenant_id", caller.tenantId)
        .in("project_id", flaggedIds)
        .limit(1000),
      c.from("activity_logs")
        .select("entity_id, user_name, action_type, category, description, created_at")
        .eq("tenant_id", caller.tenantId)
        .eq("entity_type", "project")
        .in("entity_id", flaggedIds)
        .order("created_at", { ascending: false })
        .limit(500),
    ]);
    jiraRows = (jiraRes.data || []) as JiraSummary[];
    meetingRows = (meetingRes.data || []) as MeetingRow[];
    portalCommentRows = (portalCommentRes.data || []) as PortalComment[];
    portalVisitRows = (portalVisitRes.data || []) as PortalVisitRow[];
    // Flatten checklist comments — project_id comes from the joined checklist_items
    checklistCommentRows = ((checklistCommentRes.data || []) as any[])
      .map((r: any) => ({
        checklist_item_id: r.checklist_item_id,
        user_name: r.user_name,
        comment: r.comment,
        created_at: r.created_at,
        project_id: r.checklist_items?.project_id || "",
      }))
      .filter((r) => flaggedIds.includes(r.project_id));
    taskRows = (taskRes.data || []) as TaskRow[];
    formResponseRows = (formRes.data || []) as FormResponseRow[];
    activityRows = (activityRes.data || []) as ActivityRow[];

    // Load form field labels so we can show question text, not just field IDs
    const fieldIds = [...new Set(formResponseRows.map((r) => r.field_id))];
    if (fieldIds.length > 0) {
      const { data: fields } = await c.from("checklist_form_fields")
        .select("id, question")
        .in("id", fieldIds)
        .limit(500);
      for (const f of (fields || []) as { id: string; question: string }[]) {
        formFieldMap.set(f.id, f.question);
      }
    }
  }

  // Index enrichment data by project
  const jiraByProject = new Map<string, JiraSummary[]>();
  for (const r of jiraRows) {
    const list = jiraByProject.get(r.project_id) || [];
    list.push(r);
    jiraByProject.set(r.project_id, list);
  }
  const meetingsByProject = new Map<string, MeetingRow[]>();
  for (const r of meetingRows) {
    const list = meetingsByProject.get(r.project_id) || [];
    list.push(r);
    meetingsByProject.set(r.project_id, list);
  }
  const portalCommentsByProject = new Map<string, PortalComment[]>();
  for (const r of portalCommentRows) {
    const list = portalCommentsByProject.get(r.project_id) || [];
    list.push(r);
    portalCommentsByProject.set(r.project_id, list);
  }
  const portalVisitsByProject = new Map<string, PortalVisitRow[]>();
  for (const r of portalVisitRows) {
    const list = portalVisitsByProject.get(r.project_id) || [];
    list.push(r);
    portalVisitsByProject.set(r.project_id, list);
  }
  const checklistCommentsByProject = new Map<string, typeof checklistCommentRows>();
  for (const r of checklistCommentRows) {
    const list = checklistCommentsByProject.get(r.project_id) || [];
    list.push(r);
    checklistCommentsByProject.set(r.project_id, list);
  }
  const tasksByProject = new Map<string, TaskRow[]>();
  for (const r of taskRows) {
    const list = tasksByProject.get(r.project_id) || [];
    list.push(r);
    tasksByProject.set(r.project_id, list);
  }
  const formByProject = new Map<string, { question: string; answer: string }[]>();
  for (const r of formResponseRows) {
    if (!r.value) continue;
    const question = formFieldMap.get(r.field_id) || "Unknown field";
    const list = formByProject.get(r.project_id) || [];
    list.push({ question, answer: r.value });
    formByProject.set(r.project_id, list);
  }
  const activityByProject = new Map<string, ActivityRow[]>();
  for (const r of activityRows) {
    const list = activityByProject.get(r.entity_id) || [];
    list.push(r);
    activityByProject.set(r.entity_id, list);
  }

  // ── Phase 3: Build ProjectContext for LLM ──
  const projectContexts: ProjectContext[] = [];
  for (const [pid, { project: p, checklist, riskVerdict, daysSinceActivity, daysToGoLive, teamDone, lastAct }] of flaggedProjects) {
    const teamItems = checklist.filter((i: any) => i.ownerTeam === (p.current_owner_team || "").toLowerCase());
    const overdue = checklist.filter((i: any) => !i.completed && i.dueDate && i.dueDate < today);
    const ownerProfile = teamMembers.find((m) => m.id === p.assigned_owner);
    const nextTeam = nextTeamMap[p.current_owner_team] || null;
    const suggested = pickLeastLoadedMember(teamMembers, p.current_owner_team || "", ownerProjectCounts);

    const jira = (jiraByProject.get(pid) || []).map((t) => ({
      key: t.jira_key,
      summary: t.summary || "",
      status: t.status || "Unknown",
      priority: t.priority || "Medium",
      assignee: t.assignee_name || null,
    }));

    const meetings = (meetingsByProject.get(pid) || []).map((m) => ({
      title: m.title || "Meeting",
      scheduledAt: m.scheduled_at ? new Date(m.scheduled_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "",
      status: m.status || "scheduled",
      hasTranscript: !!m.transcript,
    }));

    const pComments = portalCommentsByProject.get(pid) || [];
    const pVisits = portalVisitsByProject.get(pid) || [];
    const portal = (pComments.length > 0 || pVisits.length > 0) ? {
      recentComments: pComments.slice(0, 5).map((c2) => ({
        author: c2.author_name,
        content: c2.content,
        date: new Date(c2.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
      })),
      lastVisitAt: pVisits.length > 0
        ? new Date(pVisits[0].visited_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
        : null,
      visitCount: pVisits.length,
    } : null;

    projectContexts.push({
      id: p.id,
      name: p.merchant_name,
      state: STATE_LABELS[p.project_state as keyof typeof STATE_LABELS] || p.project_state || "unknown",
      team: p.current_owner_team || "",
      teamLabel: teamNames[p.current_owner_team] || p.current_owner_team || "Unknown",
      ownerName: ownerProfile?.name || null,
      ownerId: p.assigned_owner || null,
      arr: p.arr || 0,
      expectedGoLive: p.expected_go_live_date || null,
      daysToGoLive,
      daysSinceActivity,
      lastActivityDate: lastAct || null,
      checklistTotal: checklist.filter((i: any) => !i.isTask).length,
      checklistDone: checklist.filter((i: any) => !i.isTask && i.completed).length,
      teamChecklistTotal: teamItems.length,
      teamChecklistDone: teamItems.filter((i: any) => i.completed).length,
      overdueItems: overdue.length,
      riskLevel: riskVerdict.level,
      riskFindings: riskVerdict.findings.map((f: any) => f.detail || f.label || ""),
      nextTeam,
      nextTeamLabel: nextTeam ? (teamNames[nextTeam] || nextTeam) : null,
      suggestedOwnerId: suggested?.id || null,
      suggestedOwnerName: suggested?.name || null,
      jiraTickets: jira,
      meetings,
      portal,
      checklistComments: (checklistCommentsByProject.get(pid) || []).slice(0, 10).map((cc) => ({
        author: cc.user_name,
        comment: cc.comment,
        date: new Date(cc.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
      })),
      openTasks: (tasksByProject.get(pid) || []).map((t) => ({
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueDate: t.due_date,
      })),
      projectNotes: p.project_notes || null,
      formResponses: formByProject.get(pid) || [],
      recentActivity: (activityByProject.get(pid) || []).slice(0, 10).map((a) => ({
        who: a.user_name || "System",
        action: `${a.action_type}/${a.category}`,
        description: a.description,
        date: new Date(a.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
      })),
    });
  }

  // ── Load recently dismissed proposals for feedback ──
  const { data: dismissedRows } = await c.from("buddy_proposals" as any)
    .select("project_id, action_name, title, resolved_at, execution_result")
    .eq("tenant_id", caller.tenantId)
    .eq("status", "dismissed")
    .order("resolved_at", { ascending: false })
    .limit(100);
  const dismissed: DismissedProposal[] = ((dismissedRows || []) as any[]).map((r: any) => ({
    projectId: r.project_id,
    actionName: r.action_name,
    title: r.title,
    dismissedAt: r.resolved_at || "",
    reason: (r.execution_result as any)?.dismiss_reason || (r.execution_result as any)?.review_note || undefined,
  }));

  // ── Phase 4: LLM reasoning per agent ──
  const candidates: ProposalCandidate[] = [];
  const BATCH_SIZE = 25;

  for (const agent of enabledAgents) {
    const agentDismissed = dismissed.filter((d) =>
      agent.allowed_actions.includes(d.actionName),
    );

    // Filter to projects relevant to this agent's triggers
    const relevantContexts = projectContexts.filter((ctx) => {
      const hasExisting = agent.allowed_actions.some((a) =>
        existingKeys.has(`${agent.slug}:${ctx.id}:${a}`),
      );
      if (hasExisting) return false;

      for (const trigger of agent.triggers) {
        switch (trigger.type) {
          case "checklist_complete": {
            const f = flaggedProjects.get(ctx.id);
            if (f?.teamDone && ctx.nextTeam) return true;
            break;
          }
          case "risk_detected":
            if (ctx.riskLevel === "high") return true;
            break;
          case "go_live_approaching": {
            const days = Number(trigger.config.days) || 7;
            if (ctx.daysToGoLive !== null && ctx.daysToGoLive <= days) return true;
            break;
          }
          case "no_activity": {
            const days = Number(trigger.config.days) || 3;
            if (ctx.daysSinceActivity >= days && ctx.state !== "On hold") return true;
            break;
          }
          case "field_missing":
            if (!ctx.ownerId || !ctx.expectedGoLive) return true;
            break;
          case "state_change": {
            const states = (trigger.config.states as string[]) || [];
            const rawState = flaggedProjects.get(ctx.id)?.project?.project_state;
            if (rawState && states.includes(rawState)) return true;
            break;
          }
        }
      }
      return false;
    });

    if (relevantContexts.length === 0) continue;

    for (let i = 0; i < relevantContexts.length; i += BATCH_SIZE) {
      const batch = relevantContexts.slice(i, i + BATCH_SIZE);
      try {
        const proposals = await reasonAboutProjects(
          {
            slug: agent.slug,
            name: agent.name,
            instructions: agent.instructions || "",
            allowedActions: agent.allowed_actions,
          },
          batch,
          agentDismissed,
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
        console.error(`Agent ${agent.slug} reasoning failed for batch:`, err);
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

    // Mirror proposals to chat_messages for unification (P3 bridge)
    const chatRows = candidates.map((c) => ({
      user_id: "system",
      conversation_id: `agent:${c.agent_name}:${today}`,
      role: "assistant",
      content: `**${c.title}**\n${c.detail || ""}\n\nAction: ${c.action_name} on project ${c.project_id}\nBefore: ${c.before_label} → After: ${c.after_label}`,
      tenant_id: caller.tenantId,
      metadata: {
        agent: c.agent_name,
        headless: true,
        proposal: true,
        action_name: c.action_name,
        action_params: c.action_params,
        project_id: c.project_id,
      },
    }));
    void caller.client.from("chat_messages").insert(chatRows as any);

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
    .from("buddy_proposals" as any)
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
