import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/lib/a35-com-rules.js";
import * as N from "../src/lib/notification-audience-rules.js";
// A45 TST017 — notification delivery: state machine, retry backoff, dead letters, audiences and summaries.
test("delivery states move only along the allowed paths", () => {
  assert.ok(C.canMove("queued", "sending"));
  assert.ok(C.canMove("sending", "sent"));
  assert.ok(C.canMove("failed", "sending"));
  assert.ok(!C.canMove("sent", "queued"));
  assert.ok(!C.canMove("dead", "sending"));
  assert.ok(!C.canMove("bounced", "sending"));
});
test("backoff doubles from 5 minutes and is capped at 6 hours", () => {
  assert.equal(C.backoffMs(1), 5 * 60_000);
  assert.equal(C.backoffMs(2), 10 * 60_000);
  assert.equal(C.backoffMs(3), 20 * 60_000);
  assert.equal(C.backoffMs(20), 6 * 3_600_000);
  assert.equal(C.backoffMs(0), 5 * 60_000);
});
test("a failed delivery is retried until five attempts, then it is dead", () => {
  const now = new Date("2027-01-01T10:00:00Z");
  const f = C.afterFailure(2, "transient" as never, now);
  assert.equal(f.status, "failed");
  assert.equal(f.nextAttemptAt!.getTime() - now.getTime(), C.backoffMs(2));
  assert.equal(C.afterFailure(C.MAX_ATTEMPTS, "transient" as never, now).status, "dead");
});
test("a bounce or invalid address is never retried", () => {
  const now = new Date();
  assert.equal(C.afterFailure(1, "bounce", now).status, "bounced");
  assert.equal(C.afterFailure(1, "invalid", now).nextAttemptAt, null);
});
test("retryDue only for failed deliveries whose time has come", () => {
  const now = new Date("2027-01-01T10:00:00Z");
  const past = new Date("2027-01-01T09:00:00Z");
  assert.ok(C.retryDue({ status: "failed", nextAttemptAt: past, attempts: 2 }, now));
  assert.ok(
    !C.retryDue(
      { status: "failed", nextAttemptAt: new Date("2027-01-01T11:00:00Z"), attempts: 2 },
      now,
    ),
  );
  assert.ok(!C.retryDue({ status: "dead", nextAttemptAt: past, attempts: 2 }, now));
  assert.ok(!C.retryDue({ status: "failed", nextAttemptAt: past, attempts: 5 }, now));
});
test("audiences are validated and broadcast is limited to office roles", () => {
  assert.ok(N.audienceProblem({ kind: "users", userIds: [] }));
  assert.ok(N.audienceProblem({ kind: "roles", roles: ["NOT_A_ROLE"] }));
  assert.ok(N.audienceProblem({ kind: "course" }));
  assert.equal(N.audienceProblem({ kind: "course", courseId: "c1" }), null);
  assert.ok(N.mayBroadcast("REGISTRAR"));
  assert.ok(!N.mayBroadcast("STUDENT"));
  assert.ok(!N.mayBroadcast(null));
});
test("a delivery summary counts failures instead of hiding them", () => {
  const s = N.deliverySummary([{ sent: true }, { sent: false }, { sent: true }], 2, 1);
  assert.equal(s.delivered, 2);
  assert.equal(s.failed, 1);
  assert.equal(s.skippedByPreference, 2);
  assert.match(s.message, /could not be delivered/);
});
