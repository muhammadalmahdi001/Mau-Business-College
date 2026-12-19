// API client. One place that knows about the base path, the bearer token, the list envelope and error shapes.
// Token lives in sessionStorage (cleared when the tab closes). Storage can be blocked, so every access is guarded.
let BASE = "/api/v1";
// Tests (and a future embedded build) point the client at an absolute URL; the browser app always uses the relative default.
export function setBase(url) {
  BASE = url;
}
const KEY = "vbl.token";

// The server names what it could not find with a bare noun ("record", "payroll run"); say it as a sentence a person can act on.
export function plainDetail(status, detail) {
  if (
    status === 404 &&
    typeof detail === "string" &&
    /^[a-z][a-z \-_]{1,40}$/i.test(detail.trim()) &&
    !/not found|no such|unknown/i.test(detail)
  )
    return `We couldn't find that ${detail.trim().replace(/_/g, " ")}. Check the id, and that it belongs to this company.`;
  return detail;
}

export class ApiError extends Error {
  constructor(status, error, detail, requestId) {
    super(detail || error || `HTTP ${status}`);
    this.status = status;
    this.error = error;
    this.detail = detail;
    this.requestId = requestId;
  }
}

let memoryToken = null;
let onUnauthorised = () => {};
export function setUnauthorisedHandler(fn) {
  onUnauthorised = fn;
}

export function getToken() {
  try {
    return sessionStorage.getItem(KEY) || memoryToken;
  } catch {
    return memoryToken;
  }
}
export function setToken(t) {
  memoryToken = t || null;
  try {
    t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY);
  } catch {
    /* storage blocked: memory only */
  }
}

// The portal integration routes live at /integration/v1, beside /api/v1 rather than under it (batch 38).
function base(path) {
  return path.startsWith("/integration/") ? BASE.replace(/\/api\/v1$/, "") : BASE;
}

function qs(query) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query || {}))
    if (v !== undefined && v !== null && v !== "") p.set(k, v);
  const s = p.toString();
  return s ? "?" + s : "";
}

async function parse(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function request(method, path, { body, query, auth = true, raw = false } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const tok = getToken();
  if (auth && tok) headers.Authorization = "Bearer " + tok;
  let res;
  try {
    res = await fetch(base(path) + path + qs(query), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      "Offline",
      "Could not reach the Lab. Check your connection and try again.",
    );
  }
  if (raw && res.ok) return res;
  const data = await parse(res);
  if (!res.ok) {
    const e = new ApiError(
      res.status,
      data?.error,
      plainDetail(res.status, data?.detail || (typeof data === "string" ? data : res.statusText)),
      data?.request_id,
    );
    if (res.status === 401 && auth && tok && path !== "/auth/login") onUnauthorised(e);
    throw e;
  }
  return data;
}

export const get = (path, query) => request("GET", path, { query });
export const post = (path, body) => request("POST", path, { body: body ?? {} });
export const put = (path, body) => request("PUT", path, { body: body ?? {} });
export const patch = (path, body) => request("PATCH", path, { body: body ?? {} }); // batch 46: shelf notes
export const del = (path) => request("DELETE", path, { body: {} });

// List routes return {items,total,limit,offset}. This follows the pages so a screen can ask for "everything" with a cap.
export async function listAll(path, query = {}, cap = 1000) {
  const out = [];
  let offset = 0,
    total = Infinity;
  while (out.length < Math.min(total, cap)) {
    const page = await get(path, { ...query, limit: 200, offset });
    if (!page || !Array.isArray(page.items)) return Array.isArray(page) ? page : out;
    out.push(...page.items);
    total = page.total;
    offset += page.items.length;
    if (!page.items.length) break;
  }
  return out;
}

// Download an authenticated file (CSV/PDF). Returns a Blob; the caller decides how to save it.
export async function blob(path, query) {
  const res = await request("GET", path, { query, raw: true });
  return res.blob();
}
export async function text(path, query) {
  const res = await request("GET", path, { query, raw: true });
  return res.text();
}
