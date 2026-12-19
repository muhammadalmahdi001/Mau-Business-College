// A20 — writes docs/ROUTE_MAP.md: every backend route file with its mount path(s) and route count, and every frontend page
// with its URL and allowed roles. An agent reads this one file instead of searching the repo.
//   node backend/scripts/gen-route-map.mjs        (also: npm run docs:routemap in backend/)
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { inventory } from "./route-inventory.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const rows = inventory();
const byFile = new Map();
for (const r of rows) {
  const e = byFile.get(r.file) ?? { mounts: new Set(), n: 0, guards: {} };
  e.mounts.add(r.path.split("/").slice(0, 3).join("/"));
  e.n++;
  e.guards[r.guard] = (e.guards[r.guard] ?? 0) + 1;
  byFile.set(r.file, e);
}
let md = `# Route map (generated — run \`npm run docs:routemap\` in backend/)\n\n## Backend: file -> mount -> routes (guards: role/auth/public)\n| File (backend/src/routes) | Mount | Routes | Guards |\n|---|---|---|---|\n`;
for (const [file, e] of [...byFile].sort((a, b) => a[0].localeCompare(b[0]))) {
  md += `| ${file} | ${[...e.mounts].join(", ")} | ${e.n} | ${Object.entries(e.guards)
    .map(([g, n]) => `${g}:${n}`)
    .join(" ")} |\n`;
}
// frontend pages: <Route path="/x" element={<Comp />} /> + lazy imports
const app = readFileSync(join(root, "frontend/src/App.tsx"), "utf8");
const files = new Map(
  [...app.matchAll(/(?:const|import)\s+(\w+)\s*=\s*lazy\(\(\)\s*=>\s*import\("([^"]+)"\)/g)].map(
    (m) => [m[1], m[2]],
  ),
);
for (const m of app.matchAll(/import\s+(\w+)\s+from\s+"(\.\/pages\/[^"]+)"/g))
  files.set(m[1], m[2]);
const access = readFileSync(join(root, "frontend/src/lib/role-access.ts"), "utf8");
const roleLine = (p) => {
  const l = (access.split("\n").find((x) => x.trim().startsWith(`"${p}":`)) ?? "").trim();
  return l.replace(/^"[^"]+":\s*/, "").replace(/,$/, "");
};
md += `\n## Frontend: URL -> page file -> roles (from lib/role-access.ts; blank = default portal rule)\n| URL | Page | Roles |\n|---|---|---|\n`;
for (const m of app.matchAll(/<Route\s+path="([^"]+)"\s+element=\{<(\w+)[^>]*\/>\}/g)) {
  const f = files.get(m[2]);
  md += `| ${m[1]} | ${f ? f.replace("./", "frontend/src/").replace(/\.\.\//, "frontend/src/") : m[2]} | ${roleLine(m[1])} |\n`;
}
writeFileSync(join(root, "docs/ROUTE_MAP.md"), md);
console.log(
  `docs/ROUTE_MAP.md: ${byFile.size} route files, ${rows.length} routes, ${(md.length / 1024).toFixed(1)} KB`,
);
