import type { HookContext } from "@w6w/types";

/** Production Cohost API base (versioned). */
export const PROD_API_URL = "https://api.cohost.vip/v1";

// Replaced at bundle time with `COHOST_API_URL` when it is set (see scripts/bundle.mjs).
declare const __COHOST_API_URL__: string | undefined;

/**
 * Cohost API base (versioned). Production unless the bundle was built with
 * `COHOST_API_URL` (a local build pointing at a local Cohost stack).
 */
export const API_URL: string =
  typeof __COHOST_API_URL__ === "string" && __COHOST_API_URL__ !== ""
    ? __COHOST_API_URL__.replace(/\/+$/, "")
    : PROD_API_URL;

export interface RequestOptions {
  method?: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  headers?: Record<string, string>;
}

/**
 * Unwrap the Cohost API response envelope, mirroring `@cohostvip/cohost-node`'s
 * `src/http/request.ts` exactly so actions return the same shapes the SDK does:
 *
 *   { status: 'ok', data, pagination } → { results: data, pagination }
 *   { status: 'ok', data }             → data
 *   anything else                      → verbatim
 */
function unwrapEnvelope(body: unknown): unknown {
  if (typeof body !== "object" || body === null) return body;
  const env = body as Record<string, unknown>;
  if (env.status !== "ok" || !("data" in env)) return body;
  if ("pagination" in env) return { results: env.data, pagination: env.pagination };
  return env.data;
}

/**
 * A non-2xx answer from Cohost. Branch on `code` (e.g. `EVENT_NOT_SYNCED`): every Cohost error
 * response carries one next to its status, so callers never parse the message. `description`
 * and `details` are the envelope's `error.message` / `error.details`. The message keeps the
 * call and the raw body for the run log.
 */
export class CohostApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly description?: string;
  readonly details?: unknown;

  constructor(status: number, statusText: string, method: string, path: string, body: string) {
    super(`Cohost ${status} ${statusText} for ${method} ${path}: ${body}`);
    this.name = "CohostApiError";
    this.status = status;
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch { /* not Cohost's envelope */ }
    // Cohost's envelope `{ status: "error", code, error: { message, details } }`, or a bare
    // `{ code, error: "…", details? }` (e.g. INVALID_TOKEN from the auth middleware).
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const { code, error, message, details } = parsed as Record<string, unknown>;
      if (typeof code === "string") this.code = code;
      if (typeof error === "string") {
        this.description = error;
        this.details = details;
      } else if (error && typeof error === "object") {
        const inner = error as { message?: unknown; details?: unknown };
        if (typeof inner.message === "string") this.description = inner.message;
        this.details = inner.details;
      } else if (typeof message === "string") this.description = message;
    }
  }
}

/**
 * Thin wrapper over `ctx.fetch`. The `Authorization: Bearer …` header is injected
 * by the auth definition's `sign` hook — never set it here. All egress goes to
 * `api.cohost.vip`, declared in `w6w.network.allow`.
 */
export class CohostClient {
  constructor(private ctx: HookContext) {}

  async request<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
    const url = new URL(path.startsWith("http") ? path : `${API_URL}${path}`);
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v === undefined || v === null || v === "") continue;
        url.searchParams.set(k, String(v));
      }
    }

    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    const init: RequestInit = { method: options.method ?? "GET", headers };

    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }

    const res = await this.ctx.fetch(url.toString(), init);
    if (!res.ok) {
      let detail = "";
      try {
        detail = await res.text();
      } catch { /* ignore */ }
      throw new CohostApiError(res.status, res.statusText, init.method!, url.pathname, detail);
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    if (text === "") return undefined as T;
    // A file answer (a CSV export) is not JSON: hand its text over as is.
    if (/^text\/(csv|plain)/.test(res.headers.get("content-type") ?? "")) return text as T;
    return unwrapEnvelope(JSON.parse(text)) as T;
  }
}
