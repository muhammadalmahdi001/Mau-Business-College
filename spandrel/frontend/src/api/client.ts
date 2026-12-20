// Single gateway to the Spandrel REST API (/api/v1). Handles the {data, meta} / {error} envelopes, bearer tokens,
// multipart uploads, file downloads and Server-Sent Events. Every screen talks to the backend through this module.

const BASE = "/api/v1";
const TOKEN_KEY = "spandrel.token";
const LEGACY_TOKEN_KEY = "silas.token"; // read once so people signed in before the rename stay signed in

export class ApiError extends Error {
  status: number;
  code: string;
  detail: any;
  requestId?: string;
  constructor(status: number, code: string, message: string, detail?: any, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.requestId = requestId;
  }
  /** Plain-language message for people (never a stack trace or a code). */
  get human(): string {
    switch (this.code) {
      case "no_model_available":
        return "No language model is switched on yet. An administrator needs to enable one under Models.";
      case "forbidden":
        return this.message || "Your role does not allow this.";
      case "rate_limited":
        return "You are going a little fast — please wait a moment and try again.";
      case "maintenance":
        return this.message || "Spandrel is in maintenance mode right now.";
      case "upstream_unreachable":
        return "A Spandrel service is not reachable at the moment.";
      case "not_found":
        return this.message || "That item no longer exists.";
      case "internal_error":
        return "Something went wrong on the server. It has been logged for the administrators.";
      default:
        return this.message || "The request could not be completed.";
    }
  }
}

type Listener = () => void;
const listeners = new Set<Listener>();
let memoryToken: string | null = null;

function readStored(): string | null {
  try {
    return (
      sessionStorage.getItem(TOKEN_KEY) ||
      localStorage.getItem(TOKEN_KEY) ||
      sessionStorage.getItem(LEGACY_TOKEN_KEY) ||
      localStorage.getItem(LEGACY_TOKEN_KEY)
    );
  } catch {
    return null;
  }
}

export const auth = {
  get(): string | null {
    return memoryToken || (memoryToken = readStored());
  },
  set(token: string, remember = false) {
    memoryToken = token;
    try {
      (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
      (remember ? sessionStorage : localStorage).removeItem(TOKEN_KEY);
    } catch {
      /* storage unavailable: keep in memory */
    }
    listeners.forEach((l) => l());
  },
  clear() {
    memoryToken = null;
    try {
      sessionStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(LEGACY_TOKEN_KEY);
      localStorage.removeItem(LEGACY_TOKEN_KEY);
    } catch {
      /* ignore */
    }
    listeners.forEach((l) => l());
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  /** Called when the server says the token is no longer valid. */
  expired() {
    auth.clear();
  },
};

export type Query = Record<string, string | number | boolean | null | undefined | (string | number)[]>;

function qs(q?: Query): string {
  if (!q) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === "") continue;
    p.set(k, Array.isArray(v) ? v.join(",") : typeof v === "boolean" ? (v ? "1" : "0") : String(v));
  }
  const s = p.toString();
  return s ? "?" + s : "";
}

function headers(extra?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = { Accept: "application/json", ...(extra || {}) };
  const t = auth.get();
  if (t) h.Authorization = `Bearer ${t}`;
  return h;
}

async function toError(res: Response): Promise<ApiError> {
  let body: any = null;
  try {
    body = await res.clone().json();
  } catch {
    /* not json */
  }
  const e = body?.error;
  if (res.status === 401) auth.expired();
  return new ApiError(
    res.status,
    e?.code || `http_${res.status}`,
    e?.message || res.statusText || "Request failed",
    e?.detail,
    e?.request_id,
  );
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("json")) {
    const j = await res.json();
    return (j && typeof j === "object" && "data" in j ? j.data : j) as T;
  }
  return (await res.text()) as unknown as T;
}

export interface ReqOpts {
  query?: Query;
  signal?: AbortSignal;
  idempotencyKey?: string;
}

async function send<T>(method: string, path: string, body?: unknown, opts: ReqOpts = {}): Promise<T> {
  const h = headers(
    body !== undefined && !(body instanceof FormData) ? { "Content-Type": "application/json" } : undefined,
  );
  if (opts.idempotencyKey) h["Idempotency-Key"] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(BASE + path + qs(opts.query), {
      method,
      headers: h,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      signal: opts.signal,
    });
  } catch (e: any) {
    if (e?.name === "AbortError") throw e;
    throw new ApiError(0, "network", "Cannot reach the Spandrel server. Check your connection and try again.");
  }
  return parse<T>(res);
}

export const api = {
  get: <T = any>(path: string, query?: Query, opts: ReqOpts = {}) =>
    send<T>("GET", path, undefined, { ...opts, query }),
  post: <T = any>(path: string, body: unknown = {}, opts: ReqOpts = {}) => send<T>("POST", path, body, opts),
  put: <T = any>(path: string, body: unknown = {}, opts: ReqOpts = {}) => send<T>("PUT", path, body, opts),
  patch: <T = any>(path: string, body: unknown = {}, opts: ReqOpts = {}) => send<T>("PATCH", path, body, opts),
  del: <T = any>(path: string, query?: Query, opts: ReqOpts = {}) =>
    send<T>("DELETE", path, undefined, { ...opts, query }),

  /** multipart/form-data upload: `file` plus plain text fields. */
  upload: <T = any>(
    path: string,
    file: File | Blob,
    fields: Record<string, string | number | boolean | undefined | null> = {},
    query?: Query,
    filename?: string,
  ) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== "") fd.append(k, String(v));
    fd.append("file", file, filename || (file as File).name || "upload.bin");
    return send<T>("POST", path, fd, { query });
  },

  /** Fetches a binary or text body (reports, exports, SVG) and returns the blob with the server-suggested file name. */
  async blob(
    method: string,
    path: string,
    body?: unknown,
    query?: Query,
  ): Promise<{ blob: Blob; filename: string; type: string }> {
    const res = await fetch(BASE + path + qs(query), {
      method,
      headers: headers(body !== undefined ? { "Content-Type": "application/json" } : undefined),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw await toError(res);
    const cd = res.headers.get("content-disposition") || "";
    const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
    return {
      blob: await res.blob(),
      filename: m ? decodeURIComponent(m[1]) : "download",
      type: res.headers.get("content-type") || "",
    };
  },

  async text(method: string, path: string, body?: unknown, query?: Query): Promise<string> {
    const { blob } = await api.blob(method, path, body, query);
    return blob.text();
  },

  /** Streams a Server-Sent-Events POST. Resolves when the stream ends; abort with the signal to stop the model. */
  async stream(
    path: string,
    body: unknown,
    onEvent: (ev: { event: string; data: any }) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    let res: Response;
    try {
      res = await fetch(BASE + path, {
        method: "POST",
        headers: headers({ "Content-Type": "application/json", Accept: "text/event-stream" }),
        body: JSON.stringify(body),
        signal,
      });
    } catch (e: any) {
      if (e?.name === "AbortError") return;
      throw new ApiError(0, "network", "Cannot reach the Spandrel server.");
    }
    if (!res.ok) throw await toError(res);
    const reader = res.body?.getReader();
    if (!reader) throw new ApiError(0, "stream", "Streaming is not supported by this browser.");
    const dec = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          let event = "message";
          const data: string[] = [];
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
          }
          if (!data.length) continue;
          let parsed: any = data.join("\n");
          try {
            parsed = JSON.parse(parsed);
          } catch {
            /* keep text */
          }
          onEvent({ event, data: parsed });
        }
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") throw e;
    }
  },

  /** Exchanges a portal single-sign-on assertion for a Spandrel bearer token. */
  async loginWithAssertion(assertion: string): Promise<string> {
    const r = await send<{ token: string }>("POST", "/auth/portal", { assertion });
    return r.token;
  },
};

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.human;
  if (e && typeof e === "object" && "message" in e) return String((e as any).message);
  return "Something went wrong.";
}
