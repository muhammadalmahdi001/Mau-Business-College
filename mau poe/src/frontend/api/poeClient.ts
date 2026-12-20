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
    return this.opts.baseUrl ?? "/api/poe";
  }
  async call<O = any, I = unknown>(code: string, input: I, signal?: any): Promise<O> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), this.opts.timeoutMs ?? 20000);
    signal?.addEventListener?.("abort", () => ctl.abort());
    try {
      const res = await fetch(`${this.opts.baseUrl ?? "/api/poe"}/services/${code}`, {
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
