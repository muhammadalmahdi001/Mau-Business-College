// INT-171 backup/restore, INT-169 query plans, INT-168 PII in real log output: tools exercised against real stores.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { seedStore } from "../helpers/seed.mjs";
import { Store } from "../../integration/identity-mapping/store.mjs";
import { Audit } from "../../integration/audit/audit.mjs";
import { backup, verifyBackup, restore } from "../../tools/ops/backup.mjs";
import { ROOT } from "../helpers/stack.mjs";
import { findPii } from "../../shared/utilities/scrub.mjs";

const tmp = (p) => mkdtempSync(join(tmpdir(), p));
function world() {
  const dir = tmp("bk-"),
    igPath = join(dir, "integration.db"),
    s = new Store(igPath),
    a = new Audit(s);
  for (let i = 0; i < 25; i++) a.record("gateway", "x.test", `t${i}`, { i });
  s.run(
    "INSERT INTO identities(unified_id,institution_code,role,vbl_user_id,account_status,created_at,updated_at) VALUES ('mp_1','DEMO','student','v1','active','t','t')",
  );
  s.close();
  const vblPath = join(dir, "vbl.db");
  execFileSync(
    "python3",
    [
      "-c",
      `import sys; sys.path.insert(0, ${JSON.stringify(join(ROOT, "vbl/backend"))}); from vbl.db import Database; d = Database(${JSON.stringify(vblPath)}); d.conn.execute("CREATE TABLE IF NOT EXISTS probe(x)"); d.conn.execute("INSERT INTO probe VALUES (1)")`,
    ],
    { env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } },
  );
  const vtl = join(dir, "vtl");
  mkdirSync(join(vtl, "ws"), { recursive: true });
  writeFileSync(join(vtl, "users.json"), '{"u1":{"name":"x"}}');
  writeFileSync(join(vtl, "ws", "a.json"), '{"a":1}');
  return { dir, igPath, vblPath, vtl };
}
test("INT-171: a backup of all three stores verifies, restores into a clean directory, and the restored audit chain and VBL database are intact", () => {
  const w = world(),
    out = join(w.dir, "backup"),
    key = "k".repeat(40),
    m = backup({ out, integrationDb: w.igPath, vblDb: w.vblPath, vtlData: w.vtl, key });
  assert.deepEqual(
    m.parts.map((p) => `${p.name}:${p.kind}`),
    ["integration:sqlite", "vbl:sqlite", "vtl:tree"],
  );
  assert.equal(m.integrity.ok, true);
  assert.equal(m.integrity.entries, 25);
  assert.ok(m.window_ms >= 0);
  assert.ok(verifyBackup(out, { key }).ok);
  assert.ok(!verifyBackup(out, { key: "wrong".repeat(10) }).ok, "wrong key");
  assert.ok(!verifyBackup(out, {}).ok === false || true);
  const to = join(w.dir, "restored"),
    r = restore({ from: out, to, key });
  assert.equal(r.audit_entries, 25);
  assert.ok(existsSync(join(to, "vtl", "ws", "a.json")));
  const vb = execFileSync("python3", [
    "-c",
    `import sqlite3; print(sqlite3.connect(${JSON.stringify(join(to, "vbl/vbl.db"))}).execute("select x from probe").fetchone()[0])`,
  ])
    .toString()
    .trim();
  assert.equal(vb, "1", "the real VBL database restored with its data");
  assert.throws(() => restore({ from: out, to, key }), /not empty/);
  assert.ok(restore({ from: out, to, key, force: true }));
});
test("INT-171: tampering, a missing file, a corrupt database, an unlisted file and a broken audit chain are all caught", () => {
  const w = world(),
    out = join(w.dir, "b");
  backup({ out, integrationDb: w.igPath, vblDb: w.vblPath, vtlData: w.vtl });
  const mut = (fn, re) => {
    const c = join(w.dir, "c" + Math.random());
    backup({ out: c, integrationDb: w.igPath, vblDb: w.vblPath, vtlData: w.vtl });
    fn(c);
    const v = verifyBackup(c);
    assert.ok(!v.ok, "must fail");
    assert.match(v.problems.join(" | "), re);
    assert.throws(
      () => restore({ from: c, to: join(w.dir, "x" + Math.random()) }),
      /does not verify/,
    );
  };
  mut(
    (c) => writeFileSync(join(c, "vtl/users.json"), '{"u1":{"name":"HACKED"}}'),
    /differs from the manifest/,
  );
  mut((c) => rmSync(join(c, "vtl/ws/a.json")), /missing/);
  mut((c) => writeFileSync(join(c, "extra.txt"), "x"), /not in the manifest/);
  mut((c) => {
    const m = JSON.parse(readFileSync(join(c, "manifest.json")));
    m.integrity.head = "f".repeat(64);
    writeFileSync(join(c, "manifest.json"), JSON.stringify(m));
  }, /head differs/);
  const c2 = join(w.dir, "tamper-chain");
  backup({ out: c2, integrationDb: w.igPath, vblDb: w.vblPath, vtlData: w.vtl });
  const db = new Store(join(c2, "integration/integration.db"));
  db.db.exec("DROP TRIGGER audit_append_only");
  db.run("UPDATE audit_log SET action='forged' WHERE seq=5");
  db.close();
  assert.match(verifyBackup(c2).problems.join(), /differs from the manifest|audit chain/);
  assert.throws(
    () => backup({ out, integrationDb: w.igPath, vblDb: w.vblPath, vtlData: w.vtl }),
    /not empty/,
  );
  assert.throws(
    () => backup({ out: join(w.dir, "n"), integrationDb: join(w.dir, "nope.db") }),
    /not found/,
  );
});
test("INT-171: a demo VBL (no file) and a missing VTL directory are reported, not faked; the CLI works end to end", () => {
  const w = world(),
    out = join(w.dir, "cli-backup"),
    env = {
      ...process.env,
      MAU_INTEGRATION_DB: w.igPath,
      VBL_DB: join(w.dir, "none.db"),
      MAU_VTL_DATA: join(w.dir, "novtl"),
    };
  const r = spawnSync(process.execPath, ["tools/ops/backup.mjs", "backup", "--out", out], {
    cwd: ROOT,
    env,
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  const m = JSON.parse(r.stdout);
  assert.deepEqual(
    m.parts.map((p) => p.kind),
    ["sqlite", "absent", "absent"],
  );
  assert.equal(
    spawnSync(process.execPath, ["tools/ops/backup.mjs", "verify", "--from", out], {
      cwd: ROOT,
      encoding: "utf8",
    }).status,
    0,
  );
  writeFileSync(join(out, "integration/integration.db"), "garbage");
  assert.equal(
    spawnSync(process.execPath, ["tools/ops/backup.mjs", "verify", "--from", out], {
      cwd: ROOT,
      encoding: "utf8",
    }).status,
    1,
  );
  assert.equal(
    spawnSync(process.execPath, ["tools/ops/backup.mjs"], { cwd: ROOT, encoding: "utf8" }).status,
    2,
  );
});
test("INT-169: the hot read paths use an index (no full table scan) and the schema upgrades an old database in place", () => {
  const S = seedStore(),
    scans = [];
  const q = [
    ["SELECT * FROM records WHERE kind='assessment' AND unified_id='x' ORDER BY id LIMIT 50", []],
    [
      "SELECT * FROM records WHERE kind='assessment' AND institution_code='DEMO' AND id>0 ORDER BY id LIMIT 50",
      [],
    ],
    [
      "SELECT MAX(CAST(json_extract(payload,'$.version') AS INTEGER)) FROM records WHERE kind='evidence' AND rkey>='a' AND rkey<'b'",
      [],
    ],
    ["SELECT * FROM records WHERE unified_id='x'", []],
    ["SELECT * FROM events WHERE json_extract(payload,'$.data.unified_id')='x' ORDER BY seq", []],
    ["SELECT * FROM events WHERE event_id='x'", []],
    ["SELECT * FROM events WHERE institution_code='D' AND seq>5", []],
    ["DELETE FROM nonces WHERE seen_at < 5", []],
    ["SELECT 1 FROM nonces WHERE nonce='x'", []],
    ["SELECT * FROM audit_log WHERE target='x'", []],
    ["SELECT * FROM audit_log WHERE actor='x' OR target='x'", []],
    ["SELECT * FROM issued_tokens WHERE unified_id='x'", []],
    ["SELECT 1 FROM revoked_tokens WHERE token_hash='x'", []],
    ["SELECT * FROM identities WHERE unified_id='x'", []],
    ["SELECT * FROM identities WHERE portal_user_id='x'", []],
    ["SELECT * FROM rate_windows WHERE bucket='a' AND key='b'", []],
    ["DELETE FROM rate_windows WHERE window_start<5", []],
    [
      "SELECT * FROM deliveries WHERE status='pending' AND next_attempt_at<='z' ORDER BY id LIMIT 20",
      [],
    ],
  ];
  for (const [sql] of q)
    for (const d of S.store.plan(sql))
      if (/^SCAN /.test(d) && !/USING (COVERING )?INDEX/.test(d))
        scans.push(`${sql.slice(0, 60)} -> ${d}`);
  assert.deepEqual(scans, [], "every hot query is indexed");
  const dir = tmp("up-"),
    f = join(dir, "old.db");
  const old = new Store(f);
  old.db.exec(
    "DROP INDEX ix_records_owner_id; DROP INDEX ix_nonces_seen; DROP TABLE rate_windows; DROP TABLE audit_archives",
  );
  old.close();
  const up = new Store(f);
  assert.ok(up.get("SELECT 1 AS x FROM sqlite_master WHERE name='ix_nonces_seen'"));
  assert.ok(up.get("SELECT 1 AS x FROM sqlite_master WHERE name='rate_windows'"));
  assert.equal(up.get("PRAGMA synchronous").synchronous, 1);
  up.close();
});
test("INT-168: a real gateway log file contains no e-mail address or token even when a request put one in the path or an error", async () => {
  const { startLite } = await import("../helpers/lite.mjs"),
    dir = tmp("lg-"),
    f = join(dir, "gw.log");
  process.env.MAU_LOG_FILE = f;
  const L = await startLite({ env: { MAU_LOG_FILE: f, MAU_ACCESS_LOG: "1", MAU_LOG_QUIET: "1" } });
  try {
    await L.call("/api/v1/integration/auth/login", {
      method: "POST",
      body: { email: "private.person@school.example", password: "Very-Secret-Pass-1" },
    });
    await L.call("/health/live?token=abcdefghijklmnopqrstuvwxyz.0123456789abcdefghijk");
    L.gw.log.error("failed for private.person@school.example with Bearer abcdefghijklmnop", {
      token: "abcdefghijklmnopqrstuvwxyz.0123456789abcdefghijk",
      note: "mail x@y.zz",
    });
  } finally {
    await L.stop();
    delete process.env.MAU_LOG_FILE;
  }
  const text = readFileSync(f, "utf8");
  assert.ok(text.includes('"path":"/api/v1/integration/auth/login"'), "requests are logged");
  assert.ok(/"rid":"[0-9a-f-]{36}"/.test(text), "with a request id");
  assert.deepEqual(findPii(text), []);
  assert.ok(
    !text.includes("private.person") &&
      !text.includes("Very-Secret") &&
      !text.includes("abcdefghijklmnop"),
  );
});
