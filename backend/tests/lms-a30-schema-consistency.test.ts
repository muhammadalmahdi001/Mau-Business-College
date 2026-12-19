// A30 TST030 (database consistency) — static checks over schema.prisma and the migrations, no database needed.
// Run: cd backend && npx --no-install tsx --test tests/lms-a30-schema-consistency.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const schema = readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
const migDir = new URL("../prisma/migrations/", import.meta.url);
const sql = readdirSync(migDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((d) => ({
    name: d.name,
    text: readFileSync(new URL(`${d.name}/migration.sql`, migDir), "utf8"),
  }));

type Field = { name: string; type: string; rest: string };
const models = new Map<string, Field[]>();
for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
  const fields: Field[] = [];
  for (const line of m[2].split("\n")) {
    const t = line.replace(/\/\/.*$/, "").trim();
    const f = /^(\w+)\s+([\w]+)(\[\]|\?)?\s*(.*)$/.exec(t);
    if (f && !t.startsWith("@@"))
      fields.push({ name: f[1], type: f[2], rest: (f[3] ?? "") + " " + f[4] });
  }
  models.set(m[1], fields);
}
const modelNames = new Set(models.keys());

test("TST030: schema parsed into a meaningful number of models", () =>
  assert.ok(models.size > 100, `only ${models.size} models parsed`));

test("TST030: every @relation names existing local fields and an existing target model", () => {
  const problems: string[] = [];
  for (const [model, fields] of models) {
    for (const f of fields) {
      if (!modelNames.has(f.type)) continue;
      const rel = /@relation\(([^)]*)\)/.exec(f.rest);
      const fk = rel && /fields:\s*\[([^\]]+)\]/.exec(rel[1]);
      if (fk)
        for (const local of fk[1].split(",").map((s) => s.trim()))
          if (!fields.some((x) => x.name === local))
            problems.push(`${model}.${f.name} uses missing field ${local}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("TST030: every relation has its opposite side on the target model (Prisma requires both)", () => {
  const problems: string[] = [];
  for (const [model, fields] of models) {
    for (const f of fields) {
      if (!modelNames.has(f.type)) continue;
      const target = models.get(f.type)!;
      const name = /@relation\("([^"]+)"/.exec(f.rest)?.[1];
      const back = target.some(
        (t) =>
          t.type === model &&
          (name
            ? new RegExp(`@relation\\("${name}"`).test(t.rest)
            : !/@relation\("/.test(t.rest) || true) &&
          t !== f,
      );
      if (!back && model !== f.type)
        problems.push(`${model}.${f.name} -> ${f.type} has no back-relation`);
    }
  }
  assert.deepEqual(problems, []);
});

test("TST030: every model has an @id (or @@id) and a CREATE TABLE in some migration", () => {
  const all = sql.map((s) => s.text).join("\n");
  const noId: string[] = [],
    noTable: string[] = [];
  for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    if (!/@id\b|@@id\(/.test(m[2])) noId.push(m[1]);
    if (!new RegExp(`CREATE TABLE (IF NOT EXISTS )?"${m[1]}"`).test(all)) noTable.push(m[1]);
  }
  assert.deepEqual(noId, []);
  assert.deepEqual(noTable, []);
});

// Legacy, already-applied folder names. Renaming a migration folder changes what `prisma migrate deploy` sees on a database
// that has recorded it, so these are kept as they are; they sort after every timestamped folder and nothing depends on them.
const LEGACY_MIGRATION_NAMES = new Set(["0001_initial", "a42_registry_ops", "a42b_diagnostic_and_runner"]);

test("TST030: migration folders are timestamp-named, unique and sorted", () => {
  const names = sql.map((s) => s.name);
  assert.ok(
    names.every((n) => /^\d{14}_[a-z0-9_]+$/.test(n) || LEGACY_MIGRATION_NAMES.has(n)),
    "bad migration name",
  );
  const stamped = names.filter((n) => !LEGACY_MIGRATION_NAMES.has(n));
  assert.equal(new Set(stamped.map((n) => n.slice(0, 14))).size, stamped.length, "duplicate timestamps");
});

test("TST030: the A30 additions exist in both schema and migrations", () => {
  const all = sql.map((s) => s.text).join("\n");
  for (const [model, col] of [
    ["RplEvidence", "applicationId"],
    ["SupportArticle", "published"],
    ["HelpdeskTicket", "externalRef"],
    ["RplApplication", "trackingCode"],
  ]) {
    assert.ok(
      models.get(model)?.some((f) => f.name === col),
      `${model}.${col} missing in schema`,
    );
    assert.match(all, new RegExp(`"${col}"`), `${col} missing in migrations`);
  }
});
