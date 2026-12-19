// Regenerates the precache list and version inside web/learner/sw.js from the files on disk.
// Run after changing anything under web/learner:  node tools/build-sw.mjs
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const root = new URL("../web/learner/", import.meta.url).pathname;
const SKIP = new Set(["sw.js"]);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const files = walk(root)
  .map((p) => path.relative(root, p).split(path.sep).join("/"))
  .filter((f) => !SKIP.has(f))
  .sort();
const hash = createHash("sha256");
for (const f of files) hash.update(f).update(fs.readFileSync(path.join(root, f)));
const version = hash.digest("hex").slice(0, 10);
const list = ["./", ...files.map((f) => `./${f}`)];

const swPath = path.join(root, "sw.js");
let sw = fs.readFileSync(swPath, "utf8");
sw = sw.replace(/\/\*VERSION\*\/[\s\S]*?\/\*END\*\//, `/*VERSION*/ '${version}' /*END*/`);
sw = sw.replace(
  /\/\*PRECACHE\*\/[\s\S]*?\/\*END\*\//,
  `/*PRECACHE*/ ${JSON.stringify(list)} /*END*/`,
);
fs.writeFileSync(swPath, sw);
console.log(`sw.js updated: version ${version}, ${list.length} precached files`);
