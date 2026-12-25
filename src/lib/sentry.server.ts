/**
 * Server-side error reporting for the Worker runtime.
 *
 * The Node/browser Sentry SDKs assume a host runtime we do not have, so this
 * posts a minimal envelope straight to the Sentry ingest endpoint with fetch.
 * Reads SENTRY_DSN at call time, falling back to the public VITE_SENTRY_DSN.
 */

import { errorFields, toError } from "./to-error";

type Dsn = { host: string; projectId: string; publicKey: string };

function parseDsn(dsn: string): Dsn | null {
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/^\//, "");
    if (!projectId || !url.username) return null;
    return { host: url.host, projectId, publicKey: url.username };
  } catch {
    return null;
  }
}


/** Optional extras for an event. Omitted, the event is exactly what it always was. */
export type ServerEventOptions = {
  tags?: Record<string, string>;
  /** groups events into one issue; Sentry's own grouping applies when absent */
  fingerprint?: string[];
  level?: "fatal" | "error" | "warning" | "info";
};

export async function captureServerError(
  thrown: unknown,
  context?: Record<string, unknown>,
  options?: ServerEventOptions,
): Promise<void> {
  // Supabase rejects with plain { message, details, hint, code } objects, so
  // normalise first and keep the diagnostic fields as extra context.
  const error = toError(thrown);
  context = { ...context, ...errorFields(thrown) };
  // Vite embeds VITE_* values in the published Worker bundle. Reading the
  // public fallback through import.meta.env therefore also works when the
  // server-only secret is absent from the Worker's runtime environment.
  const raw =
    process.env['SENTRY_DSN'] ||
    process.env['VITE_SENTRY_DSN'] ||
    import.meta.env?.VITE_SENTRY_DSN;
  if (!raw) {
    console.error("Sentry delivery skipped: no DSN configured");
    return;
  }
  const dsn = parseDsn(raw);
  if (!dsn) {
    console.error("Sentry delivery skipped: invalid DSN");
    return;
  }

  const eventId = crypto.randomUUID().replace(/-/g, "");
  const sentAt = new Date().toISOString();
  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: options?.level ?? "error",
    server_name: undefined,
    environment: process.env['NODE_ENV'] ?? "production",
    tags: { runtime: "server", ...options?.tags },
    // undefined is dropped by JSON.stringify, so existing callers send no fingerprint.
    fingerprint: options?.fingerprint,
    extra: context,
    exception: {
      values: [
        {
          type: error.name,
          value: error.message,
          stacktrace: undefined,
          mechanism: { type: "generic", handled: false },
        },
      ],
    },
    breadcrumbs: undefined,
    logentry: undefined,
    // Keep the raw stack readable in the issue body.
    contexts: { stack: { value: error.stack } },
  };

  const envelope =
    JSON.stringify({ event_id: eventId, sent_at: sentAt, dsn: raw }) +
    "\n" +
    JSON.stringify({ type: "event" }) +
    "\n" +
    JSON.stringify(event) +
    "\n";

  try {
    const response = await fetch(`https://${dsn.host}/api/${dsn.projectId}/envelope/`, {
      method: "POST",
      headers: {
        "content-type": "application/x-sentry-envelope",
        "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=wine-diary/1.0`,
      },
      body: envelope,
    });
    if (!response.ok) {
      console.error(`Sentry delivery failed: HTTP ${response.status}`);
    }
  } catch {
    // Never let reporting break the request.
  }
}
