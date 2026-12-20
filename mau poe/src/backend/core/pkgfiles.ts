import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseCsv } from "./csv";

/**
 * Locates the subsystem's own package folder (the one holding registry/, docs/, src/) so the documentation and acceptance services
 * can read the real files rather than a copy. POE_PKG_ROOT overrides; otherwise the current directory and its parents are searched.
 * Services that need these files report `PKG_NOT_FOUND` clearly when the subsystem is deployed without them (a production image
 * normally ships only dist/ and src/, so the register services accept the file contents as input too).
 */
export function pkgRoot(): string | null {
  const cands = [process.env.POE_PKG_ROOT, process.cwd()].filter(Boolean) as string[];
  for (const c of cands) {
    let d = resolve(c);
    for (let i = 0; i < 4; i++) {
      if (existsSync(join(d, "registry", "catalogue.txt")) && existsSync(join(d, "src", "backend")))
        return d;
      const up = dirname(d);
      if (up === d) break;
      d = up;
    }
  }
  return null;
}
export const readPkgFile = (rel: string): string | null => {
  const r = pkgRoot();
  if (!r) return null;
  const f = join(r, rel);
  return existsSync(f) ? readFileSync(f, "utf8") : null;
};
export const pkgFileExists = (rel: string): boolean => {
  const r = pkgRoot();
  return !!r && existsSync(join(r, rel));
};
export function listPkgFiles(rel: string, ext?: RegExp): string[] {
  const r = pkgRoot();
  if (!r) return [];
  const out: string[] = [];
  const walk = (d: string, base: string) => {
    for (const n of readdirSync(d)) {
      if (n === "node_modules" || n === ".git") continue;
      const f = join(d, n);
      const rp = base ? `${base}/${n}` : n;
      if (statSync(f).isDirectory()) walk(f, rp);
      else if (!ext || ext.test(n)) out.push(rp);
    }
  };
  const start = join(r, rel);
  if (existsSync(start)) walk(start, rel);
  return out.sort();
}

export interface RegisterRow {
  code: string;
  ns: string;
  feature: string;
  status: "BUILT" | "BLACK" | "PARTIAL" | "UNBUILT";
  service: string;
  roles: string;
  tests: number;
  ui: string;
  note: string;
  batch: string;
}
/** Reads registry/feature-register.csv exactly as written by tools/build_register.py. */
export function parseRegisterCsv(text: string): RegisterRow[] {
  const rows = parseCsv(text);
  const hdr = rows.shift() ?? [];
  const ix = (n: string) => hdr.indexOf(n);
  return rows.map((r) => ({
    code: r[ix("Code")],
    ns: r[ix("Namespace")],
    feature: r[ix("Feature")],
    status: r[ix("Status")] as RegisterRow["status"],
    service: r[ix("Service file")],
    roles: r[ix("Allowed roles")],
    tests: Number(r[ix("Passing tests")] || 0),
    ui: r[ix("UI components")],
    note: r[ix("Note")],
    batch: r[ix("Batch")],
  }));
}
export interface CatalogueEntry {
  code: string;
  ns: string;
  title: string;
  nsTitle: string;
}
/** Reads registry/catalogue.txt: `## NS|Title` headings followed by one feature per line; codes are numbered in order. */
export function parseCatalogue(text: string): CatalogueEntry[] {
  const out: CatalogueEntry[] = [];
  let ns = "",
    nsTitle = "",
    n = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("## ")) {
      [ns, nsTitle] = line.slice(3).split("|");
      n = 0;
    } else if (line.trim()) {
      n++;
      out.push({
        code: `POE-${ns}-${String(n).padStart(3, "0")}`,
        ns,
        title: line.trim(),
        nsTitle,
      });
    }
  }
  return out;
}
