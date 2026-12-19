// Shared building blocks for the NETLAB frontend: API client, session state, realtime socket, DOM helpers and small widgets.
// Plain ES modules, no build step, no third-party code.

// When the VTL portal is mounted under a path prefix (VTL_BASE_PATH), this page is served under it too, so take the prefix from our own address.
export const BASE = location.pathname.replace(/\/netlab\/ui.*$/, "").replace(/\/$/, "");
export const API = `${location.origin}${BASE}/api/v1/netlab`;

function portalToken() {
  try {
    return sessionStorage.getItem("vtl-token") || "";
  } catch {
    return "";
  }
}

export const PORTAL = `${BASE}/learner/`;

export const session = {
  // Signed in on the VTL portal already? It keeps its token in sessionStorage on the same origin, so use it and skip the sign-in screen.
  token: portalToken() || localStorage.getItem("netlab_token") || "",
  me: null,
  owner: null, // trainers can open a learner's project; every /projects call then carries ?owner=
};

export const isStaff = () => session.me && session.me.role !== "student";

// ---------------------------------------------------------------- DOM helpers
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

/** Tiny hyperscript: h('div', {class:'x', onclick: fn, dataset:{a:1}}, child, [children], 'text') */
export function h(tag, props, ...children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key === "html") node.innerHTML = value;
      else if (key.startsWith("on") && typeof value === "function")
        node.addEventListener(key.slice(2).toLowerCase(), value);
      else if (value === true) node.setAttribute(key, "");
      else node.setAttribute(key, value);
    }
  }
  append(node, children);
  return node;
}

export function append(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

export function mount(node, ...children) {
  clear(node);
  return append(node, children);
}

const SVG_NS = "http://www.w3.org/2000/svg";
export function svg(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function")
        node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "class") node.setAttribute("class", v);
      else node.setAttribute(k, v);
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export const debounce = (fn, ms = 250) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
};

// ---------------------------------------------------------------- formatting
export const fmt = {
  num: (n, d = 0) =>
    n === null || n === undefined || Number.isNaN(n)
      ? "–"
      : Number(n).toLocaleString(undefined, { maximumFractionDigits: d }),
  pct: (n, d = 0) => (n === null || n === undefined ? "–" : `${Number(n).toFixed(d)}%`),
  ms: (n) => (n === null || n === undefined ? "–" : `${Number(n).toFixed(n < 10 ? 2 : 1)} ms`),
  time: (iso) => (iso ? new Date(iso).toLocaleString() : "–"),
  ago(iso) {
    if (!iso) return "–";
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return `${Math.floor(s / 86400)} d ago`;
  },
  bytes(n) {
    if (n === null || n === undefined) return "–";
    if (n < 1024) return `${n} B`;
    if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1048576).toFixed(1)} MB`;
  },
  mbps: (n) => (n === null || n === undefined ? "–" : `${Number(n).toFixed(n < 10 ? 2 : 0)} Mbps`),
};

export function download(filename, content, type = "text/plain") {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied to clipboard", "good");
  } catch {
    toast("Copy failed: clipboard not available here", "err");
  }
}

// ---------------------------------------------------------------- API client
export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function api(path, { method = "GET", body, raw = false, headers = {}, signal } = {}) {
  let url = `${API}${path}`;
  if (session.owner && path.startsWith("/projects") && !path.includes("owner="))
    url += `${path.includes("?") ? "&" : "?"}owner=${encodeURIComponent(session.owner)}`;
  const isText = typeof body === "string" || body instanceof Blob || body instanceof ArrayBuffer;
  const res = await fetch(url, {
    method,
    signal,
    headers: {
      Authorization: `Bearer ${session.token}`,
      ...(body !== undefined && !isText ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : isText ? body : JSON.stringify(body),
  });
  if (raw) {
    if (!res.ok) throw await toError(res);
    return res;
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    if (res.status === 401) {
      signOut();
    }
    throw new ApiError(
      data?.error || data?.message || `HTTP ${res.status}`,
      res.status,
      data?.details,
    );
  }
  return data;
}

async function toError(res) {
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not json */
  }
  return new ApiError(data?.error || `HTTP ${res.status}`, res.status, data?.details);
}

export const get = (p) => api(p);
export const post = (p, body = {}) => api(p, { method: "POST", body });
export const put = (p, body = {}) => api(p, { method: "PUT", body });
export const patch = (p, body = {}) => api(p, { method: "PATCH", body });
export const del = (p) => api(p, { method: "DELETE" });

export function signOut() {
  localStorage.removeItem("netlab_token");
  // The portal shares this session, so signing out here signs out there too.
  try {
    sessionStorage.removeItem("vtl-token");
  } catch {
    /* storage blocked */
  }
  session.token = "";
  session.me = null;
  location.hash = "";
  location.reload();
}

/** Human message for an ApiError, expanding CLI line errors the config importer returns. */
export function describeError(e) {
  if (!(e instanceof Error)) return String(e);
  const lines = e.details?.errors;
  if (Array.isArray(lines) && lines.length)
    return `${e.message}\n${lines.map((l) => `line ${l.line}: ${l.text} → ${l.error}`).join("\n")}`;
  return e.message;
}

/** Run an async action, toasting failures. Returns undefined on failure. */
export async function attempt(fn, { ok, quiet } = {}) {
  try {
    const out = await fn();
    if (ok) toast(typeof ok === "function" ? ok(out) : ok, "good");
    return out;
  } catch (e) {
    if (!quiet) toast(describeError(e), "err");
    return undefined;
  }
}

// ---------------------------------------------------------------- realtime socket
const socketState = {
  ws: null,
  topics: new Set(),
  listeners: new Set(),
  online: false,
  timer: null,
  ping: null,
};

export function onSocket(fn) {
  socketState.listeners.add(fn);
  return () => socketState.listeners.delete(fn);
}

export function connectSocket(onStatus) {
  if (!session.token || socketState.ws) return;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(
    `${proto}://${location.host}${BASE}/ws/netlab?token=${encodeURIComponent(session.token)}`,
  );
  socketState.ws = ws;
  ws.onopen = () => {
    socketState.online = true;
    onStatus?.(true);
    for (const topic of socketState.topics) ws.send(JSON.stringify({ t: "sub", topic }));
    socketState.ping = setInterval(() => {
      if (ws.readyState === 1) ws.send(JSON.stringify({ t: "ping", at: Date.now() }));
    }, 20000);
  };
  ws.onmessage = (m) => {
    let msg;
    try {
      msg = JSON.parse(m.data);
    } catch {
      return;
    }
    for (const fn of socketState.listeners) fn(msg);
  };
  ws.onclose = () => {
    socketState.online = false;
    socketState.ws = null;
    clearInterval(socketState.ping);
    onStatus?.(false);
    if (session.token) socketState.timer = setTimeout(() => connectSocket(onStatus), 1500);
  };
}

export function subscribeTopic(topic) {
  if (!topic) return;
  socketState.topics.add(topic);
  if (socketState.ws?.readyState === 1) socketState.ws.send(JSON.stringify({ t: "sub", topic }));
}

export function unsubscribeTopic(topic) {
  if (!topic) return;
  socketState.topics.delete(topic);
  if (socketState.ws?.readyState === 1) socketState.ws.send(JSON.stringify({ t: "unsub", topic }));
}

export const socketOnline = () => socketState.online;

// ---------------------------------------------------------------- toasts, dialogs
export function toast(message, kind = "") {
  const node = h(
    "div",
    { class: `toast ${kind}`, role: kind === "err" ? "alert" : "status" },
    message,
  );
  node.style.whiteSpace = "pre-wrap";
  $("#toasts").append(node);
  setTimeout(() => node.remove(), kind === "err" ? 8000 : 3500);
}

/** Modal dialog. content: Node | () => Node. buttons: [{label, kind, onClick(close) -> maybe false to keep open}] */
export function dialog({ title, content, buttons = [], wide = false, onClose }) {
  const root = $("#modal-root");
  const body = h("div", { class: "body" }, typeof content === "function" ? content() : content);
  const close = () => {
    scrim.remove();
    document.removeEventListener("keydown", onKey);
    onClose?.();
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
  };
  const footer = h(
    "footer",
    null,
    buttons.map((b) =>
      h(
        "button",
        {
          class: `btn ${b.kind || ""}`,
          type: "button",
          onclick: async (ev) => {
            const button = ev.currentTarget; // currentTarget is cleared once the handler yields, so keep our own reference
            button.disabled = true;
            try {
              const keep = await b.onClick?.(close);
              if (keep !== false) close();
            } finally {
              button.disabled = false;
            }
          },
        },
        b.label,
      ),
    ),
  );
  const scrim = h(
    "div",
    {
      class: "scrim",
      onmousedown: (e) => {
        if (e.target === scrim) close();
      },
    },
    h(
      "div",
      { class: `dialog ${wide ? "wide" : ""}`, role: "dialog", "aria-modal": "true" },
      h(
        "header",
        null,
        h("h2", null, title),
        h(
          "button",
          { class: "btn ghost sm", type: "button", "aria-label": "Close", onclick: close },
          "✕",
        ),
      ),
      body,
      buttons.length ? footer : null,
    ),
  );
  root.append(scrim);
  document.addEventListener("keydown", onKey);
  const first = scrim.querySelector("input, select, textarea");
  if (first) first.focus();
  return { close, body };
}

export function confirmDialog(title, message, { confirmLabel = "Confirm", danger = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    dialog({
      title,
      content: h("p", null, message),
      onClose: () => done(false),
      buttons: [
        { label: "Cancel", onClick: () => done(false) },
        { label: confirmLabel, kind: danger ? "danger" : "primary", onClick: () => done(true) },
      ],
    });
  });
}

export function promptDialog(
  title,
  { label = "", value = "", placeholder = "", multiline = false, confirmLabel = "Save" } = {},
) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    const input = multiline
      ? h("textarea", { rows: 6, placeholder }, value)
      : h("input", { type: "text", value, placeholder });
    if (!multiline)
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") e.target.closest(".dialog").querySelector(".btn.primary")?.click();
      });
    dialog({
      title,
      content: h("label", { class: "field" }, label, input),
      onClose: () => done(null),
      buttons: [
        { label: "Cancel", onClick: () => done(null) },
        {
          label: confirmLabel,
          kind: "primary",
          onClick: () => {
            done(input.value);
          },
        },
      ],
    });
  });
}

// ---------------------------------------------------------------- widgets
export const badge = (text, kind = "") => h("span", { class: `badge ${kind}` }, text);

export function empty(title, hint, action) {
  return h(
    "div",
    { class: "empty" },
    h("b", null, title),
    hint ? h("div", null, hint) : null,
    action ? h("div", { style: { marginTop: "12px" } }, action) : null,
  );
}

export function callout(kind, ...children) {
  return h("div", { class: `callout ${kind || ""}` }, children);
}

export function kv(entries) {
  const dl = h("dl", { class: "kv" });
  for (const [k, v] of entries) {
    if (v === undefined || v === null || v === "") continue;
    dl.append(h("dt", null, k), h("dd", null, v instanceof Node ? v : String(v)));
  }
  return dl;
}

export function card(title, body, { actions, flat = false } = {}) {
  return h(
    "section",
    { class: `card ${flat ? "flat" : ""}` },
    title || actions ? h("div", { class: "card-h" }, h("h3", null, title), actions) : null,
    h("div", { class: "card-b" }, body),
  );
}

export function stat(value, label, kind = "") {
  return h("div", { class: "card stat" }, h("b", { class: kind }, value), h("span", null, label));
}

export function pageHead(title, sub, actions) {
  return h(
    "div",
    { class: "page-head" },
    h("div", null, h("h1", null, title), sub ? h("div", { class: "sub" }, sub) : null),
    actions ? h("div", { class: "actions" }, actions) : null,
  );
}

/**
 * Data table. columns: [{key|label, render(row)->Node|string, class, sortable}] rows: array.
 * opts: {onRow, dense, empty: Node, selected(row)->bool}
 */
export function table(columns, rows, opts = {}) {
  const wrap = h("div", { class: "tbl-wrap" });
  if (!rows.length) {
    wrap.append(opts.empty || empty("Nothing here yet"));
    return wrap;
  }
  let sortKey = null;
  let sortDir = 1;
  const tbl = h("table", { class: `tbl ${opts.dense ? "dense" : ""}` });
  const draw = () => {
    const data = sortKey
      ? [...rows].sort((a, b) => {
          const col = columns.find((c) => (c.key || c.label) === sortKey);
          const va = col.sort ? col.sort(a) : a[col.key];
          const vb = col.sort ? col.sort(b) : b[col.key];
          return (va > vb ? 1 : va < vb ? -1 : 0) * sortDir;
        })
      : rows;
    clear(tbl);
    tbl.append(
      h(
        "thead",
        null,
        h(
          "tr",
          null,
          columns.map((c) =>
            h(
              "th",
              {
                class: c.class || "",
                style: c.sortable === false ? null : { cursor: "pointer" },
                onclick:
                  c.sortable === false
                    ? null
                    : () => {
                        const k = c.key || c.label;
                        if (sortKey === k) sortDir = -sortDir;
                        else {
                          sortKey = k;
                          sortDir = 1;
                        }
                        draw();
                      },
              },
              c.label,
              sortKey === (c.key || c.label) ? (sortDir > 0 ? " ▲" : " ▼") : "",
            ),
          ),
        ),
      ),
      h(
        "tbody",
        null,
        data.map((row, rowIndex) =>
          h(
            "tr",
            {
              class: `${opts.onRow ? "click" : ""} ${opts.selected?.(row) ? "sel" : ""}`,
              onclick: opts.onRow ? () => opts.onRow(row) : null,
            },
            columns.map((c) =>
              h(
                "td",
                { class: c.class || "" },
                c.render ? c.render(row, rowIndex) : (row[c.key] ?? "–"),
              ),
            ),
          ),
        ),
      ),
    );
  };
  draw();
  wrap.append(tbl);
  return wrap;
}

export function tabs(items, active, onChange) {
  const bar = h("div", { class: "tabs", role: "tablist" });
  const draw = (cur) => {
    clear(bar);
    for (const [key, label] of items)
      bar.append(
        h(
          "button",
          {
            type: "button",
            role: "tab",
            class: key === cur ? "on" : "",
            onclick: () => {
              draw(key);
              onChange(key);
            },
          },
          label,
        ),
      );
  };
  draw(active);
  return bar;
}

export function segmented(options, value, onChange) {
  const box = h("div", { class: "seg" });
  const draw = (cur) => {
    clear(box);
    for (const [key, label] of options)
      box.append(
        h(
          "button",
          {
            type: "button",
            class: key === cur ? "on" : "",
            onclick: () => {
              draw(key);
              onChange(key);
            },
          },
          label,
        ),
      );
  };
  draw(value);
  return box;
}

/** Labelled form control. type: text|number|select|textarea|checkbox. Returns {node, get(), set(v), input}. */
export function field(
  label,
  {
    type = "text",
    value = "",
    options = [],
    placeholder = "",
    hint = "",
    min,
    max,
    step,
    rows,
    required,
  } = {},
) {
  let input;
  if (type === "select") {
    input = h(
      "select",
      null,
      options.map((o) => {
        const [v, l] = Array.isArray(o) ? o : [o, o];
        return h("option", { value: v, selected: String(v) === String(value) }, l);
      }),
    );
  } else if (type === "textarea") {
    input = h("textarea", { rows: rows || 4, placeholder }, value);
  } else if (type === "checkbox") {
    input = h("input", { type: "checkbox", checked: !!value });
    return {
      input,
      node: h(
        "label",
        { class: "check" },
        input,
        label,
        hint ? h("span", { class: "hint" }, ` ${hint}`) : null,
      ),
      get: () => input.checked,
      set: (v) => {
        input.checked = !!v;
      },
    };
  } else {
    input = h("input", { type, value, placeholder, min, max, step, required });
  }
  const node = h(
    "label",
    { class: "field" },
    label,
    input,
    hint ? h("span", { class: "hint" }, hint) : null,
  );
  const get = () => {
    if (type === "number") return input.value === "" ? null : Number(input.value);
    return input.value;
  };
  return {
    node,
    input,
    get,
    set: (v) => {
      input.value = v ?? "";
    },
  };
}

export function barList(items, { max, unit = "", kind } = {}) {
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  return h(
    "div",
    { class: "bar-list" },
    items.map((i) =>
      h(
        "div",
        { class: `bar ${i.kind || kind || ""}` },
        h("span", { title: i.label }, i.label),
        h(
          "div",
          { class: "track" },
          h("i", { style: { width: `${Math.min(100, (i.value / top) * 100)}%` } }),
        ),
        h("span", { class: "right mono" }, `${fmt.num(i.value, i.value < 10 ? 1 : 0)}${unit}`),
      ),
    ),
  );
}

/** Single-flight loader: shows a placeholder, then swaps in the node (or an error callout). */
export async function load(into, producer, { placeholder = "Loading…" } = {}) {
  mount(into, h("div", { class: "empty muted" }, placeholder));
  try {
    mount(into, await producer());
  } catch (e) {
    mount(into, callout("bad", h("b", null, "Could not load. "), describeError(e)));
  }
}

export const levelBadge = (level) =>
  badge(
    level,
    level === "beginner"
      ? "up"
      : level === "intermediate"
        ? "info"
        : level === "advanced"
          ? "warn"
          : "",
  );

// ---------------------------------------------------------------- icons (24x24 line glyphs)
const ICONS = {
  home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10",
  labs: "M9 3h6M10 3v6L4 19a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-6-10V3",
  projects: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  exam: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  practice: "M4 19V5M4 19h16M8 15l3-4 3 3 5-7",
  tools: "M14 6a4 4 0 0 0 5 5l-9 9a2.1 2.1 0 0 1-3-3l9-9a4 4 0 0 0-2-2zM4 20l3-3",
  trainer: "M12 3l9 4-9 4-9-4zM7 10v5c0 1.5 2.2 3 5 3s5-1.5 5-3v-5",
  author: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  audit:
    "M9 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M9 3h6v4H9zM9 12h6M9 16h4",
  router:
    "M3 14h18v6H3zM7 17h.01M11 17h.01M7 14V9M12 14V6M17 14V9M5 9l2-2 2 2M10 6l2-2 2 2M15 9l2-2 2 2",
};
export function icon(name) {
  const s = svg("svg", { viewBox: "0 0 24 24" });
  s.append(svg("path", { d: ICONS[name] || ICONS.home }));
  return s;
}

// ---------------------------------------------------------------- router
const routes = [];
export function route(pattern, handler) {
  const keys = [];
  const rx = new RegExp(
    `^${pattern.replace(/:[a-zA-Z]+/g, (m) => {
      keys.push(m.slice(1));
      return "([^/]+)";
    })}$`,
  );
  routes.push({ rx, keys, handler });
}

export function resolveRoute(hash) {
  const [pathPart, queryPart] = (hash.replace(/^#/, "") || "/").split("?");
  const query = Object.fromEntries(new URLSearchParams(queryPart || ""));
  for (const r of routes) {
    const m = pathPart.match(r.rx);
    if (m)
      return {
        handler: r.handler,
        params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])),
        query,
        path: pathPart,
      };
  }
  return null;
}

export const navigate = (path) => {
  location.hash = `#${path}`;
};
