import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aboutReadProblem,
  exportWindowProblem,
  objectKind,
  toXapiStatement,
  verbIri,
} from "../src/lib/xapi-rules";

test("statement maps to xAPI shape with a pseudonymous actor", () => {
  const s = toXapiStatement(
    {
      id: "s1",
      actorUserId: "u1",
      verb: "completed",
      objectId: "lesson:L1",
      objectName: "Ratios",
      result: { completion: true },
      context: null,
      recordedAt: new Date("2026-10-01T10:00:00Z"),
    },
    "https://lms.example.org/",
  );
  assert.equal(s.actor.account.name, "u1");
  assert.equal(JSON.stringify(s).includes("@"), false);
  assert.equal(s.verb.id, "http://adlnet.gov/expapi/verbs/completed");
  assert.equal(s.object.id, "https://lms.example.org/xapi/activities/lesson%3AL1");
  assert.equal(s.timestamp, "2026-10-01T10:00:00.000Z");
  assert.deepEqual(s.result, { completion: true });
});
test("unknown verbs become IRIs, IRIs are kept", () => {
  assert.equal(verbIri("Reflected"), "http://adlnet.gov/expapi/verbs/reflected");
  assert.equal(verbIri("https://x.org/v/a"), "https://x.org/v/a");
});
test("export window validation", () => {
  assert.equal(exportWindowProblem("2026-10-01", "2026-10-25"), null);
  assert.ok(exportWindowProblem("nope", undefined));
  assert.ok(exportWindowProblem("2026-10-25", "2026-10-01"));
});
test("trainer scope: own course only; other staff unrestricted", () => {
  assert.equal(objectKind("lesson:abc").kind, "lesson");
  assert.equal(objectKind("free-text").kind, "other");
  assert.equal(aboutReadProblem("TRAINER", "lesson", true), null);
  assert.ok(aboutReadProblem("TRAINER", "lesson", false));
  assert.ok(aboutReadProblem("TRAINER", "other", null));
  assert.equal(aboutReadProblem("QA_OFFICER", "other", null), null);
});
