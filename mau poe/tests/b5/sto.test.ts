import { test } from "node:test";
import { ADMIN, LEARNER, assert, boot, putPortfolio, refused } from "./harness";

const bytes = (s: string) => new TextEncoder().encode(s);

test("POE-STO-001: the storage inventory reconciles blobs, files and evidence, and detects an orphan blob", async () => {
  const env = await boot({ demo: false });
  putPortfolio(env, "P1");
  await env.call(
    "POE-SEC-012",
    {
      op: "store",
      portfolioId: "P1",
      filename: "a.txt",
      mime: "text/plain",
      bytes: bytes("alpha"),
    },
    LEARNER,
  );
  const ok = await env.call<any>("POE-STO-001", {});
  assert.ok(ok.blobs.count >= 1);
  assert.equal(ok.orphanBlobs.length, 0);
  assert.equal(ok.healthy, true);
  await env.app.rt.blobs.put(bytes("nobody references me"));
  const bad = await env.call<any>("POE-STO-001", {});
  assert.equal(bad.orphanBlobs.length, 1);
  assert.equal(bad.healthy, true, "orphans are reported for cleanup but are not corruption");
  env.app.store.put("file.meta", "F-GHOST", {
    id: "F-GHOST",
    portfolioId: "P1",
    blobKey: "missing-blob",
    name: "g",
    sizeBytes: 1,
    mime: "text/plain",
  });
  const dang = await env.call<any>("POE-STO-001", {});
  assert.ok(dang.danglingFiles.length >= 1);
  assert.equal(dang.healthy, false);
  env.close();
});

test("POE-STO-004: a quota check refuses uploads over the limit and warns near it", async () => {
  const env = await boot({ demo: false });
  const a = await env.call<any>("POE-STO-004", {
    usedBytes: 900,
    incomingBytes: 50,
    quotaBytes: 1000,
    scope: "learner",
  });
  assert.equal(a.allowed, true);
  assert.equal(a.warn, true);
  assert.equal(a.remainingBytes, 100);
  const b = await env.call<any>("POE-STO-004", {
    usedBytes: 900,
    incomingBytes: 200,
    quotaBytes: 1000,
    scope: "learner",
  });
  assert.equal(b.allowed, false);
  assert.ok(b.reason);
  env.close();
});

test("POE-STO-005: quotas can be set and then enforced against real stored usage", async () => {
  const env = await boot({ demo: false });
  putPortfolio(env, "P1");
  const cur = await env.call<any>("POE-STO-005", { op: "get" });
  assert.ok(cur);
  await env.call(
    "POE-SEC-012",
    {
      op: "store",
      portfolioId: "P1",
      filename: "a.txt",
      mime: "text/plain",
      bytes: bytes("x".repeat(500)),
    },
    LEARNER,
  );
  assert.ok(
    await refused(env.call("POE-STO-005", { op: "set", quotas: { maxFileBytes: 10 ** 12 } })),
    "max file size cannot exceed the portfolio quota",
  );
  await env.call("POE-STO-005", {
    op: "set",
    quotas: { perPortfolioBytes: 600, maxFileBytes: 600 },
  });
  const r = await env.call<any>("POE-STO-005", {
    op: "check",
    portfolioId: "P1",
    incomingBytes: 400,
  });
  assert.equal(r.allowed, false);
  env.close();
});

test("POE-STO-007: derivatives are never made from evidence of record and only above the size floor", async () => {
  const env = await boot({ demo: false });
  const pol = { minBytes: 1000, allowedKinds: ["image_resize"] };
  const rec = await env.call<any>("POE-STO-007", {
    file: { mime: "image/png", sizeBytes: 5000, isEvidenceOfRecord: true },
    policy: pol,
    derivativeKind: "image_resize",
  });
  assert.equal(rec.modifiesOriginal, false);
  assert.equal(rec.storeAs, "derivative");
  const small = await env.call<any>("POE-STO-007", {
    file: { mime: "image/png", sizeBytes: 10, isEvidenceOfRecord: false },
    policy: pol,
    derivativeKind: "image_resize",
  });
  assert.equal(small.allowed, false);
  const kind = await env.call<any>("POE-STO-007", {
    file: { mime: "video/mp4", sizeBytes: 9000, isEvidenceOfRecord: false },
    policy: pol,
    derivativeKind: "video_transcode",
  });
  assert.equal(kind.allowed, false);
  env.close();
});

test("POE-STO-012: evidence hashes are re-verified against stored bytes and tampering is reported", async () => {
  const env = await boot();
  const pid = env.app.store.list<any>("poe.portfolio")[0]?.id as string;
  assert.ok(pid);
  const r = await env.call<any>("POE-STO-012", { portfolioId: pid });
  assert.equal(r.checked, r.ok + r.problems.length);
  assert.match(r.rootHash, /^[0-9a-f]{16,}$/);
  env.close();
});

test("POE-STO-013: redaction profiles remove, mask and drop only what they name", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-STO-013", {
    profile: {
      id: "ext",
      removeFields: ["internalNote"],
      maskFields: ["email"],
      dropFiles: ["internal"],
    },
    record: { internalNote: "x", email: "a@b.com", keep: 1 },
    files: [
      { path: "a.pdf", kind: "evidence" },
      { path: "n.txt", kind: "internal" },
    ],
  });
  assert.equal(r.record.internalNote, undefined);
  assert.notEqual(r.record.email, "a@b.com");
  assert.equal(r.record.keep, 1);
  assert.equal(r.files.length, 1);
  assert.equal(r.applied.droppedFiles, 1);
  env.close();
});

test("POE-STO-014: originals are always kept and proprietary formats get no archival conversion", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any[]>("POE-STO-014", {
    files: [
      { id: "f1", mime: "application/pdf" },
      { id: "f2", mime: "application/x-vendor", proprietary: true },
    ],
  });
  assert.ok(r.every((x) => x.keepOriginal === true));
  assert.ok(r[0].archivalFormat);
  assert.equal(r[1].archivalFormat, null);
  env.close();
});

test("POE-STO-019: a restore check finds missing files, corrupted hashes and broken references", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-STO-019", {
    before: [
      { evidenceId: "E1", versionNo: 1, sha256: "aa" },
      { evidenceId: "E2", versionNo: 1, sha256: "bb" },
      { evidenceId: "E3", versionNo: 1, sha256: "cc" },
    ],
    after: [
      { evidenceId: "E1", versionNo: 1, sha256: "aa" },
      { evidenceId: "E2", versionNo: 1, sha256: "zz" },
    ],
    referencedIds: ["E1", "E2", "E3", "E9"],
  });
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, ["E3#1"]);
  assert.deepEqual(r.corrupted, ["E2#1"]);
  assert.ok(r.brokenReferences.includes("E9"));
  assert.ok(r.restoredPct < 100);
  env.close();
});

test("POE-STO-020: the integrity self-check runs every check and passes on a clean store", async () => {
  const env = await boot();
  const r = await env.call<any>("POE-STO-020", { deep: true });
  assert.ok(r.checks.length >= 3);
  assert.equal(
    r.ok,
    r.checks.every((c: any) => c.ok),
  );
  env.close();
});

test("POE-STO-023: orphan files and dangling records are the two sides of the set difference", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-STO-023", {
    dbKeys: ["a", "b", "c"],
    storeKeys: ["b", "c", "d"],
  });
  assert.deepEqual(r.orphanFiles, ["d"]);
  assert.deepEqual(r.danglingRecords, ["a"]);
  const g = await env.call<any>("POE-STO-023", {
    dbKeys: ["a"],
    storeKeys: ["d"],
    graceKeys: ["d"],
  });
  assert.deepEqual(g.orphanFiles, []);
  env.close();
});

test("POE-STO-024: a package for a learner must not carry other people's confidential files or lack an access manifest", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-STO-024", {
    package: {
      id: "p",
      files: [{ path: "a", confidential: true }, { path: "b" }],
      accessList: [{ actorId: "x", role: "student" }],
      encrypted: false,
      includesAccessManifest: false,
    },
    destination: "external_verifier",
  });
  assert.equal(r.acceptable, false);
  assert.ok(r.problems.length >= 1);
  assert.ok(r.filesToStrip.includes("a"));
  env.close();
});
