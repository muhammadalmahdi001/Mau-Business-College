import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { createApp } from "../../src/backend/runtime/app";
import { C } from "../../src/backend/runtime/collections";
import { B2Client } from "../../src/backend/runtime/b2";
import { readBackup, restoreInto } from "../../src/backend/core/backup-restore";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { startMockS3 } from "./mock-s3";

const CRED = {
  keyId: "K000TESTKEYID",
  secret: "testApplicationKey/abc+123",
  region: "us-west-004",
  bucket: "poe-evidence-test",
};
const SECRET = "dr-rehearsal-secret-Xk9fQ2mZp7LwR4vT8nYb3JcHd6sGa1UeNq5";
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const client = (url: string) =>
  new B2Client({
    keyId: CRED.keyId,
    applicationKey: CRED.secret,
    region: CRED.region,
    bucket: CRED.bucket,
    endpoint: url,
    prefix: "poe/",
    baseDelayMs: 1,
    sleep: async () => {},
  });

test("POE-F9-DR-001: disaster recovery: the server and its disk are lost; a new server with an empty disk, the same secret and the same bucket gets every record and every evidence file back", async () => {
  const s3 = await startMockS3(CRED);
  const dirA = mkdtempSync(join(tmpdir(), "dr-a-"));
  const dirB = mkdtempSync(join(tmpdir(), "dr-b-"));
  try {
    // --- the working server ---
    const a = createApp({ secret: SECRET, dataDir: dirA, remoteStore: client(s3.url) });
    await seedDemo(a);
    const files = [randomBytes(40_000), randomBytes(700_000)];
    const metas: any[] = [];
    for (const f of files) metas.push(await a.rt.blobs.put(f));
    const recordsBefore = a.store.list(C.portfolio).length;
    assert.ok(recordsBefore > 0);
    const b: any = await a.rt.call("POE-AUTO-009", { verify: true }, {
      id: "system",
      roles: ["system_admin"],
    } as never);
    assert.equal(b.verified, true, JSON.stringify(b).slice(0, 200));
    const backupFile = b.file as string;
    assert.equal(
      a.rt.blobs.list().every((m) => m.remote),
      true,
    );
    a.close();
    // --- disaster: the disk is gone (dirA is never used again); only the backup file and the bucket survive ---
    const backupBytes = readFileSync(join(dirA, "backups", backupFile));
    rmSync(dirA, { recursive: true, force: true });
    // --- recovery on a new, empty machine ---
    const n = createApp({ secret: SECRET, dataDir: dirB, remoteStore: client(s3.url) });
    const parsed = readBackup(backupBytes, n.rt.keys.derive("backup"));
    const r = restoreInto(n.store, parsed);
    assert.ok(r.documents > 0);
    assert.equal(n.store.list(C.portfolio).length, recordsBefore, "every portfolio came back");
    for (const [i, m] of metas.entries()) {
      assert.deepEqual(await n.rt.blobs.verify(m.key), { ok: true });
      assert.equal(
        sha(await n.rt.blobs.readAll(m.key)),
        sha(files[i]),
        "evidence file is byte-identical",
      );
    }
    assert.ok(readdirSync(dirB).length > 0);
    n.close();
    // --- the wrong secret cannot read the backup or the files ---
    const wrong = createApp({
      secret: "a-completely-different-secret-0123456789abcdef",
      dataDir: mkdtempSync(join(tmpdir(), "dr-c-")),
      remoteStore: client(s3.url),
    });
    assert.throws(() => readBackup(backupBytes, wrong.rt.keys.derive("backup")));
    await assert.rejects(() => wrong.rt.blobs.readAll(metas[0].key));
    wrong.close();
  } finally {
    await s3.close();
    rmSync(dirB, { recursive: true, force: true });
  }
});
