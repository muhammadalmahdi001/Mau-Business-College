import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findPgBin, startTempPg } from "../../src/backend/core/pgtemp";
import { restoreFromMirror, startMirror } from "../../src/backend/runtime/pgmirror";

test("database mirror: data written to the data dir comes back into an empty one", { skip: !findPgBin() && "no PostgreSQL binaries" }, async () => {
  const pg = startTempPg();
  try {
    process.env.POE_PG_URL = `postgres://postgres@localhost/postgres?host=${encodeURIComponent(pg.dir)}`;
    process.env.POE_PG_SCHEMA = "public";
    process.env.POE_PG_SYNC_SECONDS = "2";
    const a = mkdtempSync(join(tmpdir(), "poe-mir-a-"));
    const b = mkdtempSync(join(tmpdir(), "poe-mir-b-"));
    assert.match(await restoreFromMirror(a), /empty/);
    writeFileSync(join(a, "snapshot.json"), '{"cols":{},"seqs":{}}');
    writeFileSync(join(a, "journal.log"), "abcd1234\t{\"op\":1}\n");
    const m = startMirror(a, () => {})!;
    assert.equal(await m.flush(), true);
    writeFileSync(join(a, "journal.log"), "abcd1234\t{\"op\":1}\nbeef0000\t{\"op\":2}\n");
    await m.stop(); // final flush on shutdown
    assert.match(await restoreFromMirror(b), /restored/);
    assert.equal(readFileSync(join(b, "journal.log"), "utf8").split("\n").length, 3);
    assert.equal(readFileSync(join(b, "snapshot.json"), "utf8"), '{"cols":{},"seqs":{}}');
    // a directory that already has data is never overwritten
    assert.equal(await restoreFromMirror(b), "local data present");
    assert.ok(existsSync(join(b, "snapshot.json")));
  } finally {
    delete process.env.POE_PG_URL;
    pg.stop();
  }
});
