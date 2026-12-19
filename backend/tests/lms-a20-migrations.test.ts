import test from "node:test";
import assert from "node:assert/strict";
// @ts-ignore — plain ESM script also used by CI
import { compare, parseMigrations, parseSchema, run } from "../scripts/check-migrations.mjs";

const schema = `enum Role {\n A\n}\nmodel Thing {\n id String @id\n role Role\n note String?\n owner Owner @relation(fields: [ownerId], references: [id])\n ownerId String\n tags String[]\n}`;

test("the real schema and migrations agree", () => {
  const r = run();
  assert.deepEqual(r.missingTables, []);
  assert.deepEqual(r.missingColumns, []);
  assert.deepEqual(r.dupes, []);
});
test("a missing column is reported", () => {
  const sql = `CREATE TABLE "Thing" (\n "id" TEXT NOT NULL,\n "role" "Role" NOT NULL,\n "ownerId" TEXT NOT NULL\n);`;
  const r = compare(parseSchema(schema), parseMigrations([{ dir: "m1", sql }]));
  assert.deepEqual(r.missingColumns, ["Thing.note"]);
});
test("ADD COLUMN in a later migration satisfies the schema; a repeat is flagged", () => {
  const m1 = `CREATE TABLE "Thing" (\n "id" TEXT NOT NULL,\n "role" "Role" NOT NULL,\n "ownerId" TEXT NOT NULL\n);`;
  const m2 = `ALTER TABLE "Thing" ADD COLUMN "note" TEXT;`;
  assert.deepEqual(
    compare(
      parseSchema(schema),
      parseMigrations([
        { dir: "m1", sql: m1 },
        { dir: "m2", sql: m2 },
      ]),
    ).missingColumns,
    [],
  );
  assert.equal(
    parseMigrations([
      { dir: "m1", sql: m1 },
      { dir: "m2", sql: m2 },
      { dir: "m3", sql: m2 },
    ]).dupes.length,
    1,
  );
});
test("a missing table is reported", () => {
  assert.deepEqual(compare(parseSchema(schema), parseMigrations([])).missingTables, ["Thing"]);
});
