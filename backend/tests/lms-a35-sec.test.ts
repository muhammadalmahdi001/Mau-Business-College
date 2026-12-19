import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a35-sec-rules.ts";

const now = new Date("2026-11-10T09:00:00Z");
const at = (n: number) => new Date(now.getTime() + n * 1000);
const row = (i: number, extra: object = {}): R.AuditRow => ({
  id: `a${i}`,
  userId: "u",
  action: "X",
  entityType: "T",
  entityId: String(i),
  metadata: { b: 2, a: 1 },
  createdAt: at(i),
  ...extra,
});
test("SEC026: chain detects edits, deletions, insertions and a replaced seal", () => {
  const b1 = [row(1), row(2), row(3)],
    b2 = [row(4), row(5)];
  const h1 = R.sealHash(R.GENESIS, b1),
    h2 = R.sealHash(h1, b2);
  const seals = [
    { seq: 1, count: 3, prevHash: R.GENESIS, hash: h1 },
    { seq: 2, count: 2, prevHash: h1, hash: h2 },
  ];
  const good = new Map([
    [1, b1],
    [2, b2],
  ]);
  assert.equal(R.verifyChain(seals, good).ok, true);
  assert.equal(
    R.sealHash(R.GENESIS, [row(1, { metadata: { a: 1, b: 2 } })]),
    R.sealHash(R.GENESIS, [row(1)]),
    "key order doesn't matter",
  );
  const edited = R.verifyChain(
    seals,
    new Map([
      [1, [row(1), row(2, { action: "Y" }), row(3)]],
      [2, b2],
    ]),
  );
  assert.equal(edited.firstBroken, 1);
  assert.match(edited.verdicts[0].problem!, /changed/);
  const deleted = R.verifyChain(
    seals,
    new Map([
      [1, b1],
      [2, [row(4)]],
    ]),
  );
  assert.equal(deleted.firstBroken, 2);
  assert.match(deleted.verdicts[1].problem!, /deleted/);
  assert.match(
    R.verifyChain(
      seals,
      new Map([
        [1, [...b1, row(9)]],
        [2, b2],
      ]),
    ).verdicts[0].problem!,
    /added/,
  );
  assert.match(
    R.verifyChain([seals[0], { ...seals[1], prevHash: "f".repeat(64) }], good).verdicts[1].problem!,
    /chain is broken/,
  );
  assert.equal(R.verifyChain([seals[1]], new Map([[2, b2]]), h1).ok, true);
});
test("SEC028/029: incident reporting and the response state machine", () => {
  const ok = {
    title: "Lost laptop",
    description: "A trainer's laptop was left on a bus.",
    category: "lost_device",
    severity: "medium",
  };
  assert.equal(R.incidentProblem(ok), null);
  assert.match(R.incidentProblem({ ...ok, category: "x" })!, /category/);
  assert.match(R.incidentProblem({ ...ok, description: "short" })!, /20/);
  assert.equal(R.incidentRef(7, now), "INC-2026-0007");
  assert.equal(R.notifyBy(now, false), null);
  assert.equal(R.notifyBy(now, true)!.getTime() - now.getTime(), 72 * 3_600_000);
  const c = {
    note: "Isolated the host from the network.",
    hasAssignee: true,
    lessons: null,
    rootCause: null,
    personalData: false,
    regulatorNotified: false,
  };
  assert.equal(R.transitionProblem("reported", "triaged", c), null);
  assert.match(R.transitionProblem("reported", "recovered", c)!, /can move to/);
  assert.match(R.transitionProblem("reported", "triaged", { ...c, hasAssignee: false })!, /Assign/);
  assert.match(R.transitionProblem("triaged", "contained", { ...c, note: "ok" })!, /what was done/);
  assert.match(R.transitionProblem("recovered", "closed", c)!, /root cause/);
  assert.equal(
    R.transitionProblem("recovered", "closed", {
      ...c,
      rootCause: "Weak password on admin account",
      lessons: "Enforce MFA for admins",
    }),
    null,
  );
  assert.match(
    R.transitionProblem("recovered", "closed", {
      ...c,
      rootCause: "Weak password on admin account",
      lessons: "Enforce MFA for admins",
      personalData: true,
    })!,
    /regulator/,
  );
  assert.match(R.transitionProblem("closed", "triaged", c)!, /closed/);
  assert.equal(R.incidentOverdue("critical", "reported", at(-4000), now), true);
  assert.equal(R.incidentOverdue("critical", "triaged", at(-4000), now), false);
  assert.equal(R.incidentOverdue("low", "reported", at(-4000), now), false);
});
test("SEC030: vulnerability severity, SLA and risk acceptance", () => {
  assert.equal(R.severityFromCvss(9.8), "critical");
  assert.equal(R.severityFromCvss(7), "high");
  assert.equal(R.severityFromCvss(4.3), "medium");
  assert.equal(R.severityFromCvss(2), "low");
  assert.equal((R.dueDate("critical", now).getTime() - now.getTime()) / R.DAY, 7);
  assert.equal((R.dueDate("low", now).getTime() - now.getTime()) / R.DAY, 180);
  assert.match(
    R.vulnProblem({ title: "ab", component: "x", source: "manual", severity: "low" })!,
    /title/,
  );
  assert.match(
    R.vulnProblem({ title: "Outdated lib", component: "api", source: "manual" })!,
    /severity or a CVSS/,
  );
  assert.match(
    R.vulnProblem({ title: "Outdated lib", component: "api", source: "x", severity: "low" })!,
    /Source/,
  );
  assert.match(
    R.vulnProblem({ title: "Outdated lib", component: "api", source: "sast", cvss: 11 })!,
    /0 and 10/,
  );
  assert.equal(
    R.vulnProblem({ title: "Outdated lib", component: "api", source: "dependency", cvss: 5 }),
    null,
  );
  const until = (d: number) => new Date(now.getTime() + d * R.DAY);
  const why = "Compensating control in place: the service is not internet facing.";
  assert.equal(R.acceptanceProblem("medium", why, until(60), now, false), null);
  assert.match(R.acceptanceProblem("critical", why, until(60), now, false)!, /30 days/);
  assert.match(R.acceptanceProblem("low", "no", until(5), now, false)!, /20/);
  assert.match(R.acceptanceProblem("low", why, until(-1), now, false)!, /future/);
  assert.match(R.acceptanceProblem("low", why, until(5), now, true)!, /owns/);
  assert.equal(R.vulnOverdue({ status: "open", dueAt: until(-1), acceptedUntil: null }, now), true);
  assert.equal(
    R.vulnOverdue({ status: "fixed", dueAt: until(-1), acceptedUntil: null }, now),
    false,
  );
  assert.equal(
    R.vulnOverdue({ status: "accepted", dueAt: until(-1), acceptedUntil: until(-1) }, now),
    true,
  );
  assert.equal(
    R.vulnOverdue({ status: "accepted", dueAt: until(-1), acceptedUntil: until(5) }, now),
    false,
  );
});
test("SEC036/037: restore and DR verdicts and scheduling", () => {
  assert.equal(
    R.verdict("restore", { targetMinutes: 60, actualMinutes: 40, checksumVerified: true }).result,
    "pass",
  );
  assert.equal(
    R.verdict("restore", { targetMinutes: 60, actualMinutes: 40, checksumVerified: false }).result,
    "fail",
  );
  assert.equal(
    R.verdict("restore", { targetMinutes: 60, actualMinutes: 80, checksumVerified: true }).result,
    "partial",
  );
  assert.equal(
    R.verdict("restore", { targetMinutes: 60, actualMinutes: 130, checksumVerified: true }).result,
    "fail",
  );
  assert.equal(R.verdict("restore", { targetMinutes: 60, actualMinutes: 40 }).result, "partial");
  assert.equal(
    R.verdict("disaster_recovery", {
      targetMinutes: 240,
      actualMinutes: 200,
      dataLossTarget: 15,
      dataLossActual: 10,
    }).result,
    "pass",
  );
  assert.equal(
    R.verdict("disaster_recovery", {
      targetMinutes: 240,
      actualMinutes: 200,
      dataLossTarget: 15,
      dataLossActual: 20,
    }).result,
    "partial",
  );
  assert.equal(
    R.verdict("disaster_recovery", {
      targetMinutes: 240,
      actualMinutes: 200,
      dataLossTarget: 15,
      dataLossActual: 40,
    }).result,
    "fail",
  );
  assert.match(R.testPlanProblem("backup", "database", 60, now, now)!, /restore or/);
  assert.match(R.testPlanProblem("restore", "db", 60, now, now)!, /what is being tested/);
  assert.match(R.testPlanProblem("restore", "database", 0, now, now)!, /1 to/);
  assert.equal(R.testPlanProblem("restore", "database", 60, now, now), null);
  assert.equal(
    Math.round((R.nextDue("restore", now, "pass").getTime() - now.getTime()) / R.DAY),
    90,
  );
  assert.equal(
    Math.round((R.nextDue("restore", now, "fail").getTime() - now.getTime()) / R.DAY),
    30,
  );
  assert.equal(R.testOverdue(null, "restore", now), true);
  assert.equal(R.testOverdue(new Date(now.getTime() - 100 * R.DAY), "restore", now), true);
  assert.equal(
    R.testOverdue(new Date(now.getTime() - 100 * R.DAY), "disaster_recovery", now),
    false,
  );
});
