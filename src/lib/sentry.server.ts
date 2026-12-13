import * as Sentry from "@sentry/node";

const dsn = process.env.SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? "production",
    release: process.env.SENTRY_RELEASE ?? undefined,
    tracesSampleRate: 0.2,
  });
}

export function setSentryUser(userId: string, tenantId: string) {
  Sentry.setUser({ id: userId });
  Sentry.setTag("tenant_id", tenantId);
}

export function captureException(error: unknown) {
  if (dsn) {
    Sentry.captureException(error);
  }
}

export { Sentry };
