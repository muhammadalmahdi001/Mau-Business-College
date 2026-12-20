import { test } from "node:test";
import { createHash } from "node:crypto";
import { ADMIN, LEARNER, assert, boot, refused } from "./harness";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

test("POE-AUD-001: content hashes are real SHA-256 and a mismatch against the expected value is reported", async () => {
  const env = await boot({ demo: false });
  const a = await env.call<any>("POE-AUD-001", { content: "hello", expectedSha256: sha("hello") });
  assert.equal(a.sha256, sha("hello"));
  assert.equal(a.matchesExpected, true);
  const b = await env.call<any>("POE-AUD-001", { content: "hello", expectedSha256: sha("hellp") });
  assert.equal(b.matchesExpected, false);
  env.close();
});

test("POE-AUD-011: audit records are appended to the hash chain and can be filtered", async () => {
  const env = await boot({ demo: false });
  await env.call("POE-AUD-011", {
    op: "record",
    action: "manual.note",
    entity: "portfolio",
    entityId: "P1",
    reason: "checked by hand",
  });
  const l = await env.call<any>("POE-AUD-011", { op: "list", actionPrefix: "manual." });
  assert.equal(l.entries?.length ?? l.records?.length, 1);
  env.close();
});

test("POE-AUD-012: tampered and missing files are told apart from intact ones", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-AUD-012", {
    recorded: [
      { evidenceId: "E1", versionNo: 1, sha256: "a" },
      { evidenceId: "E2", versionNo: 1, sha256: "b" },
      { evidenceId: "E3", versionNo: 1, sha256: "c" },
    ],
    observed: [
      { evidenceId: "E1", versionNo: 1, sha256: "a" },
      { evidenceId: "E2", versionNo: 1, sha256: "X" },
      { evidenceId: "E3", versionNo: 1, sha256: null },
    ],
  });
  assert.equal(r.intact, 1);
  assert.deepEqual(r.tampered, [{ evidenceId: "E2", versionNo: 1 }]);
  assert.equal(r.missingFiles.length, 1);
  env.close();
});

test("POE-AUD-016: a disposal cannot proceed under legal hold or without approval", async () => {
  const env = await boot({ demo: false });
  const asOf = env.clock.now.toISOString();
  const base = {
    recordClass: "portfolio",
    recordIds: ["P1"],
    retentionEndedOn: "2020-01-01",
    legalHoldIds: [] as string[],
    method: "secure_delete" as const,
  };
  assert.ok(
    await refused(
      env.call("POE-AUD-016", {
        disposal: { ...base, legalHoldIds: ["H1"], approvedBy: "U-admin2" },
        asOf,
      }),
    ),
  );
  assert.ok(await refused(env.call("POE-AUD-016", { disposal: base, asOf })));
  const ok = await env.call<any>("POE-AUD-016", {
    disposal: { ...base, approvedBy: "U-admin2" },
    asOf,
  });
  assert.equal(ok.entry.recordClass, "portfolio");
  env.close();
});

test("POE-AUD-018: the chain verifies, checkpoints, and an attempted rewrite is rejected", async () => {
  const env = await boot();
  const cp = await env.call<any>("POE-AUD-018", { op: "checkpoint" });
  assert.ok(cp);
  const v = await env.call<any>("POE-AUD-018", { op: "verify" });
  assert.equal(v.intact, true);
  assert.deepEqual(v.problems, []);
  assert.ok(await refused(env.call("POE-AUD-018", { op: "attempt_rewrite", seq: 1 })));
  env.close();
});

test("POE-AUD-019: manifest verification reports mismatched, missing and unexpected files", async () => {
  const env = await boot({ demo: false });
  const r = await env.call<any>("POE-AUD-019", {
    manifest: {
      items: [
        { path: "a", sha256: "1" },
        { path: "b", sha256: "2" },
        { path: "c", sha256: "3" },
      ],
    },
    files: [
      { path: "a", sha256: "1" },
      { path: "b", sha256: "X" },
      { path: "z", sha256: "9" },
    ],
  });
  assert.equal(r.valid, false);
  assert.deepEqual(r.mismatched, ["b"]);
  assert.deepEqual(r.missing, ["c"]);
  assert.deepEqual(r.unexpected, ["z"]);
  env.close();
});

test("POE-AUD-020: instants are shown in Nairobi time by default and in UTC when asked", async () => {
  const env = await boot({ demo: false });
  const n = await env.call<any>("POE-AUD-020", { instantUtc: "2026-10-22T21:30:00Z" });
  assert.equal(n.utcIso, "2026-10-22T21:30:00.000Z");
  assert.match(n.display, /23/);
  assert.match(n.display, /01:30|1:30|2026-10-23|23 Oct/);
  const u = await env.call<any>("POE-AUD-020", {
    instantUtc: "2026-10-22T21:30:00Z",
    timeZone: "UTC",
  });
  assert.equal(u.timeZone, "UTC");
  env.close();
});

test("POE-AUD-018: an audit entry with an undefined field still verifies after it has been stored (canonical hashing ignores undefined keys)", async () => {
  const env = await boot({ demo: false });
  env.app.rt.audit({
    actor: "U",
    action: "x.y",
    entity: "e",
    entityId: "1",
    reason: undefined,
  } as any);
  const v = await env.call<any>("POE-AUD-018", { op: "verify" });
  assert.equal(v.intact, true, JSON.stringify(v.problems));
  const x = await env.call<any>("POE-ADM-024", {});
  assert.equal(x.chainIntact, true);
  env.close();
});
