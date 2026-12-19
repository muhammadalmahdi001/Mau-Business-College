// @ts-check
// Shared by the preservation gate, the upstream-update diff, the release builder and the mono-repo merge kit: compares a vbl/ or vtl/ tree
// with the SHA-256 manifest of the ORIGINAL archive. Pure functions, no writes.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative } from "node:path";
export const MANIFESTS = {
  vbl: "SHA256_MANIFEST_VBL_ORIGINAL.txt",
  vtl: "SHA256_MANIFEST_VTL_ORIGINAL.txt",
};
export const walkFiles = (d) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walkFiles(join(d, e.name)) : [join(d, e.name)],
  );
export const sha256File = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
export function loadManifest(file) {
  return new Map(
    readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const m = /^([a-f0-9]{64})\s+\.\/(.*)$/.exec(l);
        return [m[2], m[1]];
      }),
  );
}
/** Compares `treeDir` with the manifest of subsystem `name` found under `<root>/documentation/feature-inventory`. */
export function compareTree(root, name, treeDir = join(root, name)) {
  const want = loadManifest(join(root, "documentation", "feature-inventory", MANIFESTS[name])),
    have = new Set(
      existsSync(treeDir)
        ? walkFiles(treeDir).map((f) => relative(treeDir, f).split("\\").join("/"))
        : [],
    );
  const missing = [],
    modified = [],
    extra = [];
  for (const [p, h] of want) {
    if (!have.has(p)) missing.push(p);
    else if (sha256File(join(treeDir, p)) !== h) modified.push(p);
  }
  for (const p of have) if (!want.has(p)) extra.push(p);
  return {
    original_files: want.size,
    present_files: have.size,
    identical: want.size - missing.length - modified.length,
    missing,
    modified,
    extra,
  };
}
export const checkRoot = (root) => {
  const subsystems = { vbl: compareTree(root, "vbl"), vtl: compareTree(root, "vtl") };
  return {
    ok: Object.values(subsystems).every((s) => !s.missing.length && !s.modified.length),
    subsystems,
  };
};
