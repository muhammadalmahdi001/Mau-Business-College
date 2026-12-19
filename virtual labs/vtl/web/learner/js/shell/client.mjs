// Client for the terminal microservice, reached through the VTL gateway (/api/v1/terminal/* and /ws/terminal/*).
// JSON calls reuse the app's request() so sign-in, errors and timeouts behave like every other page.
// Uploads, downloads and the install log stream need raw fetch because they are not JSON.
import { ApiError, getToken, request } from "../lib/api.mjs";

const API_BASE = new URL("../api/v1/terminal", window.location.href).pathname.replace(/\/$/, "");

export const T = (p) => `/terminal${p}`;

const q = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o || {}))
    if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  return p.toString();
};

export const term = {
  me: () => request(T("/me")),
  health: () => request(T("/health"), { auth: false }),
  runtimes: () => request(T("/runtimes"), { timeoutMs: 60000 }),
  sessions: (all) => request(T("/sessions"), { query: { all: all ? "1" : "" } }),
  create: (body) => request(T("/sessions"), { method: "POST", body, timeoutMs: 120000 }),
  session: (id) => request(T(`/sessions/${id}`)),
  rename: (id, name) => request(T(`/sessions/${id}`), { method: "PATCH", body: { name } }),
  assist: (id, on) => request(T(`/sessions/${id}`), { method: "PATCH", body: { assist: !!on } }),
  close: (id) => request(T(`/sessions/${id}`), { method: "DELETE" }),
  signal: (id, signal) =>
    request(T(`/sessions/${id}/signal`), { method: "POST", body: { signal } }),
  scrollback: (id, lines = 400) => request(T(`/sessions/${id}/scrollback`), { query: { lines } }),

  list: (path) => request(T("/files"), { query: { path } }),
  read: (path) => request(T("/files/content"), { query: { path } }),
  write: (path, content, etag) =>
    request(T("/files/content"), { method: "PUT", body: { path, content, etag } }),
  mkdir: (path) => request(T("/files/mkdir"), { method: "POST", body: { path } }),
  move: (from, to, copy) =>
    request(T("/files/move"), { method: "POST", body: { from, to, copy: !!copy } }),
  remove: (path) => request(T("/files"), { method: "DELETE", query: { path } }),
  exec: (path, on) => request(T("/files/exec"), { method: "POST", body: { path, on } }),
  search: (text, content) =>
    request(T("/files/search"), { query: { q: text, content: content ? "1" : "" } }),

  ports: () => request(T("/ports"), { timeoutMs: 15000 }),
  preview: (port, path = "/") => request(T("/preview"), { method: "POST", body: { port, path } }),

  templates: () => request(T("/workspace/templates")),
  applyTemplate: (id, name) =>
    request(T(`/workspace/templates/${id}`), { method: "POST", body: { name } }),
  usage: () => request(T("/workspace/usage")),
  reset: (keepProjects) =>
    request(T("/workspace/reset"), { method: "POST", body: { confirm: "RESET", keepProjects } }),

  environments: () => request(T("/packages/environments")),
  pip: (fresh) =>
    request(T("/packages/pip"), { query: { fresh: fresh ? "1" : "" }, timeoutMs: 90000 }),
  npm: (cwd, global) =>
    request(T("/packages/npm"), { query: { cwd, global: global ? "1" : "" }, timeoutMs: 60000 }),
  check: (manager, name) => request(T("/packages/check"), { query: { manager, name } }),
  searchNpm: (text) => request(T("/packages/search"), { query: { q: text } }),
  startJob: (body) => request(T("/packages/jobs"), { method: "POST", body, timeoutMs: 120000 }),
  jobs: () => request(T("/packages/jobs")),
  job: (id) => request(T(`/packages/jobs/${id}`)),
  cancelJob: (id) => request(T(`/packages/jobs/${id}`), { method: "DELETE" }),
};

const authHeaders = () => {
  const t = getToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
};

async function failFrom(res) {
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  return new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.details);
}

export async function upload(dir, file, { onProgress } = {}) {
  const url = `${API_BASE}/files/upload?${q({ dir, name: file.name })}`;
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    for (const [k, v] of Object.entries(authHeaders())) x.setRequestHeader(k, v);
    x.setRequestHeader("Content-Type", "application/octet-stream");
    x.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    x.onload = () => {
      let data = null;
      try {
        data = JSON.parse(x.responseText);
      } catch {
        /* none */
      }
      if (x.status >= 200 && x.status < 300) resolve(data);
      else reject(new ApiError(data?.error || `Upload failed (${x.status})`, x.status));
    };
    x.onerror = () => reject(new ApiError("Upload failed. Check your connection.", 0));
    x.send(file);
  });
}

export async function download(path, filename) {
  const res = await fetch(`${API_BASE}/files/download?${q({ path })}`, { headers: authHeaders() });
  if (!res.ok) throw await failFrom(res);
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename || path.split("/").pop() || "download";
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
}

// Server-sent events over fetch (EventSource cannot send the Authorization header).
export async function streamJob(id, { onLog, onEnd, signal }) {
  const res = await fetch(`${API_BASE}/packages/jobs/${id}/stream`, {
    headers: { ...authHeaders(), Accept: "text/event-stream" },
    signal,
  });
  if (!res.ok) throw await failFrom(res);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const ev = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (!ev || !data) continue;
      let parsed;
      try {
        parsed = JSON.parse(data);
      } catch {
        continue;
      }
      if (ev === "log") onLog?.(parsed.data || "");
      else if (ev === "end") {
        onEnd?.(parsed);
        return;
      }
    }
  }
}

export function wsUrl(id, { mode } = {}) {
  const u = new URL(`../ws/terminal/${id}`, window.location.href);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  u.searchParams.set("token", getToken() || "");
  if (mode) u.searchParams.set("mode", mode);
  return u.toString();
}

export const shortPath = (p) => (p ? p.replace(/^\/(mnt|home\/learner)(\/|$)/, "~$2") : "~");

// Where the browser opens a learner's running app. The preview runs on its own origin (see microservices/terminal/preview.mjs):
// the server's public address if one is configured, otherwise this page's host on the preview port.
export function previewUrl(info, path) {
  const base =
    info?.publicBase || `${window.location.protocol}//${window.location.hostname}:${info?.port}`;
  return `${base}${path}`;
}
