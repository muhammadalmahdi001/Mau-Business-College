// Shared by audit-routes.mjs and gen-openapi.mjs: statically lists every Express route with its guard and handler text.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../src/", import.meta.url));
export function inventory() {
  const idx = readFileSync(join(root, "index.ts"), "utf8");
  const mounts = new Map(
    [...idx.matchAll(/app\.use\(\s*"([^"]+)"\s*,\s*(?:[\w.()\s,]*?,\s*)?(\w+Router)\s*\)/g)].map(
      (m) => [m[2], m[1]],
    ),
  );
  const importFile = new Map(
    [...idx.matchAll(/import\s*\{\s*(\w+Router)\s*\}\s*from\s*"\.\/routes\/([\w-]+)\.js"/g)].map(
      (m) => [m[2], m[1]],
    ),
  );
  // A20 (DEV002): default-exported routers (`import fooRouter from "./routes/foo.js"`) and routers whose local variable is
  // not called *Router (e.g. `const router = Router()`) were silently missing from the inventory and from openapi.json.
  for (const m of idx.matchAll(/import\s+(\w+)\s+from\s+"\.\/routes\/([\w-]+)\.js"/g))
    if (!importFile.has(m[2])) importFile.set(m[2], m[1]);
  const importNames = new Map();
  for (const m of idx.matchAll(
    /import\s+(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*"\.\/routes\/([\w-]+)\.js"/g,
  )) {
    const list = importNames.get(m[3]) ?? [];
    if (m[1]) list.push(m[1]);
    for (const part of (m[2] ?? "").split(",")) {
      const n = part
        .trim()
        .split(/\s+as\s+/)
        .pop();
      if (n) list.push(n);
    }
    importNames.set(m[3], list);
  }
  // Nested mounts: a route file that `parent.use(childRouter)` (optionally with a path) inherits the parent's mount path, so
  // routers that are never mounted directly in index.ts (e.g. workflow-engine.ts inside workflowsRouter) are still inventoried.
  const nestedBase = new Map();
  for (const pf of readdirSync(join(root, "routes")).filter((x) => x.endsWith(".ts"))) {
    const pStem = pf.replace(".ts", "");
    const pMounted = (importNames.get(pStem) ?? []).filter((n) => mounts.has(n));
    if (!pMounted.length) continue;
    const base = mounts.get(pMounted[0]);
    const psrc = readFileSync(join(root, "routes", pf), "utf8");
    for (const u of psrc.matchAll(/\w+\.use\(\s*(?:"([^"]*)"\s*,\s*)?(\w+)\s*\)/g)) {
      const imp = psrc.match(
        new RegExp(`import\\s*\\{[^}]*\\b${u[2]}\\b[^}]*\\}\\s*from\\s*"\\./([\\w-]+)\\.js"`),
      );
      if (imp && !nestedBase.has(imp[1])) nestedBase.set(imp[1], base + (u[1] ?? ""));
    }
  }
  const rows = [];
  for (const f of readdirSync(join(root, "routes")).filter((f) => f.endsWith(".ts"))) {
    const src = readFileSync(join(root, "routes", f), "utf8");
    // A20 (DEV002): a file can export several routers (attendanceRouter + timetableRouter ...), each mounted on its own path.
    const stem = f.replace(".ts", "");
    const names = importNames.get(stem) ?? [];
    const mountedNames = names.filter((n) => mounts.has(n));
    const localVars = [
      ...new Set(
        [...src.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:express\.)?Router\(/g)].map((x) => x[1]),
      ),
    ];
    const alias = new Map(
      [...src.matchAll(/(?:export\s+)?const\s+(\w+)\s*=\s*(\w+)\s*;/g)].map((x) => [x[1], x[2]]),
    );
    const pairs = [];
    for (const v of localVars) {
      const exported = mountedNames.filter((n) => n === v || alias.get(n) === v);
      if (exported.length) for (const n of exported) pairs.push([v, mounts.get(n)]);
      else
        pairs.push([
          v,
          mountedNames.length === 1
            ? mounts.get(mountedNames[0])
            : (nestedBase.get(stem) ?? "(unmounted)"),
        ]);
    }
    if (!pairs.length) for (const n of mountedNames) pairs.push([n, mounts.get(n)]);
    const bundles = [...src.matchAll(/const\s+(\w+)\s*=\s*\[([^\]]*requireAuth[^\]]*)\]/g)].map(
      (b) => [b[1], /requireRole|requireInsight/.test(b[2]) ? "role" : "auth"],
    );
    const starts = [];
    for (const [v, b] of pairs)
      for (const m of src.matchAll(
        new RegExp(`\\b${v}\\.(get|post|put|patch|delete)\\(\\s*("[^"]*"|\`[^\`]*\`)`, "g"),
      )) {
        m.base = b;
        starts.push(m);
      }
    // A33: routes registered through the `ep(router, "get", "/path", ROLES, schema, handler)` helper in routes/a33-route-kit.ts (it always applies requireAuth, and requireRole when ROLES is not []).
    for (const [v, b] of pairs)
      for (const m of src.matchAll(
        new RegExp(
          `\\bep\\(\\s*${v}\\s*,\\s*"(get|post|put|delete)"\\s*,\\s*("[^"]*")\\s*,\\s*([^,]+),`,
          "g",
        ),
      )) {
        m.base = b;
        m.ep = m[3].trim() === "[]" ? "auth" : "role";
        starts.push(m);
      }
    starts.sort((x, y) => x.index - y.index);
    starts.forEach((m, i) => {
      const end = starts[i + 1]?.index ?? src.length;
      const text = src.slice(m.index, Math.min(end, m.index + 6000));
      const tail = src.slice(m.index, m.index + 900);
      const cut = tail.search(
        /async\s*\(|\(\s*\w*\s*(?::\s*[\w.<>]+)?\s*,?\s*\w*\s*(?::\s*[\w.<>]+)?\)\s*=>/,
      );
      const chain = cut > 0 ? tail.slice(0, cut) : tail.slice(0, 300);
      const bundle = bundles.find(([n]) => new RegExp(`\\b${n}\\b`).test(chain));
      const guard = m.ep
        ? m.ep
        : bundle
          ? bundle[1]
          : /requireRole|requirePermission|requireAdmin|requireInsight/.test(chain)
            ? "role"
            : /requireAuth/.test(chain)
              ? "auth"
              : /requireApiKey|verifySignature|x-metrics-token|webhook/i.test(chain + m[2])
                ? "signed/token"
                : "NONE";
      const path = (m.base + m[2].slice(1, -1)).replace(/\/$/, "");
      rows.push({
        method: m[1].toUpperCase(),
        path,
        file: f,
        guard,
        text,
        params: [...path.matchAll(/:(\w+)/g)].map((x) => x[1]),
      });
    });
  }
  return rows;
}
