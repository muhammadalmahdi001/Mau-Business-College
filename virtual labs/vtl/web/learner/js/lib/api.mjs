// API client. The base URL is resolved relative to this page so the app works unchanged when the
// portal mounts VTL under a prefix (VTL_BASE_PATH). The token lives in sessionStorage under the same
// key the older VTL pages use, so signing in on either page signs in on both.
const TOKEN_KEY = "vtl-token";
const BASE = new URL("../api/v1", window.location.href).pathname.replace(/\/$/, "");

let tokenCache = null;
const authListeners = new Set();

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

export function getToken() {
  if (tokenCache) return tokenCache;
  try {
    tokenCache = window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    /* blocked storage */
  }
  return tokenCache;
}
export function setToken(t) {
  tokenCache = t || null;
  try {
    t ? window.sessionStorage.setItem(TOKEN_KEY, t) : window.sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* stay signed in for this page only */
  }
}
export const onUnauthorized = (fn) => {
  authListeners.add(fn);
  return () => authListeners.delete(fn);
};

function qs(query) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query || {}))
    if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export async function request(
  path,
  { method = "GET", body, query, signal, timeoutMs = 30000, auth = true } = {},
) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error("timeout")), timeoutMs);
  if (signal) signal.addEventListener("abort", () => ctl.abort(signal.reason), { once: true });
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const tok = getToken();
  if (auth && tok) headers.Authorization = `Bearer ${tok}`;
  let res;
  try {
    res = await fetch(BASE + path + qs(query), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError(
      ctl.signal.aborted
        ? "The server took too long to answer. Try again."
        : "Cannot reach the server. Check your connection.",
      0,
    );
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) {
    if (res.status === 401 && auth) for (const fn of authListeners) fn();
    const retry = res.headers.get("Retry-After");
    throw new ApiError(
      data?.error ||
        data?.message ||
        (res.status === 429
          ? `Too many requests. Retry in ${retry || "a few"}s.`
          : `Request failed (${res.status})`),
      res.status,
      data?.details,
    );
  }
  return data;
}

const L = (p) => `/learner${p}`;
export const api = {
  login: (username, password) =>
    request("/auth/login", { method: "POST", body: { username, password }, auth: false }),
  users: () => request("/auth/users", { auth: false }),
  ssoExchange: (jwt) =>
    request("/portal/sso/exchange", { method: "POST", body: { jwt }, auth: false }),
  health: () => request("/health", { auth: false }),
  run: (id, input, opts) =>
    request(`/services/${encodeURIComponent(id)}/run`, {
      method: "POST",
      body: { input },
      ...opts,
    }),

  overview: (q) => request(L("/overview"), { query: q }),
  catalogue: (q, opts) => request(L("/catalogue"), { query: q, ...opts }),
  feature: (id) => request(L(`/feature/${encodeURIComponent(id)}`)),
  favourite: (featureId, on) =>
    request(L("/favourite"), { method: "POST", body: { featureId, on } }),
  presets: (id) => request(L(`/presets/${id}`)),
  savePreset: (id, name, input) =>
    request(L(`/presets/${id}`), { method: "POST", body: { name, input } }),
  deletePreset: (id, pid) => request(L(`/presets/${id}/${pid}`), { method: "DELETE" }),
  notes: (q) => request(L("/notes"), { query: q }),
  createNote: (note) => request(L("/notes"), { method: "POST", body: note }),
  updateNote: (id, patch) => request(L(`/notes/${id}`), { method: "PUT", body: patch }),
  deleteNote: (id) => request(L(`/notes/${id}`), { method: "DELETE" }),
  history: (q) => request(L("/history"), { query: q }),
  run_: (id) => request(L(`/history/${id}`)),
  clearHistory: () => request(L("/history"), { method: "DELETE", query: { confirm: "yes" } }),
  activity: (q) => request(L("/activity"), { query: q }),
  tracks: () => request(L("/tracks")),
  track: (id) => request(L(`/tracks/${id}`)),
  enrol: (id, on) => request(L(`/tracks/${id}/enrol`), { method: "POST", body: { on } }),
  tasks: () => request(L("/tasks")),
  task: (id) => request(L(`/tasks/${id}`)),
  startTask: (id) => request(L(`/tasks/${id}/start`), { method: "POST", body: {} }),
  submitTask: (id, reflection) =>
    request(L(`/tasks/${id}/submit`), { method: "POST", body: { reflection } }),
  reviews: () => request(L("/reviews")),
  rate: (featureId, quality) =>
    request(L("/reviews/rate"), { method: "POST", body: { featureId, quality } }),
  trainerTasks: () => request(L("/trainer/tasks")),
  createTask: (body) => request(L("/trainer/tasks"), { method: "POST", body }),
  closeTask: (id) => request(L(`/trainer/tasks/${id}/close`), { method: "POST", body: {} }),
  submissions: (id) => request(L(`/trainer/tasks/${id}/submissions`)),
  reviewTask: (id, body) => request(L(`/trainer/tasks/${id}/review`), { method: "POST", body }),
  trainerRun: (learnerId, runId) => request(L(`/trainer/runs/${learnerId}/${runId}`)),
  trainerHelp: (status) => request(L("/trainer/help"), { query: { status } }),
  trainerReply: (id, text) =>
    request(L(`/trainer/help/${id}/reply`), { method: "POST", body: { text } }),
  collections: () => request(L("/collections")),
  createCollection: (name) => request(L("/collections"), { method: "POST", body: { name } }),
  updateCollection: (id, patch) => request(L(`/collections/${id}`), { method: "PUT", body: patch }),
  deleteCollection: (id) => request(L(`/collections/${id}`), { method: "DELETE" }),
  quizHistory: () => request(L("/quizzes/all/results")),
  snapshots: (feature) => request(L("/snapshots"), { query: { feature } }),
  snapshot: (id) => request(L(`/snapshots/${id}`)),
  saveSnapshot: (body) => request(L("/snapshots"), { method: "POST", body }),
  updateSnapshot: (id, patch) => request(L(`/snapshots/${id}`), { method: "PUT", body: patch }),
  deleteSnapshot: (id) => request(L(`/snapshots/${id}`), { method: "DELETE" }),
  challenge: () => request(L("/challenge")),
  setRest: (day, on) => request(L("/rest"), { method: "POST", body: { day, on } }),
  helpList: () => request(L("/help")),
  help: (id) => request(L(`/help/${id}`)),
  askHelp: (body) => request(L("/help"), { method: "POST", body }),
  helpReply: (id, text) => request(L(`/help/${id}/reply`), { method: "POST", body: { text } }),
  helpClose: (id) => request(L(`/help/${id}/close`), { method: "POST", body: {} }),
  quizzes: () => request(L("/quizzes")),
  startQuiz: (id) =>
    request(L(`/quizzes/${encodeURIComponent(id)}/start`), { method: "POST", body: {} }),
  submitQuiz: (attemptId, answers) =>
    request(L(`/quizzes/attempts/${attemptId}/submit`), { method: "POST", body: { answers } }),
  quizResults: (id) => request(L(`/quizzes/${encodeURIComponent(id)}/results`)),
  goals: () => request(L("/goals")),
  setGoals: (g) => request(L("/goals"), { method: "POST", body: g }),
  plan: () => request(L("/plan")),
  addPlan: (item) => request(L("/plan"), { method: "POST", body: item }),
  updatePlan: (id, patch) => request(L(`/plan/${id}`), { method: "PUT", body: patch }),
  deletePlan: (id) => request(L(`/plan/${id}`), { method: "DELETE" }),
  addTime: (seconds, featureId) =>
    request(L("/time"), { method: "POST", body: { seconds, featureId } }),
  notifications: (q) => request(L("/notifications"), { query: q }),
  markRead: (ids) => request(L("/notifications/read"), { method: "POST", body: { ids } }),
  deleteNotification: (id) => request(L(`/notifications/${id}`), { method: "DELETE" }),
  achievements: () => request(L("/achievements")),
  profile: () => request(L("/profile")),
  saveProfile: (p) => request(L("/profile"), { method: "POST", body: p }),
  portfolio: () => request(L("/portfolio")),
  exportAll: () => request(L("/export")),
};
