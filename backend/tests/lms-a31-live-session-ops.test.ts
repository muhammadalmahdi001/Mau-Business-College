import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/live-session-ops-rules.ts";
const now = new Date("2026-10-26T10:00:00Z");
const t = (m: number) => new Date(now.getTime() + m * 60_000);
test("LIVE004: co-host rules and effective role", () => {
  assert.match(R.cohostProblem("h", "h", "TRAINER", [])!, /already in charge/);
  assert.match(R.cohostProblem("h", "s", "STUDENT", [])!, /Only a trainer/);
  assert.match(R.cohostProblem("h", "t", "TRAINER", ["t"])!, /already a co-host/);
  assert.match(R.cohostProblem("h", "t4", "TRAINER", ["a", "b", "c"])!, /at most 3/);
  assert.equal(R.cohostProblem("h", "t", "TRAINER", []), null);
  assert.equal(R.sessionRole("c", "h", false, ["c"]), "cohost");
  assert.equal(R.sessionRole("x", "h", true, []), "host");
  assert.equal(R.sessionRole("x", "h", false, []), "attendee");
});
test("LIVE011: hand raising only while live, once, after joining; queue is ordered", () => {
  assert.match(R.handProblem("SCHEDULED", false, true, true)!, /live/);
  assert.match(R.handProblem("LIVE", false, true, false)!, /Join/);
  assert.match(R.handProblem("LIVE", true, true, true)!, /already up/);
  assert.match(R.handProblem("LIVE", false, false, true)!, /not up/);
  assert.equal(R.handProblem("LIVE", false, true, true), null);
  const q = R.handQueue([
    { userId: "b", raisedAt: t(2), loweredAt: null },
    { userId: "a", raisedAt: t(1), loweredAt: null },
    { userId: "c", raisedAt: t(0), loweredAt: t(3) },
    { userId: "a", raisedAt: t(4), loweredAt: null },
  ]);
  assert.deepEqual(
    q.map((x) => x.userId),
    ["a", "b"],
  );
  assert.equal(q[1].position, 2);
});
test("LIVE012: removal protects hosts and needs a reason", () => {
  assert.match(
    R.removeProblem({ userId: "h", role: "host" }, "x", "h", "disruptive", false)!,
    /cannot be removed/,
  );
  assert.match(
    R.removeProblem({ userId: "s", role: "attendee" }, "s", "h", "disruptive", false)!,
    /yourself/,
  );
  assert.match(
    R.removeProblem({ userId: "s", role: "attendee" }, "h", "h", "no", false)!,
    /reason/,
  );
  assert.match(
    R.removeProblem({ userId: "s", role: "attendee" }, "h", "h", "disruptive", true)!,
    /already removed/,
  );
  assert.equal(
    R.removeProblem({ userId: "s", role: "attendee" }, "h", "h", "disruptive behaviour", false),
    null,
  );
});
test("LIVE018/019: recording publication and visibility", () => {
  assert.match(R.recordingPolicyProblem({ access: "everyone" }, "ENDED", true, now)!, /Access/);
  assert.match(R.recordingPolicyProblem({ access: "course" }, "LIVE", true, now)!, /ended/);
  assert.match(R.recordingPolicyProblem({ access: "course" }, "ENDED", false, now)!, /Attach/);
  assert.equal(
    R.recordingPolicyProblem({ access: "course", expiresAt: t(60) }, "ENDED", true, now),
    null,
  );
  const pub = { access: "course", publishedAt: t(-5), expiresAt: null, unpublishedAt: null };
  assert.equal(R.recordingVisible(pub, false, now), true);
  assert.equal(R.recordingVisible(null, false, now), false);
  assert.equal(R.recordingVisible({ ...pub, access: "staff_only" }, false, now), false);
  assert.equal(R.recordingVisible({ ...pub, expiresAt: t(-1) }, false, now), false);
  assert.equal(R.recordingVisible({ ...pub, unpublishedAt: t(-1) }, false, now), false);
  assert.equal(R.recordingVisible(null, true, now), true);
});
test("LIVE025: clashes and change log", () => {
  const mine = [
    { id: "a", scheduledAt: t(0), durationMinutes: 60, status: "SCHEDULED", title: "A" },
    { id: "z", scheduledAt: t(0), durationMinutes: 60, status: "CANCELLED", title: "Z" },
  ];
  assert.equal(R.clashingSession(mine, { scheduledAt: t(30), durationMinutes: 30 })!.id, "a");
  assert.equal(R.clashingSession(mine, { id: "a", scheduledAt: t(30), durationMinutes: 30 }), null);
  assert.equal(R.clashingSession(mine, { scheduledAt: t(60), durationMinutes: 30 }), null);
  assert.equal(
    R.changeEntry(
      { scheduledAt: t(0), durationMinutes: 60 },
      { scheduledAt: t(0), durationMinutes: 60 },
      "x",
    ),
    null,
  );
  assert.equal(
    R.changeEntry(
      { scheduledAt: t(0), durationMinutes: 60 },
      { scheduledAt: t(5), durationMinutes: 60 },
      " room clash ",
    )!.reason,
    "room clash",
  );
});
test("LIVE039: lesson link must be in the same course and unique", () => {
  assert.match(R.lessonLinkProblem("c1", null, false)!, /not found/);
  assert.match(R.lessonLinkProblem("c1", "c2", false)!, /different course/);
  assert.match(R.lessonLinkProblem("c1", "c1", true)!, /already linked/);
  assert.equal(R.lessonLinkProblem("c1", "c1", false), null);
});
