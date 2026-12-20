import { defineService } from "../../core/service";
import { sha256Hex } from "../../core/hash";

export interface MigrationFile {
  name: string;
  sql: string;
  appliedSha256?: string;
}
export interface MigrationVerifyOutput {
  ok: boolean;
  problems: string[];
  warnings: string[];
  checksums: Record<string, string>;
}

const DESTRUCTIVE = /\b(DROP\s+(TABLE|COLUMN|SCHEMA)|TRUNCATE|DELETE\s+FROM\s+\w[\w.]*\s*(;|$))/i;

/** Verifies migration files before deployment: ordered, gapless numbering, applied checksums unchanged, destructive statements explicitly allowed, and idempotency guards present. */
export default defineService<{ migrations: MigrationFile[] }, MigrationVerifyOutput>(
  {
    code: "POE-OPS-015",
    name: "Support database migration verification",
    roles: ["system_admin", "qa_officer", "auditor"],
  },
  ({ migrations }) => {
    const problems: string[] = [];
    const warnings: string[] = [];
    const checksums: Record<string, string> = {};
    const up = migrations
      .filter((m) => /\.up\.sql$/.test(m.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    up.forEach((m, i) => {
      const n = /^(\d{3,})_/.exec(m.name)?.[1];
      if (!n) problems.push(`${m.name}: name must start with a number like 001_`);
      else if (+n !== i + 1)
        problems.push(
          `${m.name}: expected migration number ${String(i + 1).padStart(n.length, "0")}`,
        );
      const sum = sha256Hex(m.sql);
      checksums[m.name] = sum;
      if (m.appliedSha256 && m.appliedSha256 !== sum)
        problems.push(`${m.name}: file changed after it was applied; add a new migration instead`);
      const code = m.sql.replace(/--.*$/gm, "");
      if (DESTRUCTIVE.test(code) && !/--\s*allow-destructive/i.test(m.sql))
        problems.push(`${m.name}: destructive statement without an '-- allow-destructive' marker`);
      if (
        /CREATE\s+(TABLE|INDEX)\s+(?!IF NOT EXISTS)/i.test(code) &&
        !/BEGIN\s*;/i.test(code) &&
        !/--\s*transactional/i.test(m.sql)
      )
        warnings.push(`${m.name}: not guarded by IF NOT EXISTS or an explicit transaction`);
      if (m.sql.trim().length === 0) problems.push(`${m.name}: empty migration`);
    });
    up.forEach((m) => {
      const down = m.name.replace(".up.sql", ".down.sql");
      if (!migrations.some((x) => x.name === down))
        warnings.push(`${m.name}: no matching down migration`);
    });
    migrations
      .filter((m) => /\.template\.sql$/.test(m.name))
      .forEach((m) =>
        warnings.push(`${m.name}: template file; adapt it before use (it is not applied)`),
      );
    return { ok: problems.length === 0, problems, warnings, checksums };
  },
);
