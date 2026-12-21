/** The one place the app talks to the server. Every failure becomes a plain three-part message the screens can show. */
export interface PlainError {
  title: string;
  why: string;
  next: string;
  reference: string;
  code: string;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    public plain: PlainError,
    public offline = false,
  ) {
    super(plain.title);
  }
}

/** Where the college server lives. Empty (same address) when the server also serves this app; set at build time (POE_API_ORIGIN) when the app is hosted apart from the server. */
declare const __POE_API_ORIGIN__: string | undefined;
export const API_ORIGIN: string =
  typeof __POE_API_ORIGIN__ === "string" ? __POE_API_ORIGIN__.replace(/\/+$/, "") : "";
const at = (path: string) => (path.startsWith("/") ? API_ORIGIN + path : path);

const TOKEN_KEY = "poe.session";
const mem: { token: string | null } = { token: null };
export function getToken(): string | null {
  if (mem.token) return mem.token;
  try {
    mem.token = sessionStorage.getItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
  return mem.token;
}
export function setToken(t: string | null) {
  mem.token = t;
  try {
    if (t) sessionStorage.setItem(TOKEN_KEY, t);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

type Listener = () => void;
const onExpired = new Set<Listener>();
export function onSessionExpired(fn: Listener) {
  onExpired.add(fn);
  return () => {
    onExpired.delete(fn);
  };
}

const OFFLINE: PlainError = {
  title: "You are offline",
  why: "We could not reach the college system.",
  next: "Check your connection and try again. Anything you added is kept on this device.",
  reference: "",
  code: "offline",
};
const GENERIC: PlainError = {
  title: "Something went wrong",
  why: "We could not finish that.",
  next: "Try again. If it keeps happening, tell your trainer.",
  reference: "",
  code: "unknown",
};

async function parse(res: Response): Promise<any> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  raw?: BodyInit;
  retries?: number;
  auth?: boolean;
}

/** Reads are retried twice on network failure or a busy server; writes are never retried here (the offline store owns retrying uploads). */
export async function request<T>(path: string, o: RequestOptions = {}): Promise<T> {
  const method = o.method ?? (o.body !== undefined || o.raw ? "POST" : "GET");
  const retries = o.retries ?? (method === "GET" ? 2 : 0);
  for (let attempt = 0; ; attempt++) {
    try {
      const headers: Record<string, string> = { Accept: "application/json", ...(o.headers ?? {}) };
      const t = getToken();
      if (t && o.auth !== false) headers.Authorization = `Bearer ${t}`;
      let body: BodyInit | undefined = o.raw;
      if (o.body !== undefined) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(o.body);
      }
      const res = await fetch(at(path), { method, headers, body, signal: o.signal });
      const data = await parse(res);
      if (res.ok) return data as T;
      if (res.status === 401 && o.auth !== false && t) {
        setToken(null);
        onExpired.forEach((f) => f());
      }
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < retries) {
        await sleep(400 * 2 ** attempt);
        continue;
      }
      const plain: PlainError | undefined =
        data?.error && typeof data.error === "object" ? data.error : undefined;
      throw new ApiError(res.status, plain ?? { ...GENERIC, code: String(res.status) });
    } catch (e: any) {
      if (e instanceof ApiError) throw e;
      if (e?.name === "AbortError") throw e;
      if (attempt < retries) {
        await sleep(400 * 2 ** attempt);
        continue;
      }
      throw new ApiError(0, OFFLINE, true);
    }
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const isOffline = (e: unknown): boolean => e instanceof ApiError && e.offline;
export function plainOf(e: unknown): PlainError {
  return e instanceof ApiError ? e.plain : GENERIC;
}

const V1 = "/api/poe/v1";
export const get = <T>(p: string, signal?: AbortSignal) => request<T>(V1 + p, { signal });
export const post = <T>(p: string, body: unknown = {}) =>
  request<T>(V1 + p, { method: "POST", body });

/** Sign-in is the only call made before there is a session. */
export async function login(
  username: string,
  password: string,
  otp?: string,
): Promise<{ token: string; expiresAt: string }> {
  const res = await fetch(at("/api/poe/auth/login"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, otp }),
  }).catch(() => {
    throw new ApiError(0, OFFLINE, true);
  });
  const data = await parse(res);
  if (!res.ok)
    throw new ApiError(res.status, {
      title: res.status === 429 ? "Too many attempts" : "We could not sign you in",
      why: data?.mfaRequired
        ? "A code from your authenticator app is needed."
        : res.status === 429
          ? "Please wait a moment."
          : "The username or password is not right.",
      next: data?.mfaRequired ? "Enter the code and sign in again." : "Check both and try again.",
      reference: "",
      code: data?.mfaRequired ? "mfa" : "login",
    });
  setToken(data.token);
  return data;
}
export const brand = () =>
  request<{
    name: string;
    tagline: string | null;
    supportEmail: string | null;
    supportPhone: string | null;
  }>(V1 + "/public/brand", { auth: false });

/** Signed links still need the person's own sign-in, so pictures and video are fetched with it and shown from memory. */
export async function fetchBlobUrl(link: string, signal?: AbortSignal): Promise<string> {
  const t = getToken();
  const res = await fetch(at(link), { headers: t ? { Authorization: `Bearer ${t}` } : {}, signal });
  if (!res.ok)
    throw new ApiError(res.status, {
      title: "We could not load this file",
      why: "The link may have expired.",
      next: "Reload the page and try again.",
      reference: "",
      code: String(res.status),
    });
  return URL.createObjectURL(await res.blob());
}

/** Where "Sign in with the main portal" starts; the server sends the person back here with the result in the address. */
export const ssoStartUrl = () => at("/api/poe/auth/sso/start");

/** Reads a portal sign-in result from the address (#sso=... or #sso_error=...), keeps the session and cleans the address bar. Returns an error message to show on the sign-in page, if any. */
export function takeSsoResult(): string | null {
  const m = /^#(sso|sso_error)=(.*)$/.exec(location.hash);
  if (!m) return null;
  try {
    history.replaceState(null, "", location.pathname + location.search);
  } catch {
    /* ignore */
  }
  if (m[1] === "sso_error") {
    try {
      return decodeURIComponent(m[2].replace(/\+/g, " "));
    } catch {
      return "Sign-in through the main portal could not be completed.";
    }
  }
  try {
    const t = JSON.parse(atob(m[2].replace(/-/g, "+").replace(/_/g, "/")));
    if (typeof t.token !== "string" || !t.token) throw new Error();
    setToken(t.token);
    return null;
  } catch {
    return "Sign-in through the main portal could not be completed.";
  }
}
let ssoError: string | null = null;
export const readSsoError = () => ssoError;
/** Runs once when the app loads, before anything asks whether there is a session. */
export function startSsoCheck() {
  ssoError = takeSsoResult();
}
