// A19 — administrator overview rules. Pure; no database.
import test from "node:test";
import assert from "node:assert/strict";
import {
  summariseJobs,
  withNeverRun,
  healthVerdict,
  bucketByDay,
  activeByRole,
  parseAuditFilters,
  auditWhere,
  auditCsvRows,
  safeDetails,
  groupFailures,
  STUCK_AFTER_MS,
} from "../src/lib/admin-overview-rules.js";

const now = new Date("2026-10-22T10:00:00Z");
const at = (s: string) => new Date(s);
const run = (
  job: string,
  started: string,
  ok: boolean,
  finished: string | null = started,
  error: string | null = null,
) => ({
  job,
  trigger: "scheduler",
  startedAt: at(started),
  finishedAt: finished ? at(finished) : null,
  ok,
  error,
});

test("a job's latest run decides its state; failures and last good run are kept", () => {
  const s = summariseJobs(
    [
      run("a", "2026-10-20T01:00:00Z", true),
      run("a", "2026-10-21T01:00:00Z", false, "2026-10-21T01:00:05Z", "boom"),
      run("b", "2026-10-21T01:00:00Z", true),
    ],
    now,
  );
  assert.equal(s[0].job, "a");
  assert.equal(s[0].state, "failing");
  assert.equal(s[0].lastError, "boom");
  assert.equal(s[0].failures7d, 1);
  assert.ok(s[0].lastOkAt);
  assert.equal(s[1].state, "healthy");
});
test("an unfinished run is healthy while fresh and stuck after 15 minutes", () => {
  assert.equal(
    summariseJobs([run("j", "2026-10-22T09:55:00Z", false, null)], now)[0].state,
    "healthy",
  );
  assert.equal(
    summariseJobs(
      [run("j", new Date(now.getTime() - STUCK_AFTER_MS - 1000).toISOString(), false, null)],
      now,
    )[0].state,
    "stuck",
  );
});
test("known jobs with no history are listed as never_run", () => {
  const all = withNeverRun(
    summariseJobs([run("fee-reminders", "2026-10-21T01:00:00Z", true)], now),
  );
  assert.ok(all.some((j) => j.job === "retention-purge" && j.state === "never_run"));
  assert.equal(all.filter((j) => j.job === "fee-reminders").length, 1);
});
test("health verdict gives a reason for every non-healthy state", () => {
  const base = {
    dbOk: true,
    dbLatencyMs: 20,
    failingJobs: 0,
    stuckJobs: 0,
    failedEvents: 0,
    deadLetters: 0,
    pendingEvents: 0,
    unsentNotifications: 0,
  };
  assert.deepEqual(healthVerdict(base), { status: "healthy", reasons: [] });
  assert.equal(healthVerdict({ ...base, dbOk: false }).status, "down");
  const d = healthVerdict({ ...base, failingJobs: 2, deadLetters: 1, dbLatencyMs: 900 });
  assert.equal(d.status, "degraded");
  assert.equal(d.reasons.length, 3);
});
test("daily buckets are zero-filled, oldest first, and capped at 90 days", () => {
  const b = bucketByDay(
    [at("2026-10-22T01:00:00Z"), at("2026-10-22T05:00:00Z"), at("2026-10-20T05:00:00Z")],
    now,
    3,
  );
  assert.deepEqual(b, [
    { day: "2026-10-20", count: 1 },
    { day: "2026-10-21", count: 0 },
    { day: "2026-10-22", count: 2 },
  ]);
  assert.equal(bucketByDay([], now, 500).length, 90);
});
test("active users are counted per role inside the window", () => {
  const r = activeByRole(
    [
      { role: "STUDENT", lastLoginAt: at("2026-10-21T00:00:00Z") },
      { role: "STUDENT", lastLoginAt: null },
      { role: "TRAINER", lastLoginAt: at("2026-08-01T00:00:00Z") },
    ],
    now,
    30,
  );
  assert.deepEqual(r, [
    { role: "STUDENT", total: 2, active: 1 },
    { role: "TRAINER", total: 1, active: 0 },
  ]);
});
test("audit filters: defaults, caps, bad and reversed dates", () => {
  const ok = parseAuditFilters({ pageSize: "9999", q: "  grade  " });
  assert.ok(
    "filters" in ok &&
      ok.filters.pageSize === 200 &&
      ok.filters.q === "grade" &&
      ok.filters.page === 1,
  );
  assert.ok("problem" in parseAuditFilters({ from: "yesterday" }));
  assert.ok("problem" in parseAuditFilters({ from: "2026-10-22", to: "2026-10-01" }));
  const day = parseAuditFilters({ to: "2026-10-22" });
  assert.ok("filters" in day && day.filters.to!.toISOString() === "2026-10-22T23:59:59.999Z");
});
test("audit where combines filters and searches the actor e-mail", () => {
  assert.deepEqual(auditWhere({ page: 1, pageSize: 50 }), {});
  const w = auditWhere({ q: "ann@x.org", userId: "u1", page: 1, pageSize: 50 }) as {
    AND: unknown[];
  };
  assert.equal(w.AND.length, 2);
  assert.match(JSON.stringify(w), /user.*email/);
});
test("audit CSV hides secrets in details and names system rows", () => {
  assert.equal(
    safeDetails({ rows: 3, password: "x", nested: { apiKey: "y", ok: 1 } }),
    '{"rows":3,"password":"[hidden]","nested":{"apiKey":"[hidden]","ok":1}}',
  );
  const rows = auditCsvRows([
    {
      createdAt: at("2026-10-22T01:00:00Z"),
      action: "A",
      entityType: "T",
      entityId: "1",
      metadata: null,
      user: null,
    },
  ]);
  assert.equal(rows[1][1], "System");
  assert.equal(rows[0].length, 7);
});
test("failures group by type and direction, dead letters first", () => {
  const g = groupFailures([
    {
      eventId: "1",
      eventType: "x",
      direction: "PORTAL_TO_VBL",
      status: "FAILED",
      attempts: 1,
      lastError: "e1",
      updatedAt: at("2026-10-20T00:00:00Z"),
    },
    {
      eventId: "2",
      eventType: "x",
      direction: "PORTAL_TO_VBL",
      status: "DEAD_LETTER",
      attempts: 5,
      lastError: "e2",
      updatedAt: at("2026-10-21T00:00:00Z"),
    },
    {
      eventId: "3",
      eventType: "y",
      direction: "VBL_TO_PORTAL",
      status: "FAILED",
      attempts: 1,
      lastError: null,
      updatedAt: at("2026-10-21T00:00:00Z"),
    },
  ]);
  assert.equal(g[0].eventType, "x");
  assert.equal(g[0].count, 2);
  assert.equal(g[0].deadLetters, 1);
  assert.equal(g[0].lastError, "e2");
});
