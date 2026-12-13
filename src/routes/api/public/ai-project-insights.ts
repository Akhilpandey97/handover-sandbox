import { createFileRoute } from "@tanstack/react-router";
import { getTenantBranding, tenantIdForProject } from "@/lib/tenant-branding.server";

// AI Project Insights Edge Function
import { isCronCaller, userCaller, unauthorized } from "@/lib/api-auth.server";
import { adminClient } from "@/lib/tenant-integrations.server";
import { aiText, aiStructured, BACKGROUND_MODEL } from "@/lib/ai-gateway.server";
import Anthropic from "@anthropic-ai/sdk";
import { corsHeaders } from "@/lib/api-cors";

// SERVICE-ROLE: converted — prefers user-scoped client, adminClient() fallback for cron callers only

/** The HTTP shape this route has always returned, from an SDK error. */
function aiError(e: unknown, cors: Record<string, string>): Response | null {
  const body = (error: string, status: number) =>
    new Response(JSON.stringify({ error }), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  if (e instanceof Anthropic.RateLimitError) return body("Rate limit exceeded.", 429);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    return body("AI credits exhausted.", 402);
  }
  return null;
}

async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders(req) });
  }

  // Cron or user caller — user-scoped client when a JWT is present, admin fallback for cron.
  const cron = await isCronCaller(req);
  const user = cron ? null : await userCaller(req);
  if (!cron && !user) return unauthorized(corsHeaders(req));

  try {
    const body = await req.json();
    const { project, projects, type } = body;

    // Movement report summarizer (Daily/Weekly): classify and 2-line summary per project
    if (type === "movement_summary" && Array.isArray(body.items)) {
      const items = body.items as Array<{
        id: string;
        merchantName: string;
        funnel: string;
        projectState: string;
        arr: string;
        egl: string;
        bucket?: "wins" | "updates" | "lowlights";
        entries: Array<{ ts: string; category: string; description: string }>;
      }>;
      const timeframe = body.timeframe || "weekly";
      const { orgName: insightsOrgName } = await getTenantBranding(body.tenant_id ?? null);

      const systemPrompt = `You are a project status analyst for ${insightsOrgName}. You receive recent project activity (internal notes, checklist updates, comments, state/stage changes) over the last ${timeframe === "daily" ? "24 hours" : "7 days"} for multiple merchants.

The bucket (wins/updates/lowlights) has ALREADY been deterministically classified for you — do NOT re-classify. Just echo back the provided bucket and write the 2-line prose summary.

For EACH merchant, produce:
1. "bucket": echo the bucket value provided in the input (do not change it).
2. "line1": ONE sentence describing the current state / what happened this period (project-context only — no names of who did what).
3. "line2": ONE sentence on what is next OR what is blocking (with ETA/owner if known).

Rules:
- Be specific and substantive. Mention actual things: APIs, sandbox, PG, UI customization, dashboards, etc. NEVER write generic phrases like "work is ongoing".
- Do NOT mention user names, "updated by", "commented by" — just the project context.
- If the bucket is "lowlights" and there is no activity, line1 should say "No activity recorded this period." and line2 should suggest a nudge or escalation.
- Keep each line under 160 characters.

Return ONLY a JSON object via the tool call.`;

      const userContent = items
        .map((it) => {
          const entriesTxt =
            (it.entries || [])
              .slice(0, 25)
              .map((e) => `- [${e.category}] ${e.description}`)
              .join("\n") || "- (no activity captured)";
          return `### ${it.merchantName} (id:${it.id}) [bucket:${it.bucket || "updates"}]
Funnel: ${it.funnel} | State: ${it.projectState} | ARR: ${it.arr} | EGL: ${it.egl}
Recent activity:
${entriesTxt}`;
        })
        .join("\n\n");

      let results: any[] = [];
      try {
        const out = await aiStructured<{ results?: any[] }>({
          system: systemPrompt,
          prompt: userContent,
          toolName: "submit_movement_summary",
          description: "Return per-project bucket and 2-line summary",
          schema: {
            type: "object",
            properties: {
              results: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    bucket: { type: "string", enum: ["wins", "updates", "lowlights"] },
                    line1: { type: "string" },
                    line2: { type: "string" },
                  },
                  required: ["id", "bucket", "line1", "line2"],
                  additionalProperties: false,
                },
              },
            },
            required: ["results"],
            additionalProperties: false,
          },
          maxTokens: 8000,
        });
        results = out?.results ?? [];
      } catch (e) {
        const res = aiError(e, corsHeaders(req));
        if (res) return res;
        throw e;
      }
      return new Response(JSON.stringify({ result: results }), {
        headers: { ...corsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Risk explanations. The rule engine has already decided high/low; the model
    // only writes prose, exactly as movement_summary does.
    if (type === "risk_explanation" && Array.isArray(body.items)) {
      const items = body.items as Array<{
        id: string;
        merchantName: string;
        projectState: string;
        funnel?: string;
        reasons: string[];
      }>;

      const systemPrompt = `You are an onboarding delivery analyst for a merchant integration team. Each merchant below has ALREADY been deterministically flagged as at risk by a rule engine, and the exact reasons are given to you. Do NOT re-assess whether the project is at risk, and do NOT invent reasons that are not listed.

For EACH merchant, produce:
1. "why": ONE sentence explaining, in plain business language, what the listed reasons mean for this merchant's go-live. Reference the concrete numbers you are given.
2. "recommendation": ONE sentence naming the single most useful next action, and who should take it. Be specific and practical — no generic advice like "monitor closely".`;

      const userContent = items
        .map(
          (it) =>
            `Merchant: ${it.merchantName}\nState: ${it.projectState}${it.funnel ? `\nStage: ${it.funnel}` : ""}\nRisk reasons:\n${it.reasons.map((r) => `- ${r}`).join("\n")}\nid: ${it.id}`,
        )
        .join("\n\n");

      // cron.ts calls jobs sequentially per tenant, so a hung gateway call would
      // stall the whole loop and risk the platform function timeout.
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45_000);
      let results: Array<{ id: string; why: string; recommendation: string }> = [];
      try {
        const out = await aiStructured<{
          results?: Array<{ id: string; why: string; recommendation: string }>;
        }>({
          system: systemPrompt,
          prompt: userContent,
          toolName: "submit_risk_explanations",
          description: "Return one explanation and recommendation per merchant",
          schema: {
            type: "object",
            properties: {
              results: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    why: { type: "string" },
                    recommendation: { type: "string" },
                  },
                  required: ["id", "why", "recommendation"],
                  additionalProperties: false,
                },
              },
            },
            required: ["results"],
            additionalProperties: false,
          },
          maxTokens: 8000,
          signal: controller.signal,
        });
        results = out?.results ?? [];
      } catch (e) {
        const res = aiError(e, corsHeaders(req));
        if (res) return res;
        throw e;
      } finally {
        clearTimeout(timeout);
      }
      // Match by id and drop anything unrecognised — the model occasionally
      // returns fewer items than asked, so index alignment would mis-attribute.
      const known = new Set(items.map((i) => i.id));
      results = results.filter((r) => r && known.has(r.id) && r.why && r.recommendation);

      return new Response(JSON.stringify({ result: results, model: BACKGROUND_MODEL }), {
        headers: { ...corsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Email context: generate summary, test cases, and go-live checklist context from email threads
    if (type === "email_context") {
      const { project_id, tenant_id, threads } = body;
      const { orgName: actionsOrgName } = await getTenantBranding(
        tenant_id ?? (project_id ? await tenantIdForProject(project_id) : null),
      );

      const supabase = user?.supabase ?? adminClient();

      // Fetch project details for context
      const { data: project } = await supabase
        .from("projects")
        .select("merchant_name, mid, platform, current_stage, project_notes")
        .eq("id", project_id)
        .single();

      const threadsSummary = (threads || [])
        .map(
          (t: any, i: number) =>
            `Thread ${i + 1}: "${t.subject}" | Date: ${t.threadDate?.split("T")[0] || "unknown"} | Messages: ${t.messageCount} | Participants: ${(t.participants || []).slice(0, 4).join(", ")} | Preview: ${t.snippet}`,
        )
        .join("\n");

      // Also pull cached Jira tickets for this project to enrich action items
      const { data: jiraRows } = await supabase
        .from("project_jira_tickets")
        .select(
          "jira_key, summary, status, status_category, priority, assignee_name, due_date, updated",
        )
        .eq("project_id", project_id)
        .order("updated", { ascending: false, nullsFirst: false })
        .limit(30);

      const openJira = (jiraRows || []).filter(
        (j: any) => (j.status_category || "").toLowerCase() !== "done",
      );
      const jiraSummary = openJira.length
        ? openJira
            .map(
              (j: any, i: number) =>
                `${i + 1}. [${j.jira_key}] ${j.summary || ""} | Status: ${j.status || "?"} | Priority: ${j.priority || "?"} | Assignee: ${j.assignee_name || "Unassigned"}${j.due_date ? ` | Due: ${j.due_date}` : ""}`,
            )
            .join("\n")
        : "No open Jira tickets.";

      const systemPrompt = `You are a technical project management AI working for ${actionsOrgName}. Given email threads and Jira tickets for a merchant integration project, extract concrete pending ACTION ITEMS that the team or merchant must complete to move the project forward.

Return ONLY valid JSON in this exact format:
{
  "summary": "2-3 sentence summary of where the project stands based on emails + Jira",
  "action_items": [
    {
      "title": "Short imperative action (e.g. 'Share production API keys')",
      "description": "1-2 sentence detail explaining what needs to be done and why",
      "owner": "GoKwik" | "Merchant" | "Unknown",   // fixed tokens; the UI renders the tenant's own label for these
      "priority": "high" | "medium" | "low",
      "source": "email" | "jira" | "both",
      "reference": "Optional: Jira key or short email subject this came from"
    }
  ],
  "test_cases": [{"title": "Test case title", "description": "What to test and expected outcome"}],
  "checklist_context": "Go-live readiness insights — what is pending, what has been confirmed, any blockers"
}

Rules:
- Only include items that are still PENDING (not already done/resolved).
- De-duplicate similar items across emails and Jira.
- Prefer concrete, verb-led actions over vague observations.
- If nothing is pending, return an empty action_items array.`;

      const userContent = `Project: ${project?.merchant_name || "Unknown"} (MID: ${project?.mid || "N/A"})
Platform: ${project?.platform || "N/A"} | Stage: ${project?.current_stage || "N/A"}

Email threads (${(threads || []).length} total):
${threadsSummary || "No threads available."}

Open Jira tickets (${openJira.length} of ${(jiraRows || []).length} total):
${jiraSummary}`;

      let content: string;
      try {
        content =
          (await aiText({
            system: systemPrompt,
            prompt: userContent,
            maxTokens: 1500,
            json: true,
          })) || "{}";
      } catch (e) {
        const res = aiError(e, corsHeaders(req));
        if (res) return res;
        throw e;
      }
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      let parsed: any = { summary: "", test_cases: [], checklist_context: "", action_items: [] };
      try {
        parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : parsed;
      } catch {
        /* use defaults */
      }

      // Upsert into project_email_context (one row per project)
      await supabase.from("project_email_context").upsert(
        {
          project_id,
          tenant_id,
          summary: parsed.summary || "",
          test_cases: Array.isArray(parsed.test_cases) ? parsed.test_cases : [],
          checklist_context: parsed.checklist_context || "",
          action_items: Array.isArray(parsed.action_items) ? parsed.action_items : [],
          generated_at: new Date().toISOString(),
          email_count: (threads || []).length,
        },
        { onConflict: "project_id" },
      );

      return new Response(JSON.stringify({ result: parsed }), {
        headers: { ...corsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // AI-powered email field mapping
    if (type === "map_email_fields") {
      const { emailFields, projectFields } = body;

      let content: string;
      try {
        content =
          (await aiText({
            system: `You map email fields to project fields. Return ONLY a JSON object whose keys are the email field IDs (field_0, field_1, ...) and values are the best matching project field key from the provided list. Use "skip" only if truly no field matches. No prose, no markdown, no code fences.`,
            prompt: `EMAIL FIELDS:\n${emailFields}\n\nPROJECT FIELDS (key: label):\n${projectFields}\n\nExample output: {"field_0":"merchantName","field_1":"arr","field_2":"skip"}\n\nReturn the JSON now.`,
            json: true,
          })) || "{}";
      } catch (e) {
        const res = aiError(e, corsHeaders(req));
        if (res) return res;
        throw e;
      }
      let result: Record<string, string> = {};
      try {
        const parsed = JSON.parse(content);
        result = parsed && typeof parsed.mapping === "object" ? parsed.mapping : parsed;
      } catch {
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        result = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
      }

      console.log("map_email_fields result:", result);
      return new Response(JSON.stringify({ result }), {
        headers: { ...corsHeaders(req), "Content-Type": "application/json" },
      });
    }

    // Batch mode: generate next actions for multiple projects
    if (type === "next_actions" && projects) {
      const projectsSummary = projects
        .map((p: any) => {
          const completed = p.checklist?.filter((c: any) => c.completed).length || 0;
          const total = p.checklist?.length || 0;
          const pending =
            p.checklist
              ?.filter((c: any) => !c.completed)
              .map((c: any) => c.title)
              .slice(0, 3)
              .join(", ") || "None";
          return `- ${p.merchantName} (${p.currentStage}/${p.projectState || "not_started"}): ${completed}/${total} done. Next: ${pending}`;
        })
        .join("\n");

      let content: string;
      try {
        content =
          (await aiText({
            system: `You are a project management AI. For each project listed, provide exactly ONE critical next action and flag any blockers. Format as JSON array: [{"project":"name","action":"next action","priority":"high|medium|low","alert":"optional critical alert or empty string"}]. Only output the JSON array, nothing else.`,
            prompt: projectsSummary,
            maxTokens: 800,
            json: true,
          })) || "[]";
      } catch (e) {
        const res = aiError(e, corsHeaders(req));
        if (res) return res;
        throw e;
      }
      const jsonMatch = content.match(/\[[\s\S]*\]/);
      const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : [];

      return new Response(JSON.stringify({ result: parsed }), {
        headers: { ...corsHeaders(req), "Content-Type": "application/json" },
      });
    }

    let systemPrompt: string;
    if (type === "insights") {
      systemPrompt = `You are a project management AI analyst. Given a project's data, provide 3-4 concise, actionable insights about the project's health, risks, and recommendations. Be specific and data-driven. Keep each insight to 1-2 sentences. Format as bullet points. Note: "Kick Off Date" means the project start date.`;
    } else {
      systemPrompt = `You are a project management AI summarizer. Given a project's checklist and status data, provide a brief task summary: what's done, what's pending, blockers, and next priority action. Keep it concise (4-5 bullet points max). Note: "Kick Off Date" means the project start date.`;
    }

    const projectSummary = `
Project: ${project.merchantName} (MID: ${project.mid})
Stage: ${project.currentStage}
State: ${project.projectState || "not_started"}
ARR: ${(Math.abs(Number(project.arr) || 0) >= 100000 ? (Number(project.arr) || 0) / 1e7 : Number(project.arr) || 0).toFixed(2)} Cr
Platform: ${project.platform}
Start Date (Kick Off): ${project.dates?.kickOffDate || "N/A"}
Go Live: ${project.dates?.goLiveDate || project.dates?.expectedGoLiveDate || "Not set"}
Owner Team: ${project.currentOwnerTeam}
Pending With: ${project.currentResponsibility}
Assigned Owner: ${project.assignedOwnerName || "Unassigned"}
Checklist: ${project.checklist?.filter((c: any) => c.completed).length}/${project.checklist?.length || 0} completed
Pending Items: ${
      project.checklist
        ?.filter((c: any) => !c.completed)
        .map((c: any) => c.title)
        .join(", ") || "None"
    }
Transfer History: ${project.transferHistory?.length || 0} transfers
`;

    let content: string;
    try {
      content =
        (await aiText({
          system: systemPrompt,
          prompt: projectSummary,
          maxTokens: 500,
        })) || "Unable to generate insights.";
    } catch (e) {
      const res = aiError(e, corsHeaders(req));
      if (res) return res;
      throw e;
    }

    return new Response(JSON.stringify({ result: content }), {
      headers: { ...corsHeaders(req), "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders(req), "Content-Type": "application/json" },
    });
  }
}

export const Route = createFileRoute("/api/public/ai-project-insights")({
  server: {
    handlers: {
      GET: ({ request }) => handler(request),
      POST: ({ request }) => handler(request),
      PUT: ({ request }) => handler(request),
      PATCH: ({ request }) => handler(request),
      DELETE: ({ request }) => handler(request),
      OPTIONS: ({ request }) => handler(request),
    },
  },
});
