import test from "node:test";
import assert from "node:assert/strict";
import * as r from "../src/lib/a39-adm-rules.ts";

const d = (s: string) => new Date(s);
const now = d("2027-03-01T12:00:00Z");

test("ADM007 category tree rules", () => {
  assert.equal(r.categoryProblem({ code: "BUS-101", name: "Business" }), null);
  assert.match(r.categoryProblem({ code: "bus", name: "Business" })!, /Code/);
  assert.match(r.categoryProblem({ code: "BUS", name: "ab" })!, /name/);
  const p: Record<string, string | null> = { a: null, b: "a", c: "b", d: "c" };
  assert.equal(r.categoryWouldCycle(p, "a", "c"), true);
  assert.equal(r.categoryWouldCycle(p, "c", "a"), false);
  assert.equal(r.categoryWouldCycle(p, "a", "a"), true);
  assert.equal(r.depthOf(p, "d"), 4);
  assert.equal(r.depthOf(p, null), 0);
  const tree = r.categoryTree([
    { id: "1", parentId: null, sortOrder: 2, name: "B" },
    { id: "2", parentId: null, sortOrder: 1, name: "A" },
    { id: "3", parentId: "2", sortOrder: 0, name: "A1" },
  ]);
  assert.deepEqual(
    tree.map((t) => t.id),
    ["2", "1"],
  );
  assert.equal(tree[0].children.length, 1);
});

test("ADM016 budget status", () => {
  assert.equal(r.budgetProblem({ monthlyRequests: 1000, monthlyChars: 0, alertPct: 80 }), null);
  assert.match(
    r.budgetProblem({ monthlyRequests: -1, monthlyChars: 0, alertPct: 80 })!,
    /requests/,
  );
  assert.match(r.budgetProblem({ monthlyRequests: 10, monthlyChars: 0, alertPct: 5 })!, /Alert/);
  const b = { monthlyRequests: 100, monthlyChars: 1000, alertPct: 80 };
  assert.equal(r.budgetStatus({ requests: 10, chars: 100 }, b).level, "ok");
  assert.equal(r.budgetStatus({ requests: 85, chars: 100 }, b).level, "warn");
  assert.equal(r.budgetStatus({ requests: 10, chars: 1000 }, b).level, "over");
  assert.equal(
    r.budgetStatus({ requests: 1, chars: 0 }, { ...b, monthlyRequests: 0 }).level,
    "over",
  );
  assert.equal(r.monthStart(now).toISOString(), "2027-03-01T00:00:00.000Z");
});

test("ADM018 policy versions", () => {
  const ok = {
    title: "Privacy policy",
    body: "x".repeat(250),
    contactEmail: "dpo@school.ac.ke",
    effectiveFrom: d("2027-04-01T00:00:00Z"),
  };
  assert.equal(r.policyDocProblem(ok, now), null);
  assert.match(r.policyDocProblem({ ...ok, body: "short" }, now)!, /200/);
  assert.match(r.policyDocProblem({ ...ok, contactEmail: "nope" }, now)!, /email/);
  assert.match(
    r.policyDocProblem({ ...ok, effectiveFrom: d("2027-01-01T00:00:00Z") }, now)!,
    /past/,
  );
  const rows = [
    { status: "published", effectiveFrom: d("2026-01-01T00:00:00Z"), v: 1 },
    { status: "published", effectiveFrom: d("2027-02-01T00:00:00Z"), v: 2 },
    { status: "published", effectiveFrom: d("2027-09-01T00:00:00Z"), v: 3 },
    { status: "draft", effectiveFrom: d("2027-02-15T00:00:00Z"), v: 4 },
  ];
  assert.equal(r.policyInForce(rows, now)!.v, 2);
  assert.equal(r.policyInForce([], now), null);
  assert.equal(r.mustReaccept(1, { version: 2, requiresReaccept: true }), true);
  assert.equal(r.mustReaccept(2, { version: 2, requiresReaccept: true }), false);
  assert.equal(r.mustReaccept(null, { version: 2, requiresReaccept: false }), false);
  assert.equal(r.mustReaccept(null, null), false);
});

test("ADM024/027 failed jobs and task health", () => {
  assert.equal(r.noteProblem({ source: "media", action: "retried", note: "" }), null);
  assert.match(r.noteProblem({ source: "media", action: "dismissed", note: "" })!, /why/);
  assert.match(r.noteProblem({ source: "cron", action: "retried", note: "" })!, /Source/);
  assert.match(r.noteProblem({ source: "media", action: "ignored", note: "x" })!, /Action/);
  const t = (o: object) => ({
    lastRunAt: d("2027-03-01T10:00:00Z"),
    lastOk: true,
    paused: false,
    ...o,
  });
  assert.equal(r.taskHealth(t({ paused: true }), now, 36), "paused");
  assert.equal(r.taskHealth(t({ lastRunAt: null }), now, 36), "never_ran");
  assert.equal(r.taskHealth(t({ lastOk: false }), now, 36), "failing");
  assert.equal(r.taskHealth(t({ lastRunAt: d("2027-02-20T00:00:00Z") }), now, 36), "stale");
  assert.equal(r.taskHealth(t({}), now, 36), "healthy");
  assert.equal(r.taskNameProblem("retention-sweep"), null);
  assert.match(r.taskNameProblem("a")!, /Task names/);
});

test("ADM028 maintenance windows", () => {
  const w = {
    startsAt: d("2027-03-01T10:00:00Z"),
    endsAt: d("2027-03-01T14:00:00Z"),
    active: true,
  };
  assert.equal(r.windowMinutes(w), 240);
  assert.equal(r.windowState(w, now), "running");
  assert.equal(r.windowState(w, d("2027-03-01T09:00:00Z")), "upcoming");
  assert.equal(r.windowState(w, d("2027-03-01T15:00:00Z")), "finished");
  assert.equal(r.windowState({ ...w, active: false }, now), "cancelled");
});

test("ADM035 change approvals", () => {
  assert.equal(r.changeRequestProblem({ key: "site.name", reason: "Rename for new brand" }), null);
  assert.match(
    r.changeRequestProblem({ key: "smtp.password", reason: "Rotate the password" })!,
    /Secrets/,
  );
  assert.match(r.changeRequestProblem({ key: "site.name", reason: "short" })!, /reason/);
  assert.equal(r.mayDecide("u1", "u1"), false);
  assert.equal(r.mayDecide("u1", "u2"), true);
});

test("ADM036 area delegation", () => {
  const ok = {
    delegatorId: "a",
    delegateId: "b",
    area: "flags_manage",
    expiresAt: d("2027-03-05T00:00:00Z"),
  };
  assert.equal(r.areaDelegationProblem(ok, now), null);
  assert.match(r.areaDelegationProblem({ ...ok, delegateId: "a" }, now)!, /yourself/);
  assert.match(r.areaDelegationProblem({ ...ok, area: "everything" }, now)!, /Area/);
  assert.match(
    r.areaDelegationProblem({ ...ok, expiresAt: d("2027-02-01T00:00:00Z") }, now)!,
    /future/,
  );
  assert.match(
    r.areaDelegationProblem({ ...ok, expiresAt: d("2027-06-01T00:00:00Z") }, now)!,
    /30 days/,
  );
  assert.equal(
    r.delegationActive({ expiresAt: d("2027-03-05T00:00:00Z"), revokedAt: null }, now),
    true,
  );
  assert.equal(
    r.delegationActive({ expiresAt: d("2027-03-05T00:00:00Z"), revokedAt: now }, now),
    false,
  );
  assert.equal(
    r.delegationActive({ expiresAt: d("2027-02-05T00:00:00Z"), revokedAt: null }, now),
    false,
  );
});

test("ADM032 archive reason, ADM034 accessibility", () => {
  assert.match(r.archiveProblem("old")!, /reason/);
  assert.equal(r.archiveProblem("Course retired after programme change"), null);
  assert.equal(
    r.a11yProblem({ area: "captions", issue: "Lecture 3 video has no captions", severity: "high" }),
    null,
  );
  assert.match(
    r.a11yProblem({ area: "colour", issue: "Low contrast on buttons", severity: "high" })!,
    /Area/,
  );
  assert.match(r.a11yProblem({ area: "captions", issue: "short", severity: "high" })!, /Describe/);
  assert.match(
    r.a11yProblem({
      area: "captions",
      issue: "Lecture 3 video has no captions",
      severity: "huge",
    })!,
    /Severity/,
  );
  const items = [
    { status: "open", severity: "critical", dueAt: d("2027-02-01T00:00:00Z"), area: "captions" },
    { status: "resolved", severity: "high", dueAt: null, area: "alt_text" },
    { status: "open", severity: "low", dueAt: d("2027-06-01T00:00:00Z"), area: "forms" },
  ];
  const s = r.a11ySummary(items, now);
  assert.equal(s.open, 2);
  assert.equal(s.overdue, 1);
  assert.equal(s.resolvedPct, 33);
  assert.equal(s.blocking, true);
  assert.equal(r.a11ySummary([], now).resolvedPct, 100);
  assert.equal(r.a11yDueDefault("critical", now).toISOString(), "2027-03-08T12:00:00.000Z");
});

test("ADM040 export envelope", () => {
  const env = r.exportEnvelope(
    { "setting:site": "x", "setting:smtpPassword": "hunter2", "flag:a": { apiKey: "k", on: true } },
    now,
    "u1",
  );
  assert.equal(env.entries, 3);
  assert.equal((env.config as Record<string, unknown>)["setting:smtpPassword"], "[redacted]");
  assert.ok(!env.checksumInput.includes("hunter2"));
  assert.ok(!env.checksumInput.includes('"k"'));
  assert.equal(r.exportScopeProblem([]), "Choose at least one section.");
  assert.match(r.exportScopeProblem(["settings", "users"])!, /Sections/);
  assert.equal(r.exportScopeProblem(["settings", "flags"]), null);
});
