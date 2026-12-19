import test from "node:test";
import assert from "node:assert/strict";
import { call, reg, mkStore, ctxFor } from "./helpers.mjs";
import { makeCtx, coerce } from "../core/app.mjs";
const sysCtx = (store) => makeCtx(store, reg, { id: "system", name: "system", role: "admin" });
test("AUT-101 cron: step/range expansion, weekday-only schedule, gaps of 15 minutes", async () => {
  const r = await call("AUT-101");
  assert.equal(r.fields[0].matches, "0,15,30,45");
  assert.equal(r.fields[2].matches.startsWith("31 values"), true);
  assert.equal(r.runsPerDayApprox, 40);
  assert.deepEqual(r.gapsMinutes, [15, 15, 15, 15]);
  for (const t of r.nextRuns) {
    const d = new Date(t);
    assert.ok(d.getUTCDay() >= 1 && d.getUTCDay() <= 5);
    assert.ok(d.getUTCHours() >= 8 && d.getUTCHours() <= 17);
    assert.equal(d.getUTCMinutes() % 15, 0);
  }
  await assert.rejects(call("AUT-101", { expression: "61 * * * *" }), /./);
});
test("AUT-102 auto-grader: idle on an empty store and idempotent", async () => {
  const st = mkStore(),
    c = sysCtx(st);
  const a = await reg.get("AUT-102").run(coerce(reg.get("AUT-102"), {}), c);
  assert.equal(a.newlyGraded, 0);
  const b = await reg.get("AUT-102").run(coerce(reg.get("AUT-102"), {}), c);
  assert.equal(b.newlyGraded, 0);
});
test("AUT-103 event bus: empty log delivers nothing and keeps cursor at 0", async () => {
  const r = await call("AUT-103", {}, sysCtx(mkStore()));
  assert.equal(r.delivered, 0);
  assert.equal(r.deadLettered, 0);
  assert.equal(r.cursorTo, r.cursorFrom);
});
test("AUT-107 late penalty: 5% per started 24h block, cap, rejection beyond 10 days", async () => {
  const r = await call("AUT-107");
  const m = Object.fromEntries(r.results.map((x) => [x.learner, x]));
  assert.equal(m.S1.penaltyPct, 0);
  assert.equal(m.S2.blocksLate, 3);
  assert.equal(m.S2.penaltyPct, 15);
  assert.equal(m.S2.finalMark, 76.5);
  assert.equal(m.S3.finalMark, 63);
  assert.equal(m.S4.finalMark, 0);
  assert.equal(r.rejected, 1);
});
test("AUT-114 rate-limit simulator: NAT lab throttled at small bucket, fixed by larger bucket; abuser stays limited", async () => {
  const r = await call("AUT-114");
  assert.equal(r.current.meetsTarget, false);
  assert.equal(r.recommended.capacity, 60);
  assert.ok(r.recommended.wellBehavedRejectPct < r.current.wellBehavedRejectPct);
  assert.ok(r.recommended.abusiveClientsStillLimited[0].rejectedPct > 50);
  assert.ok(r.current.perClient["script-abuser"].ok <= 30 + 5 * 60 + 1);
});
test("AUT-115 progression: lock/unlock graph, one-of rule, progress %", async () => {
  const r = await call("AUT-115");
  const m = Object.fromEntries(r.items.map((x) => [x.id, x.state]));
  assert.deepEqual(
    [m.U1, m.U2, m.U3, m.U4, m.U5, m.P1, m.P2],
    ["COMPLETE", "COMPLETE", "AVAILABLE", "LOCKED", "LOCKED", "AVAILABLE", "LOCKED"],
  );
  assert.equal(r.progressPct, Math.round((2 / 7) * 100));
  assert.equal(r.criticalNext, "U3");
  assert.equal(r.longestChainLength, 4);
});
test("AUT-116 certificates: refuses when the learner has no competent result", async () => {
  const r = await call("AUT-116", {}, sysCtx(mkStore()));
  assert.equal(r.issued, false);
});
test("PTL-101 JWT inspector: every attack case is rejected and the valid token accepted", async () => {
  const r = await call("PTL-101");
  assert.equal(r.allPassed, true);
  const m = Object.fromEntries(r.selfTest.map((x) => [x.test, x]));
  assert.equal(m["valid token"].accepted, true);
  assert.equal(m["alg=none attack"].status, 401);
  assert.equal(m['unmapped portal role "cleaner"'].status, 403);
  assert.ok(r.selfTest.length >= 6);
});
test("PTL-102 roster validator: duplicates, bad email, bad id and unmapped role rejected", async () => {
  const r = await call("PTL-102");
  assert.equal(r.rows, 6);
  assert.equal(r.acceptable, 2);
  assert.equal(r.rejected, 4);
  assert.ok(r.rejections.some((x) => /duplicate id/.test(x.errors[0])));
  assert.ok(r.rejections.some((x) => /default-deny/.test(x.errors[0])));
});
test("PTL-103 signed-request verifier: tamper, path, method and replay all rejected", async () => {
  const r = await call("PTL-103");
  assert.equal(r.allPassed, true);
  assert.equal(r.selfTest[0].accepted, true);
  assert.ok(
    r.selfTest
      .slice(1)
      .filter((x) => !x.expectedAccepted)
      .every((x) => x.accepted === false),
  );
  assert.match(r.example.headers["X-VTL-Signature"], /^[0-9a-f]{64}$/);
});
test("PTL-104 idempotency guard: first use then replay is detected as a duplicate", async () => {
  const st = mkStore(),
    c = sysCtx(st),
    s = reg.get("PTL-104");
  const a = await s.run(coerce(s, {}), c);
  assert.equal(a.outcome, "FIRST_USE");
  const b = await s.run(coerce(s, {}), c);
  assert.notEqual(b.outcome, "FIRST_USE");
  assert.equal(b.outcome, "DUPLICATE_RETRY");
  const x = await s.run(coerce(s, { payload: { learnerId: "other" } }), c);
  assert.equal(x.outcome, "CONFLICT");
  assert.equal(x.httpStatus, 422);
});
test("PTL-105 OpenAPI builder: lint passes and covers every registry service", async () => {
  const r = await call("PTL-105");
  assert.equal(r.lintPassed, true);
  assert.deepEqual(r.issues, []);
  assert.equal(r.services, reg.size);
  assert.ok(r.paths >= r.services);
});
test("PTL-106 unit mapper: coverage label is consistent with the match scores (no fabricated matches)", async () => {
  const r = await call("PTL-106");
  assert.ok(r.units.length >= 2);
  for (const u of r.units) {
    if (u.coverage === "NONE")
      assert.ok(
        u.matches.every((m) => m.score < 0.08),
        u.unit,
      );
    else assert.ok(u.matches[0].score >= 0.08, u.unit);
  }
});
test("PTL-107 xAPI generator: empty log yields statements only from the sample, with valid verbs", async () => {
  const r = await call("PTL-107", {}, sysCtx(mkStore()));
  assert.equal(r.statements, r.sample.length);
  for (const s of r.sample) {
    assert.match(s.verb.id, /^http:\/\/adlnet\.gov\/expapi\/verbs\//);
    assert.match(s.id, /^[0-9a-f-]{36}$/);
    assert.ok(!Number.isNaN(Date.parse(s.timestamp)));
  }
});
test("PTL-108 readiness audit: weak default secret is warned, never failed silently", async () => {
  const r = await call("PTL-108");
  assert.ok(r.checks.some((c) => c.check.startsWith("VTL_SECRET") && c.status === "WARN"));
  assert.equal(r.summary.pass + r.summary.warn + r.summary.fail + r.summary.info, r.checks.length);
});
test("every autopilot job runs clean as system on an empty store, twice", async () => {
  const jobs = [...reg.values()].filter((s) => s.auto);
  assert.equal(jobs.length, 21);
  for (const s of jobs) {
    const st = mkStore(),
      c = sysCtx(st);
    for (let i = 0; i < 2; i++)
      await assert.doesNotReject(async () => s.run(coerce(s, s.auto.input || {}), c), s.id);
  }
});
