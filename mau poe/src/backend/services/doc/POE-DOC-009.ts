import { defineService } from "../../core/service";
import { readPkgFile } from "../../core/pkgfiles";
import { sourceFiles, table, type SrcFile } from "../../core/srcscan";

export interface ConfigItem {
  kind:
    | "environment variable"
    | "stored setting"
    | "runtime option"
    | "feature flag"
    | "integration";
  name: string;
  usedIn: string[];
  detail: string;
}

/** Finds every setting the code reads, from the code itself, so the documentation cannot drift from what the software does. */
export function scanConfig(files: SrcFile[]): ConfigItem[] {
  const items = new Map<string, ConfigItem>();
  const add = (kind: ConfigItem["kind"], name: string, file: string, detail = "") => {
    const k = `${kind}|${name}`;
    const cur = items.get(k);
    if (cur) {
      if (!cur.usedIn.includes(file)) cur.usedIn.push(file);
      if (!cur.detail && detail) cur.detail = detail;
    } else items.set(k, { kind, name, usedIn: [file], detail });
  };
  for (const f of files) {
    const t = f.text;
    for (const m of t.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g))
      add("environment variable", m[1], f.path);
    for (const m of t.matchAll(/C\.config\s*,\s*'([a-z][\w:.-]*)'/g))
      add("stored setting", `config / ${m[1]}`, f.path);
    for (const m of t.matchAll(
      /(?:loadIntegration|callIntegration(?:Raw)?)(?:<[^()]*?>)?\(\s*rt\s*,\s*'([a-z_]+)'/g,
    ))
      add("integration", m[1], f.path, `configured as admin.config / integration:${m[1]}`);
    for (const m of t.matchAll(/features\??\.\s*([a-zA-Z_]\w*)|features\[\s*'([\w-]+)'\s*\]/g))
      add("feature flag", m[1] ?? m[2], f.path);
    if (/runtime\/types\.ts$/.test(f.path)) {
      const blk = /export interface RuntimeConfig \{([\s\S]*?)\n\}/.exec(t)?.[1] ?? "";
      for (const m of blk.matchAll(/^\s*(\w+)\??:\s*([^;\n]+);?\s*(?:\/\/\s*(.*))?$/gm))
        add("runtime option", m[1], f.path, `${m[2].trim()}${m[3] ? ` — ${m[3]}` : ""}`);
    }
  }
  return [...items.values()]
    .map((x) => ({ ...x, usedIn: x.usedIn.sort() }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

export function configMarkdown(items: ConfigItem[]): string {
  const L = [
    "# Configuration reference (POE-DOC-009)",
    "",
    "Generated from the source by `POE-DOC-009`. Do not edit by hand; run it again after a change. Every row is something the code actually reads.",
    "",
  ];
  for (const kind of [
    "environment variable",
    "runtime option",
    "stored setting",
    "integration",
    "feature flag",
  ] as const) {
    const rows = items.filter((x) => x.kind === kind);
    L.push(`## ${kind[0].toUpperCase()}${kind.slice(1)}s (${rows.length})`, "");
    if (!rows.length) {
      L.push("None found.", "");
      continue;
    }
    L.push(
      table(
        ["Name", "Read in", "Notes"],
        rows.map((x) => [
          `\`${x.name}\``,
          x.usedIn.slice(0, 4).join(", ") +
            (x.usedIn.length > 4 ? ` (+${x.usedIn.length - 4})` : ""),
          x.detail,
        ]),
      ),
      "",
    );
  }
  return L.join("\n");
}

type In =
  | { op: "generate"; files?: SrcFile[] }
  | { op: "check"; files?: SrcFile[]; current?: string };
/**
 * Produces the configuration documentation from the code. `generate` returns the Markdown and the list of settings. `check` compares
 * docs/CONFIGURATION.md with what the code reads and lists every setting that is undocumented or documented but no longer read.
 */
export default defineService<
  In,
  {
    markdown?: string;
    items?: ConfigItem[];
    upToDate?: boolean;
    undocumented?: string[];
    stale?: string[];
  }
>(
  {
    code: "POE-DOC-009",
    name: "Produce configuration documentation",
    roles: ["system_admin", "institution_admin", "qa_officer", "programme_coordinator"],
  },
  (i) => {
    const items = scanConfig(sourceFiles(i.files));
    const markdown = configMarkdown(items);
    if (i.op === "generate") return { markdown, items };
    const cur = i.current ?? readPkgFile("docs/CONFIGURATION.md") ?? "";
    const names = new Set([...cur.matchAll(/^\|\s*`([^`]+)`/gm)].map((m) => m[1]));
    const code = new Set(items.map((x) => x.name));
    const undocumented = [...code].filter((n) => !names.has(n)).sort();
    const stale = [...names].filter((n) => !code.has(n)).sort();
    return { upToDate: !undocumented.length && !stale.length && !!cur, undocumented, stale, items };
  },
);
