// Hash router. Pure functions so they can be tested without a browser.
// A pattern is "/c/:cid/journals/:jid"; segments starting with ":" capture one path segment.
export function compile(pattern) {
  const names = [];
  const rx = new RegExp(
    "^" +
      pattern
        .split("/")
        .map((seg) => {
          if (seg.startsWith(":")) {
            names.push(seg.slice(1));
            return "([^/]+)";
          }
          return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        })
        .join("/") +
      "/?$",
  );
  return { rx, names };
}

export function parseHash(hash) {
  let h = (hash || "").replace(/^#/, "");
  if (!h.startsWith("/")) h = "/" + h;
  const [path, search = ""] = h.split("?");
  const query = {};
  for (const [k, v] of new URLSearchParams(search)) query[k] = v;
  return { path: path || "/", query };
}

export function buildHash(path, query = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query))
    if (v !== undefined && v !== null && v !== "") p.set(k, v);
  const s = p.toString();
  return "#" + path + (s ? "?" + s : "");
}

export function match(routes, hash) {
  const { path, query } = parseHash(hash);
  for (const r of routes) {
    const { rx, names } = r._c || (r._c = compile(r.path));
    const m = rx.exec(path);
    if (m) {
      const params = {};
      names.forEach((n, i) => {
        try {
          params[n] = decodeURIComponent(m[i + 1]);
        } catch {
          params[n] = m[i + 1];
        }
      });
      return { route: r, params, query, path };
    }
  }
  return { route: null, params: {}, query, path };
}
