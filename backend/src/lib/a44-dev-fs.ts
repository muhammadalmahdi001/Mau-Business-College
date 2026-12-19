// A44 DEV — read-only access to the repository files the DEV services inspect. Every call degrades to "not available here" when the files are not deployed beside the API.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

export const backendDir = () =>
  process.env.BACKEND_DIR ? resolve(process.env.BACKEND_DIR) : process.cwd();
export const repoDir = () =>
  process.env.REPO_DIR ? resolve(process.env.REPO_DIR) : resolve(backendDir(), "..");
const roots = () => [backendDir(), repoDir()];
export function readRel(rel: string): string | null {
  for (const r of roots()) {
    const f = join(r, rel);
    if (existsSync(f) && statSync(f).isFile()) {
      try {
        return readFileSync(f, "utf8");
      } catch {
        return null;
      }
    }
  }
  return null;
}
export const existsRel = (rel: string) => roots().some((r) => existsSync(join(r, rel)));
export function walkFiles(
  rel: string,
  exts: string[],
  limit = 4000,
): { file: string; text: string }[] {
  const base = roots()
    .map((r) => join(r, rel))
    .find((p) => existsSync(p) && statSync(p).isDirectory());
  if (!base) return [];
  const out: { file: string; text: string }[] = [];
  const root = roots().find((r) => base.startsWith(r)) ?? base;
  const go = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (out.length >= limit) return;
      if (["node_modules", "dist", ".git", "coverage", "build"].includes(name)) continue;
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) go(p);
      else if (exts.some((e) => name.endsWith(e)) && st.size < 1_500_000) {
        try {
          out.push({ file: relative(root, p).replace(/\\/g, "/"), text: readFileSync(p, "utf8") });
        } catch {
          /* unreadable file is skipped */
        }
      }
    }
  };
  go(base);
  return out;
}
export const listDirs = (rel: string): string[] => {
  const base = roots()
    .map((r) => join(r, rel))
    .find((p) => existsSync(p) && statSync(p).isDirectory());
  return base
    ? readdirSync(base)
        .filter((n) => statSync(join(base, n)).isDirectory())
        .sort()
    : [];
};
export const NOT_DEPLOYED =
  "The source files are not deployed beside the API here. Run this from a repository checkout, CI, or set BACKEND_DIR and REPO_DIR.";
