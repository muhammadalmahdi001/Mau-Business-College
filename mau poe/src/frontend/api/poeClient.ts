export class PoeApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "PoeApiError";
  }
}
// The standalone console can be hosted apart from the API: the build bakes the API address in (POE_API_BASE), otherwise calls are same-origin.
declare const __POE_API_BASE__: string | undefined;
const DEFAULT_BASE = typeof __POE_API_BASE__ === "string" && __POE_API_BASE__ ? __POE_API_BASE__ : "/api/poe";
export interface PoeClientOptions {
  baseUrl?: string;
  getHeaders?: () => Record<string, string>;
  timeoutMs?: number;
}
/** Thin client for the PoE service gateway. Authentication is the host LMS's (cookies/JWT headers); this client adds none of its own. */
export class PoeClient {
  constructor(private opts: PoeClientOptions = {}) {}
  /** Lets the host (or the standalone console) supply the Authorization header after login. */
  setHeaders(fn: (() => Record<string, string>) | undefined) {
    this.opts = { ...this.opts, getHeaders: fn };
  }
  get baseUrl() {
    return this.opts.baseUrl ?? DEFAULT_BASE;
  }
  async call<O = any, I = unknown>(code: string, input: I, signal?: any): Promise<O> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), this.opts.timeoutMs ?? 20000);
    signal?.addEventListener?.("abort", () => ctl.abort());
    try {
      const res = await fetch(`${this.opts.baseUrl ?? DEFAULT_BASE}/services/${code}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(this.opts.getHeaders?.() ?? {}) },
        body: JSON.stringify(input),
        signal: ctl.signal,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok)
        throw new PoeApiError(
          res.status,
          body.error ?? "ERROR",
          body.message ?? `Request failed (${res.status})`,
          body.details,
        );
      return body.data as O;
    } finally {
      clearTimeout(t);
    }
  }
}
export const poe = new PoeClient();
