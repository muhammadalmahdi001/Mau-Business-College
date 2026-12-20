import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, rmSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { EncryptedBlobStore } from "../../src/backend/runtime/blobs";
import { MemoryStore } from "../../src/backend/runtime/store";
import { B2Client, type RemoteObjects } from "../../src/backend/runtime/b2";
import { deriveKey } from "../../src/backend/core/crypto";
import { startMockS3, type MockS3 } from "./mock-s3";

const CRED = {
  keyId: "K000TESTKEYID",
  secret: "testApplicationKey/abc+123",
  region: "us-west-004",
  bucket: "poe-evidence-test",
};
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
async function rig(extra: { cacheMax?: number; ring2?: boolean } = {}) {
  const s3 = await startMockS3(CRED);
  const dir = mkdtempSync(join(tmpdir(), "blobr-"));
  const store = new MemoryStore();
  const remote = new B2Client({
    keyId: CRED.keyId,
    applicationKey: CRED.secret,
    region: CRED.region,
    bucket: CRED.bucket,
    endpoint: s3.url,
    prefix: "poe/",
    baseDelayMs: 1,
    sleep: async () => {},
    maxAttempts: 2,
    partSizeBytes: 64 * 1024,
    multipartThresholdBytes: 300 * 1024,
  });
  const ring = {
    current: "k1",
    keys: {
      k1: deriveKey("blob-test-secret", "k1"),
      ...(extra.ring2 ? { k2: deriveKey("blob-test-secret", "k2") } : {}),
    },
  };
  const blobs = new EncryptedBlobStore(
    join(dir, "blobs"),
    ring as never,
    store,
    () => new Date(),
    remote,
    extra.cacheMax,
  );
  return {
    s3,
    dir,
    store,
    remote,
    ring,
    blobs,
    done: async () => {
      await s3.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
const cipherFiles = (dir: string) => {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true }))
      e.isDirectory() ? walk(join(d, e.name)) : /\.pbl$/.test(e.name) && out.push(join(d, e.name));
  };
  if (existsSync(dir)) walk(dir);
  return out;
};

test("POE-F9-BLOB-001: a stored file is uploaded as ciphertext only, and the record says so", async () => {
  const r = await rig();
  try {
    const body = Buffer.from("EVIDENCE-PLAINTEXT-MARKER ".repeat(2000));
    const m = await r.blobs.put(body);
    assert.equal(m.remote, true);
    assert.equal(r.s3.objects.size, 1);
    const up = [...r.s3.objects.values()][0];
    assert.ok(
      !up.includes("EVIDENCE-PLAINTEXT-MARKER"),
      "the bucket never holds readable evidence",
    );
    assert.ok(up.length > body.length);
    assert.equal(sha(await r.blobs.readAll(m.key)), m.sha256);
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-002: if the upload fails the file is refused and nothing half-stored remains", async () => {
  const r = await rig();
  try {
    r.s3.failNext.push({ status: 500, times: 99, method: "PUT" });
    await assert.rejects(
      () => r.blobs.put(randomBytes(5000)),
      (e: any) => e.code === "REMOTE_STORE_FAILED" && e.status === 503,
    );
    assert.equal(r.blobs.list().length, 0);
    assert.equal(cipherFiles(join(r.dir, "blobs")).length, 0);
    assert.equal(r.blobs.counters.uploadFailures, 1);
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-003: the local cache is trimmed, then a read fetches the file back and it still decrypts and verifies", async () => {
  const r = await rig();
  try {
    const body = randomBytes(150_000);
    const m = await r.blobs.put(body);
    const m2 = await r.blobs.put(randomBytes(150_000));
    assert.equal(cipherFiles(join(r.dir, "blobs")).length, 2);
    const t = r.blobs.trimCache(160_000);
    assert.equal(t.evicted, 1, JSON.stringify(t));
    assert.equal(cipherFiles(join(r.dir, "blobs")).length, 1);
    const evicted = [m, m2].find(
      (x) =>
        !existsSync(join(r.dir, "blobs", x.key.slice(0, 2), x.key.slice(2, 4), `${x.key}.pbl`)),
    )!;
    assert.ok(evicted);
    const back = await r.blobs.readAll(evicted.key);
    assert.equal(sha(back), evicted.sha256);
    assert.equal(r.blobs.counters.fetched, 1);
    assert.deepEqual(await r.blobs.verify(evicted.key), { ok: true });
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-004: concurrent reads of an evicted file download it once", async () => {
  const r = await rig();
  try {
    const m = await r.blobs.put(randomBytes(120_000));
    r.blobs.trimCache(0);
    assert.equal(cipherFiles(join(r.dir, "blobs")).length, 0);
    const before = r.s3.calls.filter((c) => c.startsWith("GET") && c.includes(".pbl")).length;
    const all = await Promise.all([1, 2, 3, 4, 5].map(() => r.blobs.readAll(m.key)));
    assert.ok(all.every((b) => sha(b) === m.sha256));
    assert.equal(
      r.s3.calls.filter((c) => c.startsWith("GET") && c.includes(".pbl")).length - before,
      1,
    );
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-005: files that are not confirmed remote (staging pieces) are never evicted and never uploaded", async () => {
  const r = await rig();
  try {
    const piece = await r.blobs.put(randomBytes(40_000), { localOnly: true });
    assert.equal(piece.remote, undefined);
    assert.equal(r.s3.objects.size, 0);
    assert.equal(r.blobs.trimCache(0).evicted, 0);
    assert.equal(sha(await r.blobs.readAll(piece.key)), piece.sha256);
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-006: identical content is stored once, counted twice, and removed only after the last release", async () => {
  const r = await rig();
  try {
    const body = randomBytes(20_000);
    const a = await r.blobs.put(body);
    const b = await r.blobs.put(body);
    assert.equal(a.key, b.key);
    assert.equal(r.blobs.head(a.key)!.refs, 2);
    assert.equal(r.s3.objects.size, 1);
    assert.equal(
      r.s3.calls.filter((c) => c.startsWith("PUT")).length,
      1,
      "the second put did not upload again",
    );
    assert.equal(r.blobs.release(a.key).removed, false);
    assert.equal((await r.blobs.drainRemoteDeletes()).deleted, 0);
    assert.equal(r.s3.objects.size, 1);
    assert.equal(r.blobs.release(a.key).removed, true);
    assert.equal(r.blobs.storageInfo().pendingRemoteDeletes, 1);
    assert.deepEqual(await r.blobs.drainRemoteDeletes(), { deleted: 1, failed: 0, pending: 0 });
    assert.equal(r.s3.objects.size, 0);
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-007: content that is re-stored before the remote delete runs cancels the delete (no data loss)", async () => {
  const r = await rig();
  try {
    const body = randomBytes(20_000);
    const a = await r.blobs.put(body);
    r.blobs.release(a.key);
    assert.equal(r.blobs.storageInfo().pendingRemoteDeletes, 1);
    const again = await r.blobs.put(body);
    assert.equal(r.blobs.storageInfo().pendingRemoteDeletes, 0);
    await r.blobs.drainRemoteDeletes();
    assert.equal(r.s3.objects.size, 1);
    assert.equal(sha(await r.blobs.readAll(again.key)), again.sha256);
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-008: a remote delete that fails stays queued and succeeds on the next pass", async () => {
  const r = await rig();
  try {
    const a = await r.blobs.put(randomBytes(9000));
    r.blobs.release(a.key);
    r.s3.failNext.push({ status: 500, times: 99, method: "DELETE" });
    assert.equal((await r.blobs.drainRemoteDeletes()).failed, 1);
    assert.equal(r.s3.objects.size, 1);
    r.s3.failNext.length = 0;
    assert.deepEqual(await r.blobs.drainRemoteDeletes(), { deleted: 1, failed: 0, pending: 0 });
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-009: verify catches a remote copy that was deleted or truncated behind our back", async () => {
  const r = await rig();
  try {
    const m = await r.blobs.put(randomBytes(30_000));
    assert.deepEqual(await r.blobs.verify(m.key), { ok: true });
    const k = [...r.s3.objects.keys()][0];
    const full = r.s3.objects.get(k)!;
    r.s3.objects.set(k, full.subarray(0, full.length - 10));
    const v1 = await r.blobs.verify(m.key);
    assert.equal(v1.ok, false);
    assert.match(String(v1.reason), /bytes/);
    r.s3.objects.delete(k);
    const v2 = await r.blobs.verify(m.key);
    assert.equal(v2.ok, false);
    assert.match(String(v2.reason), /missing/);
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-010: after the disk is lost, every file can still be read from the bucket", async () => {
  const r = await rig();
  try {
    const items = [randomBytes(10_000), randomBytes(400_000)].map((b) => ({ b }));
    const metas = [];
    for (const i of items) metas.push(await r.blobs.put(i.b));
    rmSync(join(r.dir, "blobs"), { recursive: true, force: true });
    const fresh = new EncryptedBlobStore(
      join(r.dir, "blobs2"),
      r.ring as never,
      r.store,
      () => new Date(),
      r.remote,
    );
    for (const [i, m] of metas.entries())
      assert.ok(Buffer.from(await fresh.readAll(m.key)).equals(items[i].b));
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-011: key rotation re-wraps the remote copy too, and old keys are no longer needed", async () => {
  const r = await rig({ ring2: true });
  try {
    const body = randomBytes(60_000);
    const m = await r.blobs.put(body);
    const before = Buffer.from([...r.s3.objects.values()][0]);
    const n = await r.blobs.rewrapKeys("k2");
    assert.equal(n.rewrapped, 1);
    const after = [...r.s3.objects.values()][0];
    assert.ok(!after.equals(before), "the bucket copy changed");
    assert.equal(r.blobs.head(m.key)!.keyId, "k2");
    r.blobs.trimCache(0);
    const only2 = new EncryptedBlobStore(
      join(r.dir, "only2"),
      { current: "k2", keys: { k2: r.ring.keys.k2 } } as never,
      r.store,
      () => new Date(),
      r.remote,
    );
    assert.ok(Buffer.from(await only2.readAll(m.key)).equals(body));
  } finally {
    await r.done();
  }
});

test("POE-F9-BLOB-012: switching an existing installation to B2 uploads what is already on disk", async () => {
  const s3 = await startMockS3(CRED);
  const dir = mkdtempSync(join(tmpdir(), "blobm-"));
  const store = new MemoryStore();
  const ring = { current: "k1", keys: { k1: deriveKey("s", "k1") } };
  try {
    const old = new EncryptedBlobStore(join(dir, "b"), ring as never, store, () => new Date());
    const metas = [await old.put(randomBytes(5000)), await old.put(randomBytes(7000))];
    const remote = new B2Client({
      keyId: CRED.keyId,
      applicationKey: CRED.secret,
      region: CRED.region,
      bucket: CRED.bucket,
      endpoint: s3.url,
      baseDelayMs: 1,
      sleep: async () => {},
    });
    const now = new EncryptedBlobStore(
      join(dir, "b"),
      ring as never,
      store,
      () => new Date(),
      remote,
    );
    assert.deepEqual(await now.migrateToRemote(), { uploaded: 2, failed: 0, remaining: 0 });
    assert.equal(s3.objects.size, 2);
    assert.ok(now.list().every((m) => m.remote));
    now.trimCache(0);
    for (const m of metas) assert.equal(sha(await now.readAll(m.key)), m.sha256);
  } finally {
    await s3.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("POE-F9-BLOB-013: a large video-sized file (multipart) is stored, evicted and streamed back intact", async () => {
  const r = await rig();
  try {
    const body = randomBytes(900_000);
    const m = await r.blobs.put(
      (async function* () {
        for (let i = 0; i < body.length; i += 100_000) yield body.subarray(i, i + 100_000);
      })(),
    );
    assert.ok(
      r.s3.calls.some((c) => c.includes("uploads")),
      "multipart used",
    );
    r.blobs.trimCache(0);
    const chunks: Buffer[] = [];
    for await (const c of r.blobs.read(m.key)) chunks.push(Buffer.from(c));
    assert.ok(Buffer.concat(chunks).equals(body));
  } finally {
    await r.done();
  }
});
void statSync;
void writeFileSync;
void ({} as RemoteObjects);
void ({} as MockS3);
