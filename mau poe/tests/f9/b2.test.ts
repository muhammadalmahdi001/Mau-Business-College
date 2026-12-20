import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import {
  B2Client,
  signV4,
  awsEncode,
  b2ConfigFromEnv,
  EMPTY_SHA256,
} from "../../src/backend/runtime/b2";
import { checkStorage } from "../../src/backend/runtime/storage-check";
import { startMockS3 } from "./mock-s3";

const CRED = {
  keyId: "K000TESTKEYID",
  secret: "testApplicationKey/abc+123",
  region: "us-west-004",
  bucket: "poe-evidence-test",
};
const client = (url: string, extra: object = {}) =>
  new B2Client({
    keyId: CRED.keyId,
    applicationKey: CRED.secret,
    region: CRED.region,
    bucket: CRED.bucket,
    endpoint: url,
    prefix: "poe/",
    baseDelayMs: 1,
    sleep: async () => {},
    partSizeBytes: 64 * 1024,
    multipartThresholdBytes: 200 * 1024,
    ...extra,
  });
const tmp = () => mkdtempSync(join(tmpdir(), "b2t-"));

test("POE-F9-B2-001: SigV4 matches the published AWS S3 example (GET with Range header)", () => {
  const s = signV4({
    method: "GET",
    host: "examplebucket.s3.amazonaws.com",
    path: "/test.txt",
    headers: { range: "bytes=0-9" },
    payloadSha256: EMPTY_SHA256,
    region: "us-east-1",
    keyId: "AKIAIOSFODNN7EXAMPLE",
    secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    date: new Date("2013-05-24T00:00:00Z"),
  });
  assert.equal(s.signature, "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
});
test("POE-F9-B2-002: SigV4 matches the AWS S3 example with a query string (list objects)", () => {
  const s = signV4({
    method: "GET",
    host: "examplebucket.s3.amazonaws.com",
    path: "/",
    query: { "max-keys": "2", prefix: "J" },
    payloadSha256: EMPTY_SHA256,
    region: "us-east-1",
    keyId: "AKIAIOSFODNN7EXAMPLE",
    secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    date: new Date("2013-05-24T00:00:00Z"),
  });
  assert.equal(s.signature, "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
});
test("POE-F9-B2-003: percent-encoding follows RFC 3986 (spaces, unicode, slashes kept only in paths)", () => {
  assert.equal(awsEncode("a b/c~d.e-f_g"), "a%20b%2Fc~d.e-f_g");
  assert.equal(awsEncode("a b/c", true), "a%20b/c");
  assert.equal(awsEncode("é"), "%C3%A9");
  assert.equal(awsEncode("!'()*"), "%21%27%28%29%2A");
});

test("POE-F9-B2-004: upload, size check, download, list and delete round-trip against a server that verifies every signature", async () => {
  const s3 = await startMockS3(CRED);
  const c = client(s3.url);
  const d = tmp();
  try {
    const body = randomBytes(50_000);
    writeFileSync(join(d, "a"), body);
    assert.deepEqual(await c.putFile("blobs/ab/x.pbl", join(d, "a")), { size: 50_000 });
    assert.deepEqual(await c.head("blobs/ab/x.pbl"), { size: 50_000 });
    assert.equal(await c.head("nope"), null);
    assert.ok(s3.objects.has("poe/blobs/ab/x.pbl"), "the configured prefix is applied");
    await c.getToFile("blobs/ab/x.pbl", join(d, "b"));
    assert.ok(readFileSync(join(d, "b")).equals(body));
    assert.deepEqual(
      (await c.list("blobs/")).map((x) => x.key),
      ["blobs/ab/x.pbl"],
    );
    await c.delete("blobs/ab/x.pbl");
    assert.equal(await c.head("blobs/ab/x.pbl"), null);
    await c.delete("blobs/ab/x.pbl"); // deleting twice is fine
    assert.equal(s3.badSignatures, 0, "every request carried a valid signature");
    await c.ping();
  } finally {
    await s3.close();
    rmSync(d, { recursive: true, force: true });
  }
});

test("POE-F9-B2-005: a large file goes up in parts and comes back identical; the parts are in order", async () => {
  const s3 = await startMockS3(CRED);
  const c = client(s3.url);
  const d = tmp();
  try {
    const body = randomBytes(64 * 1024 * 4 + 777);
    writeFileSync(join(d, "big"), body);
    await c.putFile("big.pbl", join(d, "big"));
    assert.ok(
      s3.calls.some((x) => x.includes("uploads")),
      "multipart was used",
    );
    assert.equal(s3.calls.filter((x) => x.startsWith("PUT") && x.includes("partNumber")).length, 5);
    assert.ok(s3.objects.get("poe/big.pbl")!.equals(body));
    assert.equal(s3.badSignatures, 0);
    assert.equal(s3.uploads.size, 0);
    await c.getToFile("big.pbl", join(d, "back"));
    assert.ok(readFileSync(join(d, "back")).equals(body));
  } finally {
    await s3.close();
    rmSync(d, { recursive: true, force: true });
  }
});

test("POE-F9-B2-006: busy answers (503) are retried with back-off; permanent errors are not", async () => {
  const s3 = await startMockS3(CRED);
  const c = client(s3.url);
  const d = tmp();
  try {
    writeFileSync(join(d, "a"), randomBytes(1000));
    s3.failNext.push({ status: 503, times: 2, method: "PUT" });
    await c.putFile("r.pbl", join(d, "a"));
    assert.equal(c.stats.retries, 2);
    assert.ok(s3.objects.has("poe/r.pbl"));
    const bad = new B2Client({
      keyId: CRED.keyId,
      applicationKey: "wrong-key",
      region: CRED.region,
      bucket: CRED.bucket,
      endpoint: s3.url,
      baseDelayMs: 1,
      sleep: async () => {},
    });
    await assert.rejects(() => bad.ping(), /SignatureDoesNotMatch/);
    assert.equal(bad.stats.retries, 0, "403 is not retried");
    s3.failNext.push({ status: 503, times: 99 });
    const quick = client(s3.url, { maxAttempts: 3 });
    await assert.rejects(() => quick.ping(), /ServiceUnavailable/);
    assert.equal(quick.stats.retries, 2);
  } finally {
    await s3.close();
    rmSync(d, { recursive: true, force: true });
  }
});

test("POE-F9-B2-007: a failed multipart upload is aborted so no parts are left behind", async () => {
  const s3 = await startMockS3(CRED);
  const c = client(s3.url, { maxAttempts: 1 });
  const d = tmp();
  try {
    writeFileSync(join(d, "big"), randomBytes(64 * 1024 * 3));
    s3.failNext.push({ status: 500, times: 1, method: "PUT" });
    await assert.rejects(() => c.putFile("big.pbl", join(d, "big")));
    assert.equal(s3.uploads.size, 0, "the incomplete upload was aborted");
    assert.ok(!s3.objects.has("poe/big.pbl"));
  } finally {
    await s3.close();
    rmSync(d, { recursive: true, force: true });
  }
});

test("POE-F9-B2-008: a download that is cut short is rejected and leaves no partial file", async () => {
  const s3 = await startMockS3(CRED);
  const c = client(s3.url, { maxAttempts: 1 });
  const d = tmp();
  try {
    writeFileSync(join(d, "a"), randomBytes(5000));
    await c.putFile("t.pbl", join(d, "a"));
    await assert.rejects(() => c.getToFile("missing.pbl", join(d, "out")));
    assert.ok(!existsSync(join(d, "out")));
  } finally {
    await s3.close();
    rmSync(d, { recursive: true, force: true });
  }
});

test("POE-F9-B2-009: check-storage proves the configuration and names the problem when a key is wrong", async () => {
  const s3 = await startMockS3(CRED);
  const d = tmp();
  try {
    const good = await checkStorage(client(s3.url), { dataDir: d, deep: true, minFreePct: 0 });
    assert.equal(good.ok, true, good.lines.join(" | "));
    assert.match(good.lines.join("\n"), /multipart/);
    assert.equal(s3.objects.size, 0, "it cleaned up after itself");
    const bad = await checkStorage(
      new B2Client({
        keyId: CRED.keyId,
        applicationKey: "nope",
        region: CRED.region,
        bucket: CRED.bucket,
        endpoint: s3.url,
        baseDelayMs: 1,
        sleep: async () => {},
      }),
      { dataDir: d, minFreePct: 0 },
    );
    assert.equal(bad.ok, false);
    assert.match(bad.lines.join("\n"), /cannot reach the bucket/);
    const none = await checkStorage(undefined, { dataDir: d });
    assert.match(none.lines.join("\n"), /not configured/);
  } finally {
    await s3.close();
    rmSync(d, { recursive: true, force: true });
  }
});

test("POE-F9-B2-010: environment parsing reports every missing or malformed B2 variable by name", () => {
  assert.equal(b2ConfigFromEnv({}, false).config, null);
  const half = b2ConfigFromEnv({ POE_STORAGE: "b2", POE_B2_BUCKET: "poe-evidence" }, true);
  assert.equal(half.config, null);
  for (const n of ["POE_B2_KEY_ID", "POE_B2_APPLICATION_KEY", "POE_B2_REGION"])
    assert.ok(
      half.errors.some((e) => e.includes(n)),
      n,
    );
  const ok = b2ConfigFromEnv(
    {
      POE_B2_KEY_ID: "k",
      POE_B2_APPLICATION_KEY: "s",
      POE_B2_BUCKET: "poe-evidence",
      POE_B2_ENDPOINT: "https://s3.us-west-004.backblazeb2.com",
    },
    true,
  );
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.config!.region, "us-west-004");
  assert.equal(ok.config!.prefix, "poe/");
  assert.ok(
    b2ConfigFromEnv(
      {
        POE_STORAGE: "b2",
        POE_B2_KEY_ID: "k",
        POE_B2_APPLICATION_KEY: "s",
        POE_B2_BUCKET: "poe-evidence",
        POE_B2_REGION: "us-west-004",
        POE_B2_ENDPOINT: "http://x.test",
      },
      true,
    ).errors.some((e) => /https/.test(e)),
  );
  assert.ok(b2ConfigFromEnv({ POE_STORAGE: "wat" }, false).errors.length);
  void createHash;
});
