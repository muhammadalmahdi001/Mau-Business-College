// A44 DEV028 — database migration rollback planning: reads each migration.sql, writes the reverse statements (drop table, index, column, constraint, type), lists what cannot be undone, and builds a rollback script back to a chosen migration.
import { downSql, migrationOrderProblems } from "./a44-dev-rules.js";
import { readRel, listDirs, NOT_DEPLOYED } from "./a44-dev-fs.js";
import { fail, audit, mustBeDev, type Actor } from "./a44-kit.js";

export const migrations = () => listDirs("prisma/migrations").filter((n) => /^\d/.test(n) || true);
export function planFor(name: string) {
  const up = readRel(`prisma/migrations/${name}/migration.sql`);
  if (up == null) return null;
  const d = downSql(up);
  return {
    name,
    statements: up.split(";").filter((s) => s.trim()).length,
    down: d.sql,
    irreversible: d.irreversible,
    reversible: d.irreversible.length === 0,
  };
}
export async function plan(actor: Actor, name: string) {
  mustBeDev(actor);
  const p = planFor(name);
  if (!p) return fail(404, "Migration not found here.");
  return p;
}
/** Script that undoes every migration newer than `target`, newest first. */
export async function rollbackScript(actor: Actor, target: string) {
  mustBeDev(actor);
  const all = migrations();
  if (!all.length) return fail(503, NOT_DEPLOYED);
  const i = all.indexOf(target);
  if (i < 0) return fail(404, "Target migration not found.");
  const newer = all.slice(i + 1).reverse();
  const parts: string[] = ["BEGIN;"];
  const blockers: string[] = [];
  for (const n of newer) {
    const p = planFor(n);
    if (!p) continue;
    if (!p.reversible) blockers.push(...p.irreversible.map((x) => `${n}: ${x}`));
    parts.push(
      `-- undo ${n}`,
      p.down,
      `DELETE FROM "_prisma_migrations" WHERE migration_name = '${n.replace(/'/g, "''")}';`,
    );
  }
  parts.push("COMMIT;");
  await audit(actor.id, "dev.rollback_script", "Migration", target, {
    undo: newer.length,
    blockers: blockers.length,
  });
  return {
    target,
    undo: newer.length,
    script: parts.join("\n"),
    blockers,
    safe: blockers.length === 0,
  };
}
export async function audit_(actor: Actor) {
  mustBeDev(actor);
  const names = migrations();
  if (!names.length) return { available: false, note: NOT_DEPLOYED };
  const plans = names
    .map((n) => planFor(n))
    .filter((p): p is NonNullable<ReturnType<typeof planFor>> => !!p);
  return {
    available: true,
    migrations: names.length,
    reversible: plans.filter((p) => p.reversible).length,
    irreversible: plans
      .filter((p) => !p.reversible)
      .map((p) => ({ name: p.name, reasons: p.irreversible })),
    orderProblems: migrationOrderProblems(names),
  };
}
export { audit_ as auditAll };
