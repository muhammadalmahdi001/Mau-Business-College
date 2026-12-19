import test from "node:test";
import assert from "node:assert/strict";
import {
  audienceProblem,
  deliverySummary,
  mayBroadcast,
  MAX_AUDIENCE,
} from "../src/lib/notification-audience-rules.js";

test("only communication roles may broadcast", () => {
  assert.equal(mayBroadcast("REGISTRAR"), true);
  assert.equal(mayBroadcast("ICT_ADMIN"), true);
  assert.equal(mayBroadcast("TRAINER"), false);
  assert.equal(mayBroadcast(null), false);
});
test("audience validation", () => {
  assert.match(audienceProblem({ kind: "users", userIds: [] })!, /at least one/);
  assert.match(audienceProblem({ kind: "roles", roles: [] })!, /role/);
  assert.match(audienceProblem({ kind: "roles", roles: ["SUPER_ADMIN"] })!, /cannot be broadcast/);
  assert.match(audienceProblem({ kind: "course" })!, /course/);
  assert.match(audienceProblem({ kind: "nope" })!, /Choose who/);
  assert.equal(audienceProblem({ kind: "roles", roles: ["STUDENT"] }), null);
  assert.equal(audienceProblem({ userIds: ["a", "a"] }), null);
  assert.match(
    audienceProblem({ userIds: Array.from({ length: MAX_AUDIENCE + 1 }, (_, i) => "u" + i) })!,
    /at most/,
  );
});
test("delivery summary counts failures and skips", () => {
  const s = deliverySummary([{ sent: true }, { sent: false }, { sent: true }], 2, 1);
  assert.equal(s.delivered, 2);
  assert.equal(s.failed, 1);
  assert.match(s.message, /2 delivered; 1 could not be delivered/);
  assert.match(s.message, /2 skipped because they switched/);
  assert.match(s.message, /1 skipped because the account is inactive/);
});
