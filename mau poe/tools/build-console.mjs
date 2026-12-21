import { fileURLToPath } from "node:url";
// Bundles the standalone console (src/frontend/console) into dist/ with esbuild. React comes from node_modules (or NODE_PATH).
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
// esbuild is a devDependency; fall back to the shared tools directory when it is not installed locally.
const req = createRequire(import.meta.url);
const { build } = (() => {
  for (const base of [undefined, "/opt/npm-tools/node_modules/"]) {
    try {
      return req(base ? base + "esbuild" : "esbuild");
    } catch {
      /* try next */
    }
  }
  throw new Error("esbuild not found: run npm install");
})();
const root = fileURLToPath(new URL("../", import.meta.url));
mkdirSync(`${root}dist`, { recursive: true });
const nodePaths = (process.env.NODE_PATH ?? "/opt/npm-tools/node_modules")
  .split(":")
  .filter(Boolean);
await build({
  entryPoints: { console: `${root}src/frontend/console/main.tsx` },
  bundle: true,
  outdir: `${root}dist`,
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  minify: true,
  sourcemap: true,
  loader: { ".css": "css" },
  nodePaths,
  define: {
    "process.env.NODE_ENV": '"production"',
    __POE_API_BASE__: JSON.stringify((process.env.POE_API_BASE ?? "").replace(/\/+$/, "")),
  },
  logLevel: "info",
  legalComments: "none",
});
copyFileSync(`${root}src/frontend/console/index.html`, `${root}dist/index.html`);
console.log("console built into dist/");
