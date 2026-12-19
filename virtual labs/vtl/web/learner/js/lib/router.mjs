// Hash router: "#/labs/IPLAB?sort=runs". Routes are [{ name, pattern, load: () => import(page) }].
// A page module exports render(ctx) → Node | Promise<Node>, plus optional title(ctx) and dispose().
import { h, mount } from "./dom.mjs";
import { announce, focusMain } from "./a11y.mjs";

let routes = [];
let host = null;
let notFound = null;
let current = { name: null, params: {}, query: {}, path: "/" };
let activePage = null;
let navToken = 0;
const listeners = new Set();
const guards = [];

function compile(pattern) {
  const keys = [];
  const re = new RegExp(
    `^${pattern.replace(/\/:([\w]+)/g, (_, k) => {
      keys.push(k);
      return "/([^/]+)";
    })}/?$`,
  );
  return { re, keys };
}

export function defineRoutes(list, { container, fallback }) {
  routes = list.map((r) => ({ ...r, ...compile(r.pattern) }));
  host = container;
  notFound = fallback;
}

export function parseHash(hash = window.location.hash) {
  const raw = hash.replace(/^#/, "") || "/";
  const [path, qs = ""] = raw.split("?");
  const query = Object.fromEntries(new URLSearchParams(qs).entries());
  return { path: path.startsWith("/") ? path : `/${path}`, query };
}

export function href(path, query) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query || {}))
    if (v !== undefined && v !== null && v !== "") q.set(k, v);
  const s = q.toString();
  return `#${path}${s ? `?${s}` : ""}`;
}

export function navigate(path, { query, replace = false } = {}) {
  const target = href(path, query);
  if (replace) window.history.replaceState(null, "", target);
  if (window.location.hash === target && !replace) return resolve();
  if (replace) return resolve();
  window.location.hash = target.slice(1);
  return undefined;
}

/** Update only the query string of the current page without re-rendering. */
export function setQuery(query) {
  const { path } = parseHash();
  window.history.replaceState(null, "", href(path, query));
  current = { ...current, query: { ...query } };
}

export const route = () => current;
export const onRoute = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const addGuard = (fn) => guards.push(fn);

export function match(path) {
  for (const r of routes) {
    const m = r.re.exec(path);
    if (m)
      return {
        route: r,
        params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])),
      };
  }
  return null;
}

function loadingNode() {
  return h(
    "div",
    { class: "loading-block", role: "status" },
    h("span", { class: "spinner" }),
    h("span", null, "Loading…"),
  );
}

export async function resolve() {
  const token = ++navToken;
  const { path, query } = parseHash();
  const m = match(path);
  for (const g of guards) {
    const redirect = g({ path, query, route: m?.route });
    if (redirect && redirect !== path) {
      window.history.replaceState(null, "", href(redirect));
      return resolve();
    }
  }
  try {
    await activePage?.dispose?.();
  } catch (e) {
    console.error("dispose failed", e);
  }
  activePage = null;
  const ctl = new AbortController();
  const ctx = {
    params: m?.params || {},
    query,
    path,
    signal: ctl.signal,
    name: m?.route.name || "notfound",
  };
  current = { name: ctx.name, params: ctx.params, query, path, abort: () => ctl.abort() };
  mount(host, loadingNode());
  let node;
  let title = "Not found";
  try {
    const mod = m ? await m.route.load() : notFound;
    if (token !== navToken) return undefined;
    activePage = mod;
    node = await mod.render(ctx);
    if (token !== navToken) return undefined;
    title =
      (typeof mod.title === "function" ? mod.title(ctx) : mod.title) || m?.route.title || "MAU VTL";
  } catch (e) {
    if (token !== navToken || ctl.signal.aborted) return undefined;
    console.error(e);
    activePage = null;
    node = h(
      "div",
      { class: "page narrow" },
      h(
        "div",
        { class: "callout bad" },
        h("strong", null, "This page could not load"),
        h("p", null, e.message || String(e)),
        h("button", { class: "btn", onClick: () => resolve() }, "Try again"),
      ),
    );
    title = "Error";
  }
  mount(host, node);
  document.title = `${title} · MAU VTL`;
  host.scrollTop = 0;
  window.scrollTo?.(0, 0);
  focusMain();
  announce(`${title} page`);
  for (const fn of listeners) fn(current);
  return undefined;
}

export function startRouter() {
  window.addEventListener("hashchange", () => {
    current.abort?.();
    resolve();
  });
  return resolve();
}

/** <a> that routes through the hash router. */
export const link = (path, attrs, ...kids) => h("a", { href: href(path), ...attrs }, ...kids);
