// Batch 5 (closing the batch-4 backlog): SDL-301 SQL engine.
import test from "node:test";
import assert from "node:assert/strict";
import { call, mkStore, ctxFor } from "./helpers.mjs";
const run = async (script, over = {}, ctx) => call("SDL-301", { script, ...over }, ctx);
const sel = (r, i) => r.results[i];
test("SDL-301 DDL + DML + join/subquery: default script gives hand-computed answers and the two violations are rejected", async () => {
  const r = await call("SDL-301");
  assert.equal(r.failed, 2);
  assert.match(r.errors[0].error, /FOREIGN KEY constraint failed/);
  assert.match(r.errors[1].error, /UNIQUE constraint failed: course\.title/);
  const above = r.results.find(
    (x) => x.type === "select" && x.columns.join() === "name,title,mark",
  );
  // after deleting marks < 60: (Amina,Net,78),(Amina,DB,64),(Chebet,DB,91): avg = 77.67 -> above avg: Chebet 91, Amina 78
  assert.deepEqual(above.rows, [
    ["Chebet", "Databases", 91],
    ["Amina", "Networking", 78],
  ]);
  const agg = r.results.find((x) => x.columns?.join() === "title,enrolled,avg_mark");
  assert.deepEqual(agg.rows, [
    ["Databases", 2, 77.5],
    ["Networking", 1, 78],
    ["Maths", 0, null],
  ]);
  assert.deepEqual(r.results.find((x) => x.columns?.join() === "name" && x.rows.length).rows, [
    ["Brian"],
  ]); // Brian's only enrolment (55) was deleted
  assert.equal(r.inTransaction, false);
});
test("SDL-301 transactions: ROLLBACK restores, COMMIT keeps, ROLLBACK TO undoes only past the savepoint, state survives between runs", async () => {
  const c = ctxFor(mkStore(), "student1");
  await run("CREATE TABLE t (a INTEGER PRIMARY KEY, b TEXT); INSERT INTO t VALUES (1,'x');", {}, c);
  await run(
    "BEGIN; INSERT INTO t VALUES (2,'y'); SAVEPOINT sp; INSERT INTO t VALUES (3,'z');",
    { reset: "no" },
    c,
  );
  const mid = await run("SELECT COUNT(*) FROM t;", { reset: "no" }, c);
  assert.equal(mid.inTransaction, true);
  assert.equal(sel(mid, 0).rows[0][0], 3);
  const rb = await run(
    "ROLLBACK TO sp; SELECT COUNT(*) FROM t; COMMIT; SELECT a FROM t ORDER BY a;",
    { reset: "no" },
    c,
  );
  assert.equal(sel(rb, 1).rows[0][0], 2);
  assert.deepEqual(sel(rb, 3).rows, [[1], [2]]);
  assert.equal(rb.inTransaction, false);
  const r2 = await run(
    "BEGIN; DROP TABLE t; ROLLBACK; SELECT COUNT(*) FROM t;",
    { reset: "no" },
    c,
  );
  assert.equal(sel(r2, 3).rows[0][0], 2); // DDL is transactional too
  const bad = await run("COMMIT;", { reset: "no" }, c);
  assert.match(bad.errors[0].error, /no transaction/);
});
test("SDL-301 statement atomicity: a multi-row INSERT with one bad row inserts nothing; UPDATE violating CHECK changes nothing", async () => {
  const r = await run(`CREATE TABLE p (id INTEGER PRIMARY KEY, q INTEGER CHECK (q >= 0) NOT NULL);
INSERT INTO p VALUES (1, 5), (2, 6), (3, -1);
INSERT INTO p VALUES (1, 5), (2, 6);
UPDATE p SET q = q - 6;
SELECT id, q FROM p ORDER BY id;`);
  assert.equal(r.failed, 2);
  assert.deepEqual(r.results.at(-1).rows, [
    [1, 5],
    [2, 6],
  ]);
});
test("SDL-301 joins: INNER/LEFT/RIGHT/CROSS and USING equal an independent nested-loop computation", async () => {
  const A = [
      [1, "a"],
      [2, "b"],
      [3, "c"],
    ],
    B = [
      [2, "x"],
      [3, "y"],
      [3, "z"],
      [4, "w"],
    ];
  const sql = `CREATE TABLE l (k INTEGER, v TEXT); CREATE TABLE r (k INTEGER, w TEXT);
INSERT INTO l VALUES ${A.map(([k, v]) => `(${k},'${v}')`).join(",")}; INSERT INTO r VALUES ${B.map(([k, v]) => `(${k},'${v}')`).join(",")};
SELECT l.v, r.w FROM l JOIN r ON l.k = r.k ORDER BY l.v, r.w;
SELECT l.v, r.w FROM l LEFT JOIN r ON l.k = r.k ORDER BY l.v, r.w;
SELECT l.v, r.w FROM l RIGHT JOIN r ON l.k = r.k ORDER BY r.w, l.v;
SELECT COUNT(*) FROM l CROSS JOIN r;
SELECT l.v, w FROM l JOIN r USING (k) ORDER BY 1, 2;`,
    out = await run(sql),
    S = (i) => out.results[i + 4].rows;
  const inner = [];
  for (const [k, v] of A) for (const [k2, w] of B) if (k === k2) inner.push([v, w]);
  assert.deepEqual(S(0), inner.sort());
  const left = [...inner];
  for (const [k, v] of A) if (!B.some(([k2]) => k2 === k)) left.push([v, null]);
  assert.deepEqual(
    S(1),
    left.sort((p, q) =>
      p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : String(p[1]).localeCompare(String(q[1])),
    ),
  );
  assert.equal(S(2).length, 4);
  assert.deepEqual(
    S(2).find((x) => x[1] === "w"),
    [null, "w"],
  );
  assert.equal(S(3)[0][0], 12);
  assert.deepEqual(S(4), inner.sort());
});
test("SDL-301 NULL logic and subqueries: three-valued AND/OR, NOT IN with NULL, correlated EXISTS and scalar subquery, DISTINCT/UNION/LIMIT", async () => {
  const r = await run(`CREATE TABLE n (id INTEGER, g TEXT, v INTEGER);
INSERT INTO n VALUES (1,'a',10),(2,'a',NULL),(3,'b',30),(4,'b',30),(5,NULL,5);
SELECT COUNT(*), COUNT(v), SUM(v), AVG(v), MIN(v), MAX(v) FROM n;
SELECT id FROM n WHERE v > 5 OR g = 'zzz' ORDER BY id;
SELECT id FROM n WHERE NOT (v > 5) ORDER BY id;
SELECT id FROM n WHERE id NOT IN (SELECT v FROM n) ORDER BY id;
SELECT id FROM n WHERE id NOT IN (SELECT v FROM n WHERE v IS NOT NULL) ORDER BY id;
SELECT DISTINCT g FROM n WHERE g IS NOT NULL ORDER BY g;
SELECT id, (SELECT COUNT(*) FROM n x WHERE x.g = n.g) AS same FROM n WHERE g = 'a' ORDER BY id;
SELECT g FROM n WHERE g='a' UNION SELECT g FROM n WHERE g='b' UNION ALL SELECT 'a' ORDER BY 1 LIMIT 2 OFFSET 1;
SELECT g, SUM(v) s FROM n GROUP BY g HAVING SUM(v) > 6 ORDER BY s;`),
    S = (i) => r.results[i + 2];
  assert.deepEqual(S(0).rows[0], [5, 4, 75, 18.75, 5, 30]);
  assert.deepEqual(S(1).rows, [[1], [3], [4]]);
  assert.deepEqual(S(2).rows, [[5]]);
  assert.deepEqual(S(3).rows, []); // 3-valued logic: NOT IN a list containing NULL is never true
  assert.deepEqual(S(4).rows, [[1], [2], [3], [4]]);
  assert.deepEqual(S(5).rows, [["a"], ["b"]]);
  assert.deepEqual(S(6).rows, [
    [1, 2],
    [2, 2],
  ]);
  assert.deepEqual(S(7).rows, [["a"], ["b"]]); // a,a,b sorted, OFFSET 1 LIMIT 2
  assert.deepEqual(S(8).rows, [
    ["a", 10],
    ["b", 60],
  ]);
});
test("SDL-301 ALTER / indexes / types: add+rename+drop column, unique index, type coercion and VARCHAR length", async () => {
  const r = await run(
    `CREATE TABLE a (id INTEGER PRIMARY KEY, name VARCHAR(5), born DATE);
INSERT INTO a VALUES (1, 'Zed', '2001-02-03');
ALTER TABLE a ADD COLUMN score REAL DEFAULT 1.5;
ALTER TABLE a RENAME COLUMN name TO nick;
INSERT INTO a (id, nick, born) VALUES (2, 'Toolong', '2001-02-03');
INSERT INTO a (id, nick, born) VALUES (3, 'Ok', '2001-02-30');
INSERT INTO a (id, nick, born) VALUES ('4', 'Ok', '2001-02-03');
INSERT INTO a (id, nick) VALUES ('five', 'x');
CREATE UNIQUE INDEX ux ON a (nick);
INSERT INTO a (id, nick) VALUES (6, 'Zed');
ALTER TABLE a DROP COLUMN born;
SELECT id, nick, score FROM a ORDER BY id;`,
    { stopOnError: "no" },
  );
  const e = r.errors.map((x) => x.error);
  assert.match(e[0], /too long/);
  assert.match(e[1], /invalid date/);
  assert.match(e[2], /not an integer/);
  assert.match(e[3], /UNIQUE constraint failed/);
  assert.deepEqual(r.results.at(-1).rows, [
    [1, "Zed", 1.5],
    [4, "Ok", 1.5],
  ]);
});
test("SDL-301 syntax and semantic errors are validation errors, not crashes; the database survives", async () => {
  const all = await run(
    `SELECT FROM; SELECT nope FROM missing; CREATE TABLE z (a INTEGER); SELECT b FROM z; SELECT a FROM z z1 JOIN z z2 ON 1=1; INSERT INTO z VALUES (1/0); SELECT COUNT(*) FROM z;`,
    { stopOnError: "no" },
  );
  assert.equal(all.failed, 5);
  assert.match(all.errors[0].error, /syntax error/);
  assert.match(all.errors[1].error, /no such table/);
  assert.match(all.errors[2].error, /no such column: b/);
  assert.match(all.errors[3].error, /ambiguous/);
  assert.match(all.errors[4].error, /division by zero/);
  assert.equal(all.results.at(-1).rows[0][0], 0);
});
// ---------------- SDL-302 ----------------
import { Doc } from "../core/lib/crdt.mjs";
import { createApp } from "../core/app.mjs";
import { issue } from "../core/auth.mjs";
import { wsConnect } from "../core/lib/ws.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
test("SDL-302 CRDT: a single replica behaves exactly like string splice (model check over 400 random edits)", async () => {
  let seed = 12345;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const d = new Doc("a");
  let model = "";
  for (let k = 0; k < 400; k++) {
    if (model.length && rnd(3) === 0) {
      const p = rnd(model.length),
        n = 1 + rnd(Math.min(4, model.length - p));
      d.deleteAt(p, n);
      model = model.slice(0, p) + model.slice(p + n);
    } else {
      const p = rnd(model.length + 1),
        s = "abcdefgh".slice(0, 1 + rnd(5));
      d.insertAt(p, s);
      model = model.slice(0, p) + s + model.slice(p);
    }
    assert.equal(d.text(), model);
  }
});
test("SDL-302 CRDT convergence: 4 replicas, 300 concurrent edits, delivered in different random orders (incl. causal gaps) all end identical; duplicates are ignored", async () => {
  let seed = 99;
  const rnd = (n) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % n;
  };
  const R = ["a", "b", "c", "d"].map((s) => new Doc(s)),
    log = R.map(() => []);
  for (let round = 0; round < 15; round++) {
    R.forEach((d, i) => {
      for (let e = 0; e < 5; e++) {
        const L = d.length;
        const ops =
          L && rnd(3) === 0
            ? d.deleteAt(rnd(L), 1)
            : d.insertAt(rnd(L + 1), String.fromCharCode(97 + rnd(26)).repeat(1 + rnd(3)));
        log[i].push(...ops);
      }
    });
    // each replica receives a random subset now (partial sync), the rest later
    R.forEach((d, i) => {
      const others = log.flatMap((l, j) => (j === i ? [] : l)).filter(() => rnd(2));
      others.sort(() => rnd(3) - 1).forEach((o) => d.apply(o));
    });
  }
  R.forEach((d, i) => {
    const all = log.flatMap((l, j) => (j === i ? [] : l));
    all.sort(() => rnd(3) - 1);
    all.forEach((o) => d.apply(o));
    all.slice(0, 20).forEach((o) => assert.equal(d.apply(o), "duplicate"));
  });
  const texts = R.map((d) => d.text());
  assert.equal(new Set(texts).size, 1);
  assert.ok(texts[0].length > 50);
  R.forEach((d) => assert.equal(d.pending.length, 0));
});
test("SDL-302 intention preservation: concurrent inserts at one point both survive; an insert inside a concurrently deleted range survives; delete is idempotent", async () => {
  const a = new Doc("a"),
    b = new Doc("b"),
    seed = a.insertAt(0, "HELLO");
  seed.forEach((o) => b.apply(o));
  const oa = a.insertAt(5, " A"),
    ob = b.insertAt(5, " B");
  oa.forEach((o) => b.apply(o));
  ob.forEach((o) => a.apply(o));
  assert.equal(a.text(), b.text());
  assert.ok(a.text().includes(" A") && a.text().includes(" B"));
  assert.equal(a.text().length, 9);
  const c = new Doc("c"),
    d = new Doc("d");
  c.insertAt(0, "abcdef").forEach((o) => d.apply(o));
  const del = c.deleteAt(1, 4),
    ins = d.insertAt(3, "XY");
  del.forEach((o) => d.apply(o));
  ins.forEach((o) => c.apply(o));
  assert.equal(c.text(), d.text());
  assert.equal(c.text(), "aXYf");
  del.forEach((o) => assert.equal(d.apply(o), "duplicate"));
  assert.throws(() => c.insertAt(99, "x"), /past the end/);
  assert.throws(() => c.apply({ t: "i", id: [0, "x"], after: null, ch: "ab" }), /malformed/);
});
test("SDL-302 service: default run proves convergence of a 3-person concurrent session; open/edit/read/members enforce access", async () => {
  const r = await call("SDL-302");
  assert.equal(r.converged, true);
  assert.equal(r.pendingLeft, 0);
  assert.equal(new Set(Object.values(r.replicas)).size, 1);
  assert.ok(
    r.finalText.startsWith("# lab 7\n") &&
      r.finalText.includes("return 42") &&
      r.finalText.includes('print("hi")') &&
      r.finalText.endsWith("main()\n"),
  );
  const st = mkStore(),
    alice = ctxFor(st, "alice", "student"),
    bob = ctxFor(st, "bob", "student"),
    staff = ctxFor(st, "trainer1", "trainer");
  await call("SDL-302", { action: "open", doc: "private1" }, alice);
  await call("SDL-302", { action: "edit", doc: "private1", pos: 0, insert: "hello world" }, alice);
  await call("SDL-302", { action: "edit", doc: "private1", pos: 5, delete: 6 }, alice);
  assert.equal((await call("SDL-302", { action: "read", doc: "private1" }, alice)).text, "hello");
  await assert.rejects(
    () => call("SDL-302", { action: "read", doc: "private1" }, bob),
    /not a member/,
  );
  assert.equal((await call("SDL-302", { action: "read", doc: "private1" }, staff)).text, "hello");
  await call("SDL-302", { action: "members", doc: "private1", member: "bob" }, alice);
  assert.equal((await call("SDL-302", { action: "read", doc: "private1" }, bob)).length, 5);
  await assert.rejects(
    () => call("SDL-302", { action: "members", doc: "private1", member: "eve" }, bob),
    /owner or staff/,
  );
  await assert.rejects(
    () => call("SDL-302", { action: "read", doc: "nope" }, alice),
    /no such document/,
  );
});
test("SDL-302 WebSocket: two live clients converge in real time, spoofed sites and bad tokens are refused, private docs are 403, state persists", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-ws-")),
    { server, store } = await createApp({ dataDir: dir });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const port = server.address().port;
  const tok = (id, role = "student") => issue({ id, name: id, role }),
    url = (doc, t, extra = "") => `ws://127.0.0.1:${port}/ws/collab?doc=${doc}&token=${t}${extra}`;
  const next = (c, pred) =>
    new Promise((ok, no) => {
      const to = setTimeout(() => no(new Error("timeout waiting for message")), 3000);
      const prev = c.onmessage;
      c.onmessage = (t) => {
        const m = JSON.parse(t);
        if (pred(m)) {
          clearTimeout(to);
          c.onmessage = prev;
          ok(m);
        } else prev(t);
      };
    });
  try {
    await assert.rejects(() => wsConnect(url("room1", "bad-token", "&create=1")), /401/);
    await assert.rejects(
      () => wsConnect(`ws://127.0.0.1:${port}/ws/collab?doc=zzz&token=${tok("x")}`),
      /404/,
    );
    const A = await wsConnect(url("room1", tok("amina"), "&create=1&open=1"));
    const helloA = await next(A, (m) => m.type === "hello");
    assert.equal(helloA.text, "");
    const B = await wsConnect(url("room1", tok("brian")));
    const helloB = await next(B, (m) => m.type === "hello");
    assert.notEqual(helloA.site, helloB.site);
    const da = new Doc(helloA.site),
      db = new Doc(helloB.site);
    const gotB = next(B, (m) => m.type === "ops");
    const opsA = da.insertAt(0, "print(1)");
    A.send(JSON.stringify({ type: "ops", ops: opsA }));
    const mb = await gotB;
    mb.ops.forEach((o) => db.apply(o));
    assert.equal(db.text(), "print(1)");
    const gotA = next(A, (m) => m.type === "ops");
    const opsB = db.insertAt(8, " # b");
    B.send(JSON.stringify({ type: "ops", ops: opsB }));
    (await gotA).ops.forEach((o) => da.apply(o));
    assert.equal(da.text(), "print(1) # b");
    const err = next(A, (m) => m.type === "error");
    A.send(
      JSON.stringify({
        type: "ops",
        ops: [{ t: "i", id: [1, helloB.site], after: null, ch: "z" }],
      }),
    );
    assert.match((await err).error, /assigned site/);
    const cur = next(B, (m) => m.type === "cursor");
    A.send(JSON.stringify({ type: "cursor", pos: 3 }));
    assert.equal((await cur).pos, 3);
    await new Promise((ok) => setTimeout(ok, 50));
    const rec = store.scope("collab").get("doc:room1");
    assert.equal(rec.ops.length, 12);
    assert.equal(new Doc("s").constructor === Doc && Doc.replay(rec.ops).text(), "print(1) # b");
    const priv = await wsConnect(url("secret", tok("amina"), "&create=1"));
    await next(priv, (m) => m.type === "hello");
    await assert.rejects(() => wsConnect(url("secret", tok("brian"))), /403/);
    assert.ok((await wsConnect(url("secret", tok("t1", "trainer")))).socket);
    priv.close();
    A.close();
    B.close();
  } finally {
    server.closeAllConnections?.();
    await new Promise((ok) => server.close(ok));
  }
});
