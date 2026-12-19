import test from "node:test";
import assert from "node:assert/strict";
import * as rel from "../src/lib/a41-rel-rules.ts";

test("REL008 semantic versions", () => {
  assert.equal(rel.bumpVersion("1.4.2", "minor"), "1.5.0");
  assert.equal(rel.bumpVersion("1.4.2", "major"), "2.0.0");
  assert.equal(rel.bumpVersion("1.4.2", "patch"), "1.4.3");
  assert.equal(rel.versionProblem("1.5.0", "stable", ["1.4.2"], "1.4.2"), null);
  assert.ok(rel.versionProblem("1.4.2", "stable", ["1.4.2"], "1.4.2"), "duplicate version refused");
  assert.ok(
    rel.versionProblem("1.3.0", "stable", ["1.4.2"], "1.4.2"),
    "older than latest stable refused",
  );
  assert.ok(rel.versionProblem("banana", "stable", [], null));
});

test("REL018 approval needs two other people, one technical", () => {
  const a = (id: string, role: string, decision = "approve") => ({
    approverId: id,
    approverRole: role,
    decision,
  });
  const own = rel.approvalState("author", [a("author", "ICT_ADMIN"), a("p", "PRINCIPAL")]);
  assert.equal(own.approved, false);
  assert.equal(own.approvals, 1); // the author's own approval does not count
  assert.equal(
    rel.approvalState("author", [a("q", "QA_OFFICER"), a("p", "PRINCIPAL")]).approved,
    true,
  );
  assert.equal(
    rel.approvalState("author", [a("p", "PRINCIPAL"), a("d", "DEPUTY_PRINCIPAL")]).approved,
    false,
  ); // no technical approver
  assert.equal(
    rel.approvalState("author", [a("q", "QA_OFFICER"), a("p", "PRINCIPAL", "reject")]).approved,
    false,
  );
  assert.equal(
    rel.approvalProblem({
      role: "TRAINER",
      approverId: "x",
      createdById: "a",
      status: "pending_approval",
      decision: "approve",
    }),
    "Your role cannot approve releases.",
  );
  assert.equal(
    rel.approvalProblem({
      role: "PRINCIPAL",
      approverId: "a",
      createdById: "a",
      status: "pending_approval",
      decision: "approve",
    }),
    "You cannot approve a release you prepared.",
  );
  assert.equal(
    rel.approvalProblem({
      role: "PRINCIPAL",
      approverId: "b",
      createdById: "a",
      status: "draft",
      decision: "approve",
    }),
    "This release is not waiting for approval.",
  );
});

test("REL005 secrets: fingerprints only, weak production values refused", () => {
  assert.equal(rel.fingerprint("abc").length, 8);
  assert.notEqual(rel.fingerprint("a"), rel.fingerprint("b"));
  assert.equal(rel.weakSecret("short", "production"), true);
  assert.equal(rel.weakSecret("short", "test"), false);
  assert.equal(rel.weakSecret("x".repeat(40) + "Qz9", "production"), false);
});

test("REL007 pending and destructive migrations", () => {
  assert.deepEqual(
    rel.pendingMigrations(["20260102_b", "20260101_a", "20260103_c"], ["20260101_a"]),
    ["20260102_b", "20260103_c"],
  );
  const d = rel.destructiveStatements(
    'ALTER TABLE "A" ADD COLUMN x text;\nDROP TABLE "B";\nALTER TABLE "C" DROP COLUMN y;',
  );
  assert.equal(d.length, 2);
  assert.ok(d[0].includes("DROP TABLE"));
  assert.deepEqual(rel.destructiveStatements('CREATE TABLE "Z" (id text);'), []);
});

test("REL012 smoke tests judge status and latency", () => {
  const checks = [{ name: "health", path: "/api/health", expect: [200], maxMs: 1000 }] as never;
  const good = rel.evaluateSmoke([{ name: "health", status: 200, ms: 50 }], checks),
    slow = rel.evaluateSmoke([{ name: "health", status: 200, ms: 5000 }], checks),
    down = rel.evaluateSmoke([{ name: "health", status: 503, ms: 20 }], checks),
    missing = rel.evaluateSmoke([], checks);
  assert.ok(JSON.stringify(good).includes('"ok":true'));
  for (const r of [slow, down, missing]) assert.ok(JSON.stringify(r).includes('"ok":false'));
});

test("REL013 audit chain detects edits and deletions", () => {
  const mk = (seq: number, prev: string, action: string) => {
    const e = {
      seq,
      actorId: "u",
      action,
      releaseId: null,
      environment: null,
      detail: { n: seq },
      createdAt: new Date(2026, 10, seq),
    };
    return { ...e, prevHash: prev, hash: rel.chainHash(prev, e) };
  };
  const r1 = mk(1, rel.GENESIS, "A"),
    r2 = mk(2, r1.hash, "B"),
    r3 = mk(3, r2.hash, "C");
  assert.equal(rel.verifyChain([r1, r2, r3]).ok, true);
  const edited = rel.verifyChain([r1, { ...r2, action: "TAMPERED" }, r3]);
  assert.equal(edited.ok, false);
  assert.equal(edited.brokenAt, 2);
  const gap = rel.verifyChain([r1, r3]);
  assert.equal(gap.ok, false);
  assert.equal(gap.brokenAt, 3);
});
