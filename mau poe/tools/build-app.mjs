import { fileURLToPath } from "node:url";
// Bundles the learner app (src/frontend/app) into dist/ with esbuild. Fonts referenced from fonts.css are copied next to the CSS.
import { cpSync, copyFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const { build } = (() => {
  for (const base of [undefined, "/opt/npm-tools/node_modules/"]) {
    try {
      return req(base ? base + "esbuild" : "esbuild");
    } catch {
      /* next */
    }
  }
  throw new Error("esbuild not found: run npm install");
})();
const root = fileURLToPath(new URL("../", import.meta.url));
const out = `${root}dist-app`;
mkdirSync(out, { recursive: true });
const nodePaths = (process.env.NODE_PATH ?? "/opt/npm-tools/node_modules")
  .split(":")
  .filter(Boolean);
await build({
  entryPoints: { app: `${root}src/frontend/app/main.tsx` },
  bundle: true,
  outdir: out,
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  minify: !process.env.POE_DEV,
  sourcemap: true,
  loader: { ".css": "css", ".woff2": "file", ".woff": "file" },
  assetNames: "assets/[name]-[hash]",
  nodePaths,
  define: {
    "process.env.NODE_ENV": '"production"',
    __POE_API_ORIGIN__: JSON.stringify((process.env.POE_API_ORIGIN ?? "").replace(/\/+$/, "")),
  },
  logLevel: "info",
  legalComments: "none",
});
copyFileSync(`${root}src/frontend/app/index.html`, `${out}/index.html`);
console.log("app built into dist-app/");
