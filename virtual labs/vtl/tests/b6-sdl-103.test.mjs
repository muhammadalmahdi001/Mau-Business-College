import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { call } from "./helpers.mjs";
import { createApp } from "../core/app.mjs";
import fs from "node:fs";
import os from "node:os";

// INDEPENDENT ORACLE: the same SQL is run in real SQLite (node:sqlite) over the same data and the answers are compared cell by cell.
const T = {
  students: [
    { id: 1, name: "Amina", course: "ICT", fee: 42000, joined: "2024-01-15" },
    { id: 2, name: "Brian", course: "ICT", fee: 38000, joined: "2024-02-01" },
    { id: 3, name: "Carol", course: "Banking", fee: 30000, joined: "2023-09-10" },
    { id: 4, name: "Dan", course: "Banking", fee: null, joined: "2023-09-12" },
    { id: 5, name: "Esther", course: "Insurance", fee: 25500, joined: "2024-03-03" },
    { id: 6, name: "O'Neil", course: null, fee: 10000, joined: "2024-03-04" },
  ],
  marks: [
    { sid: 1, unit: "NET", score: 78 },
    { sid: 1, unit: "SDL", score: 64 },
    { sid: 2, unit: "NET", score: 55 },
    { sid: 3, unit: "BNK", score: 91 },
    { sid: 3, unit: "INS", score: 47 },
    { sid: 5, unit: "INS", score: 83 },
    { sid: 9, unit: "GHOST", score: 10 },
  ],
  courses: [
    { code: "ICT", title: "Information Technology", credits: 4 },
    { code: "Banking", title: "Banking & Finance", credits: 3 },
    { code: "Maths", title: "Mathematics", credits: 2 },
  ],
};
const sqliteWith = () => {
  const db = new DatabaseSync(":memory:");
  for (const [t, rows] of Object.entries(T)) {
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    db.exec(
      `CREATE TABLE ${t} (${cols.map((c) => `${c} ${rows.every((r) => r[c] == null || typeof r[c] === "number") ? (rows.some((r) => !Number.isInteger(r[c] ?? 0)) ? "REAL" : "INTEGER") : "TEXT"}`).join(", ")})`,
    );
    const ins = db.prepare(`INSERT INTO ${t} VALUES (${cols.map(() => "?").join(",")})`);
    for (const r of rows) ins.run(...cols.map((c) => r[c] ?? null));
  }
  return db;
};
const norm = (v) =>
  typeof v === "boolean"
    ? +v
    : typeof v === "number"
      ? Math.round(v * 1e9) / 1e9
      : v === undefined
        ? null
        : v;
const key = (row) => JSON.stringify(row.map(norm));
const sameRows = (a, b, ordered) => {
  const A = a.map((r) => r.map(norm)),
    B = b.map((r) => r.map(norm));
  if (!ordered) {
    A.sort((x, y) => (key(x) < key(y) ? -1 : 1));
    B.sort((x, y) => (key(x) < key(y) ? -1 : 1));
  }
  assert.deepEqual(A, B);
};
const sqliteRows = (db, q) =>
  db
    .prepare(q)
    .all()
    .map((r) => Object.values(r));

// [query, ordered?]
const QUERIES = [
  ["SELECT * FROM students", 0],
  ["SELECT name, fee FROM students WHERE fee > 30000 ORDER BY fee DESC", 1],
  ["SELECT name FROM students WHERE fee IS NULL", 0],
  [
    "SELECT name FROM students WHERE course IS NOT NULL AND fee BETWEEN 25000 AND 40000 ORDER BY name",
    1,
  ],
  ["SELECT name FROM students WHERE name LIKE '%a%' ORDER BY name", 1],
  ["SELECT name FROM students WHERE course IN ('ICT', 'Insurance') ORDER BY id", 1],
  ["SELECT name FROM students WHERE course NOT IN ('ICT')", 0],
  ["SELECT name FROM students WHERE NOT (fee > 30000 OR fee IS NULL)", 0],
  ["SELECT DISTINCT course FROM students", 0],
  [
    "SELECT s.name, m.unit, m.score FROM students s JOIN marks m ON s.id = m.sid ORDER BY s.name, m.unit",
    1,
  ],
  [
    "SELECT s.name, m.score FROM students s LEFT JOIN marks m ON s.id = m.sid ORDER BY s.id, m.score",
    1,
  ],
  [
    "SELECT m.unit, s.name FROM marks m LEFT JOIN students s ON s.id = m.sid ORDER BY m.unit, m.score",
    1,
  ],
  ["SELECT s.name, c.title FROM students s JOIN courses c ON c.code = s.course ORDER BY s.id", 1],
  [
    "SELECT s.name, c.title FROM students s CROSS JOIN courses c WHERE c.credits = 2 ORDER BY s.id",
    1,
  ],
  [
    "SELECT course, COUNT(*), SUM(fee), AVG(fee), MIN(fee), MAX(fee) FROM students GROUP BY course ORDER BY course",
    1,
  ],
  ["SELECT course, COUNT(fee) FROM students GROUP BY course HAVING COUNT(*) > 1", 0],
  [
    "SELECT s.course, COUNT(*), AVG(m.score) FROM students s JOIN marks m ON s.id = m.sid WHERE s.fee IS NOT NULL GROUP BY s.course HAVING COUNT(*) >= 1 ORDER BY s.course",
    1,
  ],
  ["SELECT COUNT(*), SUM(score), AVG(score) FROM marks", 0],
  ["SELECT COUNT(*) FROM students WHERE id > 100", 0],
  ["SELECT SUM(fee) FROM students WHERE id > 100", 0],
  ["SELECT name FROM students WHERE fee = (SELECT MAX(fee) FROM students)", 0],
  ["SELECT name FROM students WHERE id IN (SELECT sid FROM marks WHERE score > 60) ORDER BY id", 1],
  [
    "SELECT name FROM students s WHERE EXISTS (SELECT 1 FROM marks m WHERE m.sid = s.id AND m.score < 50)",
    0,
  ],
  [
    "SELECT name FROM students s WHERE NOT EXISTS (SELECT 1 FROM marks m WHERE m.sid = s.id) ORDER BY id",
    1,
  ],
  [
    "SELECT name, (SELECT MAX(score) FROM marks m WHERE m.sid = s.id) AS best FROM students s ORDER BY id",
    1,
  ],
  [
    "SELECT name FROM students s WHERE fee > (SELECT AVG(fee) FROM students WHERE course = s.course) ORDER BY id",
    1,
  ],
  [
    "SELECT t.course, t.n FROM (SELECT course, COUNT(*) AS n FROM students GROUP BY course) t WHERE t.n > 1 ORDER BY t.course",
    1,
  ],
  [
    "SELECT name FROM students WHERE id <= 2 UNION SELECT name FROM students WHERE id >= 5 ORDER BY name",
    1,
  ],
  [
    "SELECT course FROM students WHERE id <= 2 UNION ALL SELECT course FROM students WHERE id <= 2",
    0,
  ],
  [
    "SELECT name, CASE WHEN fee IS NULL THEN 'none' WHEN fee >= 40000 THEN 'high' ELSE 'std' END AS band FROM students ORDER BY id",
    1,
  ],
  [
    "SELECT UPPER(name), LENGTH(name), COALESCE(fee, 0), ABS(fee - 50000), SUBSTR(name, 1, 3), ROUND(fee * 1.0 / 7, 2) FROM students ORDER BY id",
    1,
  ],
  ["SELECT name || '-' || id FROM students ORDER BY id", 1],
  ["SELECT name FROM students ORDER BY fee DESC, name LIMIT 2 OFFSET 1", 1],
  ["SELECT name FROM students ORDER BY 1 DESC", 1],
  ["SELECT name FROM students WHERE name = 'O''Neil'", 0],
  ["SELECT 1 + 2 * 3, 10 - 4, 7 % 4", 0],
  ["SELECT NULL = NULL, NULL IS NULL, 1 < 2", 0],
  ["SELECT name FROM students WHERE joined >= '2024-01-01' ORDER BY joined", 1],
];
test("SDL-103 agrees with real SQLite on 40 queries (joins, aggregates, subqueries, UNION, CASE, functions, NULL logic)", async () => {
  const db = sqliteWith();
  for (const [q, ordered] of QUERIES) {
    const mine = await call("SDL-103", { tables: T, query: q }),
      theirs = sqliteRows(db, q);
    try {
      sameRows(mine.matrix, theirs, !!ordered);
    } catch (e) {
      e.message = `Query differs from SQLite: ${q}\n${e.message}`;
      throw e;
    }
    assert.ok(Array.isArray(mine.plan) && mine.plan.length >= 1);
  }
});
test("SDL-103 DML/DDL scripts leave the same tables as SQLite (insert, update, delete, create-as-needed, alter, transactions, savepoints)", async () => {
  const script = `INSERT INTO students (id, name, course, fee, joined) VALUES (7, 'Fatma', 'ICT', 41000, '2024-04-01'), (8, 'Gabu', 'Banking', 33000, '2024-04-02');
    UPDATE students SET fee = fee + 1000 WHERE course = 'ICT';
    DELETE FROM marks WHERE score < 50;
    CREATE TABLE audit (id INTEGER PRIMARY KEY, note TEXT NOT NULL);
    INSERT INTO audit VALUES (1, 'a'), (2, 'b');
    BEGIN; DELETE FROM audit; SAVEPOINT s; INSERT INTO audit VALUES (3, 'c'); ROLLBACK TO s; COMMIT;
    ALTER TABLE audit ADD COLUMN tag TEXT DEFAULT 'x';
    BEGIN; DELETE FROM students; ROLLBACK;
    SELECT COUNT(*) FROM students;`;
  const mine = await call("SDL-103", { tables: T, query: script }),
    db = sqliteWith();
  db.exec(script.replace(/SELECT COUNT\(\*\) FROM students;/, ""));
  assert.equal(mine.failed, 0, JSON.stringify(mine.errors));
  for (const t of ["students", "marks", "audit"])
    sameRows(
      mine.tablesAfter[t].map((r) => Object.values(r)),
      sqliteRows(db, `SELECT * FROM ${t}`),
      false,
    );
  assert.equal(mine.matrix[0][0], 8);
  assert.equal(mine.inTransaction, false);
  assert.equal(
    mine.tablesAfter.audit.length,
    0,
    "transaction deleted audit rows then the savepoint rollback kept the delete",
  );
  assert.ok(mine.schemaAfter.audit.columns.some((c) => /^tag /.test(c)));
});
test("SDL-103 constraints and atomicity: a failing statement changes nothing; a later statement can still run", async () => {
  const r = await call("SDL-103", {
    tables: { t: [{ id: 1, v: 5 }] },
    stopOnError: "no",
    query: `CREATE TABLE u (id INTEGER PRIMARY KEY, v INTEGER CHECK (v > 0), name TEXT NOT NULL UNIQUE);
    INSERT INTO u VALUES (1, 5, 'a'); INSERT INTO u VALUES (1, 6, 'b'); INSERT INTO u VALUES (2, -1, 'c'); INSERT INTO u VALUES (3, 7, 'a'); INSERT INTO u VALUES (4, 7, NULL);
    UPDATE t SET v = 9 WHERE id = 1; SELECT * FROM u`,
  });
  assert.equal(r.failed, 4);
  assert.deepEqual(r.matrix, [[1, 5, "a"]]);
  assert.equal(r.tablesAfter.t[0].v, 9);
  assert.match(r.errors.map((e) => e.error).join("|"), /PRIMARY KEY|UNIQUE/);
  assert.match(r.errors.map((e) => e.error).join("|"), /CHECK/);
  assert.match(r.errors.map((e) => e.error).join("|"), /NOT NULL/);
});
test("SDL-103 errors are reported precisely: syntax, unknown table/column (even on an empty result), ambiguity", async () => {
  const bad = (q, re) => assert.rejects(() => call("SDL-103", { query: q }), re);
  await bad("SELEC name FROM students", /syntax error|unsupported|expected/i);
  await bad("SELECT * FROM nope", /no such table: nope/);
  await bad("SELECT bogus FROM students", /no such column: bogus/);
  await assert.rejects(
    () =>
      call("SDL-103", {
        tables: { a: [{ id: 1 }], b: [{ id: 1 }] },
        query: "SELECT id FROM a JOIN b ON a.id = b.id",
      }),
    /ambiguous column name: id/i,
  );
  await bad("SELECT name FROM students WHERE id > 100 AND ghost = 1", /no such column: ghost/);
  await bad("SELECT 'abc", /unterminated string/);
  await bad("SELECT name FROM students WHERE (", /syntax error|expected/i);
  assert.equal(
    (await call("SDL-103", { query: "SELECT 1; SELECT * FROM nope; SELECT 2", stopOnError: "yes" }))
      .statements,
    2,
  );
  assert.equal(
    (await call("SDL-103", { query: "SELECT 1; SELECT * FROM nope; SELECT 2", stopOnError: "no" }))
      .statements,
    3,
  );
});
test("SDL-103 table loading: types inferred, case-folded names, mixed columns refused, limits enforced", async () => {
  const r = await call("SDL-103", {
    tables: {
      Items: [
        { ID: 1, Price: 2.5, Ok: true, D: "2024-02-30x" },
        { ID: 2, Price: 3, Ok: false, D: null },
      ],
    },
    query: "SELECT id, price FROM ITEMS WHERE ok = 1",
  });
  assert.deepEqual(r.columnTypes.items, { id: "INTEGER", price: "REAL", ok: "BOOLEAN", d: "TEXT" });
  assert.equal(r.rowCount, 1);
  await assert.rejects(
    () => call("SDL-103", { tables: { t: [{ a: 1 }, { a: "x" }] }, query: "SELECT 1" }),
    /mixes/,
  );
  await assert.rejects(
    () => call("SDL-103", { tables: { "bad name": [{ a: 1 }] }, query: "SELECT 1" }),
    /Invalid table name/,
  );
  await assert.rejects(
    () =>
      call("SDL-103", {
        tables: { t: Array.from({ length: 5001 }, (_, k) => ({ a: k })) },
        query: "SELECT 1",
      }),
    /5000/,
  );
  await assert.rejects(
    () => call("SDL-103", { tables: { t: [] }, query: "SELECT 1" }),
    /at least one column/,
  );
});
test("SDL-103 plan is measured: row counts after join and filter match the data", async () => {
  const r = await call("SDL-103", {
    tables: T,
    query:
      "SELECT s.name FROM students s JOIN marks m ON s.id = m.sid WHERE m.score > 60 ORDER BY s.name LIMIT 2",
  });
  assert.deepEqual(r.plan, [
    "SCAN students AS s (6 rows)",
    "INNER JOIN marks AS m (nested loop) -> 6 rows",
    "FILTER (WHERE) -> 4 rows",
    "SORT by 1 key(s)",
    "LIMIT/OFFSET applied",
  ]);
});
test("SDL-103 duplicate output labels get unique keys; a result can be fed back as the next run (round trip)", async () => {
  const a = await call("SDL-103", {
    tables: T,
    query: "SELECT s.id, m.sid, s.id FROM students s JOIN marks m ON s.id = m.sid LIMIT 1",
  });
  assert.deepEqual(Object.keys(a.rows[0]), ["id", "sid", "id_2"]);
  const step1 = await call("SDL-103", {
      tables: T,
      query: "DELETE FROM students WHERE fee IS NULL; INSERT INTO courses VALUES ('Law', 'Law', 5)",
    }),
    step2 = await call("SDL-103", {
      tables: step1.tablesAfter,
      query: "SELECT (SELECT COUNT(*) FROM students), (SELECT COUNT(*) FROM courses)",
    });
  assert.deepEqual(step2.matrix, [[5, 4]]);
});
test("SDL-103 runs as its own HTTP service and executes SQL end to end", async () => {
  const { server } = await createApp({
    only: ["SDL-103"],
    dataDir: fs.mkdtempSync(os.tmpdir() + "/vtl-svc-"),
  });
  await new Promise((ok) => server.listen(0, ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const { token } = await fetch(base + "/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "student1", password: "vtl-dev" }),
    }).then((r) => r.json());
    const res = await fetch(base + "/api/v1/services/SDL-103/run", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({
        input: {
          tables: T,
          query:
            "SELECT name FROM students s WHERE EXISTS (SELECT 1 FROM marks m WHERE m.sid = s.id AND m.score > 80) ORDER BY name",
        },
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    const out = body.result || body.output || body;
    assert.deepEqual(
      out.rows.map((x) => x.name),
      ["Carol", "Esther"],
    );
    const bad = await fetch(base + "/api/v1/services/SDL-103/run", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({ input: { query: "SELECT * FROM nowhere" } }),
    });
    assert.equal(bad.status, 422);
  } finally {
    server.close();
  }
});
