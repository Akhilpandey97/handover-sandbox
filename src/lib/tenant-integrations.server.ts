import { createClient } from "@supabase/supabase-js";

// SERVICE-ROLE: bypass-rls — adminClient() factory; reads tenant_integrations for credential resolution across no-JWT contexts

export interface TenantIntegrations {
  resend_api_key: string | null;
  from_email: string | null;
  from_name: string | null;
  reply_to: string | null;
  google_mail_api_key: string | null;
  gmail_monitor_address: string | null;
  jira_base_url: string | null;
  jira_email: string | null;
  jira_api_token: string | null;
  jira_project_key: string | null;
  slack_webhook_url: string | null;
  slack_bot_token: string | null;
  slack_channel: string | null;
  app_base_url: string | null;
  /* Meeting transcripts, one set of credentials per provider. */
  zoom_account_id: string | null;
  zoom_client_id: string | null;
  zoom_client_secret: string | null;
  zoom_webhook_secret: string | null;
  zoom_user_id: string | null;
  teams_tenant_id: string | null;
  teams_client_id: string | null;
  teams_client_secret: string | null;
  teams_organizer_user_id: string | null;
  google_oauth_client_id: string | null;
  google_oauth_client_secret: string | null;
  google_meet_refresh_token: string | null;
  google_calendar_refresh_token: string | null;
  google_mail_refresh_token: string | null;
}

const EMPTY: TenantIntegrations = {
  resend_api_key: null,
  from_email: null,
  from_name: null,
  reply_to: null,
  google_mail_api_key: null,
  gmail_monitor_address: null,
  jira_base_url: null,
  jira_email: null,
  jira_api_token: null,
  jira_project_key: null,
  slack_webhook_url: null,
  slack_bot_token: null,
  slack_channel: null,
  app_base_url: null,
  zoom_account_id: null,
  zoom_client_id: null,
  zoom_client_secret: null,
  zoom_webhook_secret: null,
  zoom_user_id: null,
  teams_tenant_id: null,
  teams_client_id: null,
  teams_client_secret: null,
  teams_organizer_user_id: null,
  google_oauth_client_id: null,
  google_oauth_client_secret: null,
  google_meet_refresh_token: null,
  google_calendar_refresh_token: null,
  google_mail_refresh_token: null,
};

export const INTEGRATION_FIELDS = Object.keys(EMPTY) as (keyof TenantIntegrations)[];

export const SECRET_FIELDS: (keyof TenantIntegrations)[] = [
  "resend_api_key",
  "google_mail_api_key",
  "jira_api_token",
  "slack_bot_token",
  "slack_webhook_url",
  "zoom_client_secret",
  "zoom_webhook_secret",
  "teams_client_secret",
  "google_oauth_client_secret",
  "google_meet_refresh_token",
  "google_calendar_refresh_token",
  "google_mail_refresh_token",
];

function envFallbacks(): TenantIntegrations {
  return {
    ...EMPTY,
    resend_api_key: process.env["RESEND_API_KEY"] ?? null,
    google_mail_api_key: process.env["GOOGLE_MAIL_API_KEY"] ?? null,
    google_mail_refresh_token: process.env["GOOGLE_MAIL_REFRESH_TOKEN"] ?? null,
    jira_base_url: process.env["JIRA_BASE_URL"] ?? null,
    jira_email: process.env["JIRA_EMAIL"] ?? null,
    jira_api_token: process.env["JIRA_API_TOKEN"] ?? null,
    jira_project_key: process.env["JIRA_PROJECT_KEY"] ?? null,
    slack_webhook_url: process.env["SLACK_WEBHOOK_URL"] ?? null,
    slack_bot_token: process.env["SLACK_BOT_TOKEN"] ?? null,
    app_base_url: process.env["APP_BASE_URL"] ?? process.env["APP_URL"] ?? null,
  };
}

export function adminClient() {
  return createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const cache = new Map<string, { at: number; value: TenantIntegrations }>();
const TTL_MS = 30_000;

/**
 * Resolve integration credentials for a tenant. Falls back to platform-level
 * environment variables when a tenant has not configured its own value.
 */
export async function getTenantIntegrations(
  tenantId: string | null | undefined,
): Promise<TenantIntegrations> {
  const fallback = envFallbacks();
  if (!tenantId) return fallback;

  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  let row: Partial<TenantIntegrations> = {};
  try {
    const { data } = await adminClient()
      .from("tenant_integrations")
      .select("*")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (data) row = data as Partial<TenantIntegrations>;
  } catch (err) {
    console.error("getTenantIntegrations failed:", (err as Error).message);
  }

  const merged = { ...fallback } as TenantIntegrations;
  for (const key of INTEGRATION_FIELDS) {
    const val = row[key];
    if (typeof val === "string" && val.trim() !== "") {
      (merged[key] as string) = val.trim();
    }
  }
  cache.set(tenantId, { at: Date.now(), value: merged });
  return merged;
}

export function invalidateTenantIntegrations(tenantId: string) {
  cache.delete(tenantId);
}

/** Platform sender, used only when a tenant has set no From Address of its own. */
const DEFAULT_FROM_EMAIL = "mintupdates@notifications.gokwik.co";

/**
 * Resend `from` header, built from the tenant's Settings → Integrations values.
 *
 * Every sender used to hardcode the platform address, so a tenant whose Resend
 * account did not own that domain had all mail rejected as unverified no matter
 * what it configured. `defaultName` keeps each caller's own display name when
 * the tenant has not chosen one.
 */
export function resendFrom(creds: TenantIntegrations, defaultName = "MINT Updates"): string {
  const email = (creds.from_email || DEFAULT_FROM_EMAIL).trim();
  // A tenant may paste a whole "Name <addr>" value into the field; take it as given.
  if (email.includes("<")) return email;
  return `${(creds.from_name || defaultName).trim()} <${email}>`;
}

/** Resend `reply_to`, spread into the body and omitted when the tenant set none. */
export function resendReplyTo(creds: TenantIntegrations): { reply_to?: string } {
  return creds.reply_to ? { reply_to: creds.reply_to } : {};
}

export class IntegrationNotConfiguredError extends Error {
  constructor(public integration: string) {
    super(
      `${integration} is not configured for this tenant. Ask an admin to add it under Settings → Integrations.`,
    );
  }
}

export function requireCred<K extends keyof TenantIntegrations>(
  creds: TenantIntegrations,
  key: K,
  label: string,
): string {
  const value = creds[key];
  if (!value) throw new IntegrationNotConfiguredError(label);
  return value;
}

/**
 * Resolve the tenant a request is allowed to act on.
 *
 * A client-supplied `tenant_id` is only honoured when the caller has been
 * verified and actually belongs to that tenant (or is the scheduler / a
 * super admin). Otherwise the caller's own tenant is used, and unverified
 * callers get `null` so credential lookups fall back to platform defaults
 * instead of borrowing another tenant's saved Jira/Gmail/Resend accounts.
 */
export async function tenantIdFromRequest(
  req: Request,
  explicit?: string | null,
): Promise<string | null> {
  const { authenticateRequest } = await import("@/lib/api-auth.server");
  const caller = await authenticateRequest(req);
  if (!caller) return null;

  if (caller.kind === "cron") return explicit ?? null;

  const isSuperAdmin = caller.roles.some((r) => r === "super_admin" || r === "superadmin");
  if (explicit && (isSuperAdmin || explicit === caller.tenantId)) return explicit;

  return caller.tenantId ?? null;
}
