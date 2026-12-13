import { captureException } from "./sentry.server";

let counter = 0;

export function generateRequestId(): string {
  const ts = Date.now().toString(36);
  const seq = (counter++).toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `req_${ts}_${seq}_${rand}`;
}

export interface RequestLog {
  request_id: string;
  method: string;
  route: string;
  status: number;
  duration_ms: number;
  tenant_id?: string | null;
  user_id?: string | null;
  caller_kind?: string;
  error?: string;
  body_bytes?: number;
}

function routeFromUrl(url: string): string {
  try {
    const path = new URL(url).pathname;
    return path.replace(/\/api\/public\//, "");
  } catch {
    return "unknown";
  }
}

export function logRequest(entry: RequestLog) {
  const level = entry.status >= 500 ? "error" : entry.status >= 400 ? "warn" : "info";
  const line = JSON.stringify({ level, ts: new Date().toISOString(), ...entry });
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export type ApiHandler = (req: Request) => Promise<Response>;

export function withLogging(handler: ApiHandler): ApiHandler {
  return async (req: Request): Promise<Response> => {
    const requestId = generateRequestId();
    const start = Date.now();
    const route = routeFromUrl(req.url);
    let status = 500;

    try {
      const response = await handler(req);
      status = response.status;

      const headers = new Headers(response.headers);
      headers.set("x-request-id", requestId);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch (error) {
      captureException(error);
      throw error;
    } finally {
      logRequest({
        request_id: requestId,
        method: req.method,
        route,
        status,
        duration_ms: Date.now() - start,
      });
    }
  };
}
