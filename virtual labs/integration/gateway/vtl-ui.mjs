// The Virtual Technology Lab's user interface, served by the gateway (the VTL service's own web/ folder is left untouched).
// Three jobs: (1) serve the UI files, (2) let only the API calls the UI needs reach the lab, (3) keep developer and system
// features out of anything a browser can see, by filtering the service list and refusing to run hidden services.
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, normalize, extname, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const UI_ROOT = join(HERE, "..", "vtl-ui");
const ID = /^[A-Z]+-\d+$/;

export function loadCatalogue(root = UI_ROOT) {
  return JSON.parse(readFileSync(join(root, "catalogue.json"), "utf8"));
}

export function createVtlUi({ base = "/vtl", root = UI_ROOT, mime, csp, inject = "" } = {}) {
  const cat = loadCatalogue(root),
    hiddenIds = new Set(cat.hidden.ids),
    prefixes = cat.hidden.prefixes;
  const isHidden = (s) =>
    !!s &&
    (hiddenIds.has(s.id) ||
      prefixes.some((p) => s.id.startsWith(p)) ||
      (cat.hidden.autopilot && !!s.auto));
  const idHidden = (id) => hiddenIds.has(id) || prefixes.some((p) => id.startsWith(p));
  // Fields the browser is never given: they describe how the lab is built, not what a learner does with it.
  const strip = (s) => ({
    id: s.id,
    lab: s.lab,
    title: s.title,
    summary: s.summary,
    actor: s.actor,
    stateful: !!s.stateful,
    fields: s.fields,
  });

  /** Services the browser may see: hidden ones removed, developer-only fields dropped. */
  const filterServices = (list) =>
    Array.isArray(list) ? list.filter((s) => !isHidden(s)).map(strip) : [];

  /** Decides whether an API call (path after /api/v1) may go to the lab. Returns null when allowed, else { status, error }. */
  function guard(rel, method) {
    const p = rel.replace(/\?.*$/, "").replace(/\/+$/, "") || "/";
    if (method === "GET" && (p === "/services" || p === "/health")) return null; // /health is the liveness probe operators already use
    let m;
    if (method === "POST" && (m = /^\/services\/([A-Z]+-\d+)\/run$/.exec(p)))
      return idHidden(m[1]) ? { status: 403, error: "This feature is not available." } : null;
    if (method === "GET" && p === "/workspace") return null;
    if (method === "GET" && (m = /^\/workspace\/([A-Z]+-\d+)$/.exec(p)))
      return idHidden(m[1]) ? { status: 403, error: "This feature is not available." } : null;
    if ((method === "GET" || method === "POST") && p.startsWith("/public/esign/")) return null; // employer signing link: token-protected, no sign-in
    return { status: 403, error: "This is not available through the lab." };
  }

  /** Serves a UI file. Returns false when the request should go to the lab itself (the employer signing page). */
  function serve(req, res, rel) {
    if (rel === "/sign.html") return false;
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      res.end();
      return true;
    }
    const clean =
      rel === "/" || rel === ""
        ? "index.html"
        : normalize(rel.slice(1)).replace(/^(\.\.[/\\])+/, "");
    let full = join(root, clean);
    if (!full.startsWith(root + sep)) full = join(root, "index.html");
    if (!existsSync(full) || statSync(full).isDirectory()) {
      if (extname(clean)) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end('{"error":"not found"}');
        return true;
      }
      full = join(root, "index.html");
    }
    const type = mime[extname(full)] || "application/octet-stream";
    let body = readFileSync(full);
    if (type.startsWith("text/html")) {
      let t = body.toString("utf8");
      t = /<\/head>/i.test(t) ? t.replace(/<\/head>/i, `${inject}</head>`) : t + inject;
      body = Buffer.from(t);
    }
    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": body.length,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...(type.startsWith("text/html")
        ? {
            "Content-Security-Policy": csp,
            "X-Frame-Options": "SAMEORIGIN",
            "Cross-Origin-Opener-Policy": "same-origin",
          }
        : {}),
    });
    res.end(req.method === "HEAD" ? undefined : body);
    return true;
  }
  return { base, catalogue: cat, isHidden, idHidden, filterServices, guard, serve };
}
