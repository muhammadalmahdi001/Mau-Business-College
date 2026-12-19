// A20 (DEV012) — static migration validation: every model and scalar column in schema.prisma must be created by some
// migration (CREATE TABLE / ADD COLUMN), and no migration may add a column twice. Needs no database.
//   node scripts/check-migrations.mjs            exit 1 on any gap
//   node scripts/check-migrations.mjs --json     machine-readable
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../prisma/", import.meta.url));

export function parseSchema(text) {
  const enums = new Set([...text.matchAll(/^enum\s+(\w+)\s*\{/gm)].map((m) => m[1]));
  const models = new Map();
  for (const m of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const table = (m[2].match(/@@map\("([^"]+)"\)/) ?? [])[1] ?? m[1];
    const cols = [];
    for (const raw of m[2].split("\n")) {
      const line = raw.replace(/\/\/.*$/, "").trim();
      if (!line || line.startsWith("@@") || line.startsWith("@")) continue;
      const f = line.match(/^(\w+)\s+([A-Za-z]+)(\[\])?(\?)?(.*)$/);
      if (!f) continue;
      const [, name, type, list, , rest] = f;
      if (list) continue; // relation lists / scalar lists handled by the relation side
      const scalar =
        [
          "String",
          "Int",
          "BigInt",
          "Float",
          "Decimal",
          "Boolean",
          "DateTime",
          "Json",
          "Bytes",
        ].includes(type) || enums.has(type);
      if (!scalar) continue; // relation field
      const mapped = (rest.match(/@map\("([^"]+)"\)/) ?? [])[1] ?? name;
      cols.push(mapped);
    }
    models.set(m[1], { table, cols });
  }
  return models;
}

export function parseMigrations(sqls) {
  const tables = new Map(); // table -> Set(columns)
  const dupes = [];
  for (const { dir, sql } of sqls) {
    const clean = sql.replace(/--.*$/gm, "");
    for (const m of clean.matchAll(
      /CREATE TABLE\s+(?:IF NOT EXISTS\s+)?"([^"]+)"\s*\(([\s\S]*?)(?:\n\s*\)|\))\s*;/g,
    )) {
      const set = tables.get(m[1]) ?? new Set();
      for (const line of m[2].split("\n").flatMap((l) => l.split(/,\s*(?=")/))) {
        const c = line.trim().match(/^"([^"]+)"\s+"?[A-Za-z]/);
        if (c) set.add(c[1]);
      }
      tables.set(m[1], set);
    }
    for (const m of clean.matchAll(/ALTER TABLE\s+"([^"]+)"([\s\S]*?);/g)) {
      const set = tables.get(m[1]) ?? new Set();
      for (const c of m[2].matchAll(/ADD COLUMN\s+(?:IF NOT EXISTS\s+)?"([^"]+)"/g)) {
        if (set.has(c[1]) && !/IF NOT EXISTS/i.test(m[2]))
          dupes.push(`${dir}: ${m[1]}.${c[1]} added twice`);
        set.add(c[1]);
      }
      for (const c of m[2].matchAll(/DROP COLUMN\s+(?:IF EXISTS\s+)?"([^"]+)"/g)) set.delete(c[1]);
      tables.set(m[1], set);
    }
    for (const m of clean.matchAll(/DROP TABLE\s+(?:IF EXISTS\s+)?"([^"]+)"/g)) tables.delete(m[1]);
  }
  return { tables, dupes };
}

export function compare(models, { tables, dupes }) {
  const missingTables = [],
    missingColumns = [];
  for (const [name, { table, cols }] of models) {
    const have = tables.get(table);
    if (!have) {
      missingTables.push(table);
      continue;
    }
    for (const c of cols) if (!have.has(c)) missingColumns.push(`${table}.${c}`);
  }
  return { missingTables, missingColumns, dupes };
}

export function run() {
  const schema = readFileSync(join(root, "schema.prisma"), "utf8");
  const dirs = readdirSync(join(root, "migrations"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const sqls = dirs
    .filter((d) => existsSync(join(root, "migrations", d, "migration.sql")))
    .map((d) => ({
      dir: d,
      sql: readFileSync(join(root, "migrations", d, "migration.sql"), "utf8"),
    }));
  return { ...compare(parseSchema(schema), parseMigrations(sqls)), migrations: dirs.length };
}

if (process.argv[1] && process.argv[1].endsWith("check-migrations.mjs")) {
  const r = run();
  if (process.argv.includes("--json")) console.log(JSON.stringify(r, null, 1));
  else {
    console.log(
      `migrations: ${r.migrations}; missing tables: ${r.missingTables.length}; missing columns: ${r.missingColumns.length}; duplicate adds: ${r.dupes.length}`,
    );
    for (const t of r.missingTables) console.log(`  table  ${t}`);
    for (const c of r.missingColumns) console.log(`  column ${c}`);
    for (const d of r.dupes) console.log(`  dupe   ${d}`);
  }
  process.exit(r.missingTables.length || r.missingColumns.length || r.dupes.length ? 1 : 0);
}
