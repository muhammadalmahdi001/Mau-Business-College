import { defineService } from "../../core/service";
import { sha256Hex } from "../../core/hash";

export interface MigrationFile {
  name: string;
  sql: string;
}
export interface Applied {
  name: string;
  checksum: string;
}
export interface PlanOut {
  toApply: string[];
  drift: Array<{ name: string; reason: string }>;
  problems: string[];
  warnings: Array<{ name: string; warning: string }>;
  checksums: Record<string, string>;
}

const NAME = /^(\d{3,})_([a-z0-9_]+)\.(up|down)\.sql$/;
const RISKY: Array<[RegExp, string]> = [
  [/\bdrop\s+table\s+(?!if\s+exists)/i, "DROP TABLE without IF EXISTS"],
  [/\btruncate\b/i, "TRUNCATE in a migration"],
  [/\bdelete\s+from\s+[\w."]+\s*(;|$)/im, "DELETE without WHERE"],
  [/\balter\s+table[^;]*\bdrop\s+column\b/i, "drops a column (data loss)"],
  [
    /\bcreate\s+index\s+(?!concurrently|if\s+not\s+exists)/i,
    "CREATE INDEX without CONCURRENTLY/IF NOT EXISTS (locks the table)",
  ],
  [
    /\balter\s+table[^;]*\badd\s+column[^;]*\bnot\s+null\b(?![^;]*\bdefault\b)/i,
    "adds a NOT NULL column with no default (fails on existing rows)",
  ],
];

/** Plans which migrations to run: ordered by number, checksum-compared with what was applied (edited history = drift), paired with down scripts, risky statements flagged. Pure: it reads nothing and runs nothing. */
export default defineService<
  { files: MigrationFile[]; applied: Applied[]; requireDown?: boolean },
  PlanOut
>(
  {
    code: "POE-AUTO-024",
    name: "Plan database migrations with drift and risk detection",
    roles: ["system_admin", "institution_admin"],
  },
  ({ files, applied, requireDown = true }) => {
    const problems: string[] = [];
    const drift: PlanOut["drift"] = [];
    const warnings: PlanOut["warnings"] = [];
    const checksums: Record<string, string> = {};
    const ups = new Map<number, MigrationFile>();
    const downs = new Set<number>();
    for (const f of files) {
      const m = NAME.exec(f.name);
      if (!m) {
        problems.push(`'${f.name}' does not match NNN_name.up.sql / .down.sql`);
        continue;
      }
      const n = Number(m[1]);
      checksums[f.name] = sha256Hex(f.sql.replace(/\r\n/g, "\n").trim());
      if (m[3] === "down") downs.add(n);
      else {
        if (ups.has(n)) problems.push(`two up migrations share number ${m[1]}`);
        ups.set(n, f);
      }
    }
    const nums = [...ups.keys()].sort((a, b) => a - b);
    for (let i = 1; i < nums.length; i++)
      if (nums[i] !== nums[i - 1] + 1)
        problems.push(`gap in numbering between ${nums[i - 1]} and ${nums[i]}`);
    if (requireDown)
      for (const n of nums) if (!downs.has(n)) problems.push(`migration ${n} has no down script`);
    const done = new Map(applied.map((a) => [a.name, a.checksum]));
    for (const [name, sum] of done) {
      if (!(name in checksums))
        drift.push({ name, reason: "applied but the file no longer exists" });
      else if (checksums[name] !== sum)
        drift.push({ name, reason: "file changed after it was applied" });
    }
    let seenPending = false;
    const toApply: string[] = [];
    for (const n of nums) {
      const f = ups.get(n)!;
      if (done.has(f.name)) {
        if (seenPending) problems.push(`${f.name} is applied but an earlier migration is not`);
        continue;
      }
      seenPending = true;
      toApply.push(f.name);
      for (const [re, w] of RISKY) if (re.test(f.sql)) warnings.push({ name: f.name, warning: w });
    }
    return { toApply, drift, problems, warnings, checksums };
  },
);
