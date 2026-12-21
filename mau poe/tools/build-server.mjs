import { fileURLToPath } from "node:url";
// Bundles the server (src/backend/runtime/main.ts) into one file, dist-server/main.mjs, so production runs plain `node` with no
// TypeScript runtime and no dev dependencies. Optional browser tooling (playwright) stays external and is only loaded when used.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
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
const out = `${root}dist-server`;
mkdirSync(out, { recursive: true });
const result = await build({
  entryPoints: { main: `${root}src/backend/runtime/main.ts` },
  bundle: true,
  outdir: out,
  outExtension: { ".js": ".mjs" },
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  minify: false,
  logLevel: "info",
  metafile: true,
  external: ["playwright", "playwright-core", "pg-native", "react", "react-dom"],
  // ES modules have no require() or __filename; some bundled code expects them.
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __fu } from 'node:url'; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url);",
  },
});
writeFileSync(`${out}/package.json`, JSON.stringify({ type: "module" }));
const kb = Math.round(
  Object.values(result.metafile.outputs).reduce((n, o) => n + o.bytes, 0) / 1024,
);
console.log(`server built into dist-server/ (${kb} KB)`);
