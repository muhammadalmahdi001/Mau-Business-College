import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a35-ext-rules.ts";

const now = new Date("2026-11-10T09:00:00Z");
const d = (n: number) => new Date(now.getTime() + n * R.DAY);
const base = {
  status: "active",
  validFrom: d(-30),
  validTo: d(60),
  conflictOfInterest: false,
  acceptedAt: d(-29),
  ackVersion: R.CONFIDENTIALITY_VERSION,
  verification: "verified" as const,
  courseConflict: false,
  requireVerification: true,
};

test("EXT001/003/016/018/019/020: the gate says why access is refused", () => {
  assert.equal(R.gateDecision(base, now).allowed, true);
  assert.match(R.gateDecision({ ...base, status: "revoked" }, now).reason!, /ended/);
  assert.match(R.gateDecision({ ...base, validTo: d(-1) }, now).reason!, /expired/);
  assert.match(R.gateDecision({ ...base, validFrom: d(1) }, now).reason!, /not started/);
  assert.match(R.gateDecision({ ...base, courseConflict: true }, now).reason!, /conflict/);
  assert.match(R.gateDecision({ ...base, ackVersion: "old" }, now).reason!, /terms/);
  assert.match(R.gateDecision({ ...base, verification: "one_check" }, now).reason!, /verifying/);
  assert.equal(
    R.gateDecision({ ...base, verification: "unverified", requireVerification: false }, now)
      .allowed,
    true,
  );
});
test("EXT002: ID document and two-person verification", () => {
  assert.equal(R.idProblem("passport", "A1234567"), null);
  assert.match(R.idProblem("visa", "A1234567")!, /one of/);
  assert.match(R.idProblem("passport", "ab")!, /number/);
  assert.equal(R.maskRef("passport", "A1234567"), "passport: •••••567");
  assert.equal(R.verificationState(null), "unverified");
  assert.equal(R.verificationState({ verifiedById: "a", verifiedBySecondId: null }), "one_check");
  assert.equal(R.verificationState({ verifiedById: "a", verifiedBySecondId: "b" }), "verified");
  assert.match(
    R.verifyProblem({ verifiedById: "a", verifiedBySecondId: null }, "a", "x")!,
    /different/,
  );
  assert.equal(R.verifyProblem({ verifiedById: "a", verifiedBySecondId: null }, "b", "x"), null);
  assert.match(R.verifyProblem(null, "x", "x")!, /own/);
});
test("EXT003/016: extension limits and the 14-day warning", () => {
  const w = { status: "active", validFrom: d(-100), validTo: d(10) };
  assert.equal(R.extensionProblem(w, d(100), 0, now), null);
  assert.match(R.extensionProblem(w, d(5), 0, now)!, /after/);
  assert.match(R.extensionProblem(w, d(300), 0, now)!, /180/);
  assert.match(R.extensionProblem(w, d(100), 2, now)!, /2 times/);
  assert.match(R.extensionProblem({ ...w, status: "revoked" }, d(100), 0, now)!, /ended/);
  assert.equal(R.dueForWarning(w, null, now), true);
  assert.equal(R.dueForWarning(w, d(-1), now), false);
  assert.equal(R.dueForWarning({ ...w, validTo: d(40) }, null, now), false);
  assert.equal(R.isExpired({ ...w, validTo: d(-1) }, now), true);
});
test("EXT006/008/009: sample is stable, spans the range and is checked against the cohort", () => {
  const all = Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, percent: 20 + i }));
  const size = R.sampleSizeFor(60);
  assert.equal(size, 6);
  const a = R.sampleScripts(all, size, 50, "seed"),
    b = R.sampleScripts(all, size, 50, "seed");
  assert.deepEqual(a, b);
  assert.equal(a.length, 6);
  assert.ok(a.some((s) => s.percent === 79) && a.some((s) => s.percent === 20));
  assert.notDeepEqual(
    R.sampleScripts(all, size, 50, "other").map((s) => s.id),
    a.map((s) => s.id),
  );
  assert.equal(R.sampleScripts(all.slice(0, 3), 5, 50, "x").length, 3);
  assert.equal(R.sampleRepresentative([80, 85, 90], [40, 50, 60, 70]).ok, false);
  assert.equal(R.sampleRepresentative([50, 60, 70], [50, 60, 70, 55]).ok, true);
  const rows = [
    ...[80, 85, 90].map((p) => ({ markerId: "A", percent: p })),
    ...[40, 45, 50].map((p) => ({ markerId: "B", percent: p })),
    ...[60, 62, 64].map((p) => ({ markerId: "C", percent: p })),
  ];
  const c = R.markerConsistency(rows);
  assert.equal(c.markers.find((m) => m.markerId === "A")!.flag, "generous");
  assert.equal(c.markers.find((m) => m.markerId === "B")!.flag, "severe");
  assert.equal(c.markers.find((m) => m.markerId === "C")!.flag, null);
  assert.equal(
    R.markerConsistency([
      { markerId: "A", percent: 90 },
      { markerId: "A", percent: 10 },
      { markerId: "A", percent: 50 },
    ]).markers[0].flag,
    null,
  );
});
test("EXT012/014/010: discrepancy, report and evidence rules", () => {
  assert.match(R.discrepancyProblem("bogus", "x".repeat(30))!, /one of/);
  assert.match(R.discrepancyProblem("other", "short")!, /20/);
  assert.equal(R.discrepancyProblem("question_error", "Question 3 marks add to 11 not 10."), null);
  assert.match(R.resolutionProblem("resolved", "open", "ok")!, /10/);
  assert.match(R.resolutionProblem("open", "open", "")!, /Choose/);
  assert.match(R.resolutionProblem("resolved", "resolved", "done well")!, /already/);
  assert.equal(R.resolutionProblem("acknowledged", "open", ""), null);
  assert.match(
    R.reportProblem({
      summary: "x".repeat(60),
      recommendation: "confirm",
      reviewed: 0,
      openDiscrepancies: 0,
    })!,
    /at least one/,
  );
  assert.match(
    R.reportProblem({
      summary: "short",
      recommendation: "confirm",
      reviewed: 1,
      openDiscrepancies: 0,
    })!,
    /50/,
  );
  assert.equal(
    R.reportProblem({
      summary: "x".repeat(60),
      recommendation: "confirm_with_changes",
      reviewed: 2,
      openDiscrepancies: 0,
    }),
    null,
  );
  assert.match(R.evidenceVerdictProblem("insufficient", "")!, /missing/);
  assert.equal(R.evidenceVerdictProblem("sufficient", ""), null);
});
test("EXT015: export strips identity, neutralises formulas, codes are stable per examiner", () => {
  assert.deepEqual(
    R.stripIdentifying({ studentUserId: "u", email: "a@b", fileUrl: "x", marks: 5, answer: "y" }),
    { marks: 5, answer: "y" },
  );
  assert.equal(R.csvSafe("=1+1"), "'=1+1");
  assert.equal(R.csvSafe('a,"b"'), '"a,""b"""');
  assert.match(R.exportProblem("students", 1)!, /one of/);
  assert.match(R.exportProblem("paper", 5000)!, /large/);
  assert.equal(R.anonCode("k", "e1", "s1"), R.anonCode("k", "e1", "s1"));
  assert.notEqual(R.anonCode("k", "e1", "s1"), R.anonCode("k", "e2", "s1"));
  assert.match(R.anonCode("k", "e1", "s1"), /^C-[0-9A-F]{8}$/);
  assert.match(R.watermarkLine("abcdef123456", now), /123456/);
  assert.match(R.revocationProblem("no", "active")!, /reason/);
  assert.match(R.revocationProblem("a reason", "revoked")!, /Already/);
});
