import { defineService, ensure } from "../../core/service";
export interface TradeRow {
  code: string;
  title: string;
  levels: string[];
  status?: "active" | "withdrawn";
  source: string;
}
export interface TradeIndexEntry {
  code: string;
  title: string;
  levels: string[];
  status: "active" | "withdrawn";
  source: string;
}
type In =
  | { op: "import"; rows: TradeRow[]; codePattern?: string; existing?: TradeIndexEntry[] }
  | { op: "resolve"; registry: TradeIndexEntry[]; code: string; level?: string };
/**
 * Imports a trade / occupational-standard registry that the college has typed or exported from OFFICIAL NITA material, and resolves entries.
 * Nothing is built in: an empty registry stays empty. Every row must say where it came from (`source`), codes must be unique and match the
 * configured pattern, and a row that changes an existing entry's levels is reported as a conflict instead of silently overwriting it.
 */
export default defineService<
  In,
  {
    registry?: TradeIndexEntry[];
    problems?: string[];
    changes?: Array<{
      code: string;
      change: "added" | "updated" | "unchanged" | "conflict";
      detail?: string;
    }>;
    found?: boolean;
    entry?: TradeIndexEntry;
    levelSupported?: boolean;
    reason?: string;
  }
>(
  {
    code: "POE-NITA-002",
    name: "Support relevant NITA trade and occupational-standard registries",
    roles: ["programme_coordinator", "registrar", "qa_officer", "institution_admin"],
  },
  (i) => {
    if (i.op === "resolve") {
      const e = i.registry.find((r) => r.code === i.code);
      if (!e)
        return {
          found: false,
          reason: "not in the imported registry (it may not have been imported yet)",
        };
      if (e.status === "withdrawn")
        return {
          found: true,
          entry: e,
          levelSupported: false,
          reason: "this entry is marked withdrawn",
        };
      return {
        found: true,
        entry: e,
        levelSupported: i.level ? e.levels.includes(i.level) : undefined,
        reason:
          i.level && !e.levels.includes(i.level)
            ? `level ${i.level} is not listed for this entry`
            : undefined,
      };
    }
    const re = i.codePattern ? new RegExp(i.codePattern) : null;
    if (i.codePattern) ensure(i.codePattern.length <= 100, "pattern too long");
    const problems: string[] = [];
    const seen = new Set<string>();
    const reg = new Map((i.existing ?? []).map((e) => [e.code, e]));
    const changes: Array<{
      code: string;
      change: "added" | "updated" | "unchanged" | "conflict";
      detail?: string;
    }> = [];
    i.rows.forEach((r, n) => {
      const where = `row ${n + 1}`;
      if (!r.code?.trim()) return void problems.push(`${where}: code is required`);
      if (!r.title?.trim()) problems.push(`${where}: title is required`);
      if (!r.source?.trim())
        problems.push(`${where}: source (where this entry comes from) is required`);
      if (re && !re.test(r.code))
        problems.push(`${where}: code '${r.code}' does not match the configured pattern`);
      if (seen.has(r.code)) {
        problems.push(`${where}: duplicate code '${r.code}'`);
        return;
      }
      seen.add(r.code);
      const lv = [...new Set((r.levels ?? []).map((x) => x.trim()).filter(Boolean))].sort();
      const next: TradeIndexEntry = {
        code: r.code.trim(),
        title: r.title.trim(),
        levels: lv,
        status: r.status ?? "active",
        source: r.source,
      };
      const old = reg.get(next.code);
      if (!old) {
        reg.set(next.code, next);
        changes.push({ code: next.code, change: "added" });
      } else if (JSON.stringify(old.levels) !== JSON.stringify(lv))
        changes.push({
          code: next.code,
          change: "conflict",
          detail: `levels differ: had [${old.levels.join(", ")}], import has [${lv.join(", ")}]; resolve by hand`,
        });
      else if (old.title !== next.title || old.status !== next.status) {
        reg.set(next.code, next);
        changes.push({ code: next.code, change: "updated", detail: "title or status changed" });
      } else changes.push({ code: next.code, change: "unchanged" });
    });
    return {
      registry: [...reg.values()].sort((a, b) => a.code.localeCompare(b.code)),
      problems,
      changes,
    };
  },
);
