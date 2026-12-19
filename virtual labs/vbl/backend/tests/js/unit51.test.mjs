import test from "node:test";
import assert from "node:assert/strict";
import * as h from "../../vbl/static/app/helpers51.js";

test("consent: never answered is on; only an explicit no turns it off", () => {
  assert.deepEqual(h.consentState({}, "ai_practice"), { state: "default", on: true, since: null });
  assert.equal(
    h.consentState({ ai_practice: { granted: false, since: "x" } }, "ai_practice").on,
    false,
  );
  assert.equal(h.consentState({ ai_practice: { granted: true } }, "ai_practice").state, "granted");
  assert.equal(h.consentText(h.consentState(undefined, "x")), "Not answered: on by default");
});
test("export and erasure moves: nobody approves their own request", () => {
  const me = { id: "u1" };
  assert.deepEqual(h.exportMoves({ status: "REQUESTED", requested_by: "u1" }, me, true), []);
  assert.deepEqual(h.exportMoves({ status: "REQUESTED", requested_by: "u2" }, me, true), [
    "decide",
  ]);
  assert.deepEqual(h.exportMoves({ status: "REQUESTED", requested_by: "u2" }, me, false), []);
  assert.deepEqual(h.exportMoves({ status: "APPROVED", requested_by: "u1" }, me, false), [
    "fulfil",
  ]);
  assert.deepEqual(h.exportMoves({ status: "APPROVED", requested_by: "u2" }, me, true), []);
  assert.deepEqual(h.erasureMoves({ status: "APPROVED" }, me, true), ["execute"]);
  assert.deepEqual(h.erasureMoves({ status: "APPROVED" }, me, false), []);
  assert.equal(h.hasOpenErasure([{ subject_user_id: "u1", status: "REJECTED" }], "u1"), false);
  assert.equal(h.hasOpenErasure([{ subject_user_id: "u1", status: "APPROVED" }], "u1"), true);
});
test("retention body: whole days, audit trail at least a year", () => {
  assert.deepEqual(h.retentionBody({ subject: "error_log", days: "30" }), {
    subject: "error_log",
    days: 30,
  });
  assert.throws(() => h.retentionBody({ subject: "", days: "30" }), /Choose/);
  assert.throws(() => h.retentionBody({ subject: "sessions", days: "0" }), /whole number/);
  assert.throws(() => h.retentionBody({ subject: "sessions", days: "1.5" }), /whole number/);
  assert.throws(() => h.retentionBody({ subject: "audit_events", days: "30" }), /365/);
});
test("reason problem, export file name", () => {
  assert.match(h.reasonProblem("  "), /Give a reason/);
  assert.equal(h.reasonProblem("fine"), "");
  assert.match(h.reasonProblem("x".repeat(501)), /500/);
  assert.equal(h.exportFileName("ab/../cd12345678"), "my-data-abcd1234.json");
});
test("role-play moves follow state, permission and endorsement", () => {
  assert.deepEqual(h.roleplayMoves({ status: "OPEN" }, null, {}), ["say", "close"]);
  assert.deepEqual(
    h.roleplayMoves({ status: "RESOLVED", assessed: false }, null, { canReadAll: true }),
    [],
  );
  const done = { status: "RESOLVED", assessed: true };
  assert.deepEqual(
    h.roleplayMoves(done, { status: "NOT_ENDORSED" }, { canReadAll: true, canDecide: true }),
    ["observation", "endorse"],
  );
  assert.deepEqual(h.roleplayMoves(done, { status: "NOT_ENDORSED" }, { canReadAll: true }), [
    "observation",
  ]);
  assert.deepEqual(h.roleplayMoves(done, { status: "ENDORSED" }, { role: "student" }), ["promote"]);
  assert.deepEqual(
    h.roleplayMoves(done, { status: "ENDORSED" }, { role: "trainer", canReadAll: true }),
    ["observation"],
  );
});
test("seeds and director bodies", () => {
  assert.equal(h.seedFrom(""), undefined);
  assert.equal(h.seedFrom("7"), 7);
  assert.throws(() => h.seedFrom("-1"), /whole number/);
  assert.throws(() => h.seedFrom("1.5"));
  assert.deepEqual(h.directorBody({ seed: "3", events: "4", days: "30" }), {
    seed: 3,
    events: 4,
    days: 30,
  });
  assert.throws(() => h.directorBody({ events: "21" }), /1 to 20/);
  assert.throws(() => h.directorBody({ days: "0" }), /1 to 365/);
  assert.match(h.sayProblem(" "), /Write what/);
  assert.equal(h.sayProblem("sorry"), "");
});
test("mood words", () => {
  assert.equal(h.moodText(9), "pleased");
  assert.equal(h.moodText(5), "impatient");
  assert.equal(h.moodText(1), "upset");
  assert.equal(h.moodText("x"), "");
});
test("attendance: wording, share, and when check-in is offered", () => {
  assert.equal(h.attendanceText({ present: true, late: true }), "present, late");
  assert.equal(h.attendanceText({ present: false }), "absent");
  assert.equal(h.attendanceShare({ present: 3, absent: 1 }), 75);
  assert.equal(h.attendanceShare({ present: 0, absent: 0 }), null);
  const start = Date.parse("2026-10-15T10:00:00Z"),
    v = { starts_at: "2026-10-15T10:00:00Z", ends_at: "2026-10-15T11:00:00Z" };
  assert.equal(h.checkInOffered(v, start - 16 * 60000), false);
  assert.equal(h.checkInOffered(v, start - 14 * 60000), true);
  assert.equal(h.checkInOffered(v, start + 61 * 60000), false);
  assert.equal(h.checkInOffered({ title: "recorded" }, start), false);
  assert.equal(h.checkInOffered({ starts_at: v.starts_at }, start + 3 * 3600000), true);
});
test("lending: renew rules, wording, bodies", () => {
  assert.equal(h.canRenew({ overdue: false, renewals: 1 }), true);
  assert.equal(h.canRenew({ overdue: false, renewals: 2 }), false);
  assert.equal(h.canRenew({ overdue: true, renewals: 0 }), false);
  assert.equal(h.canRenew({ overdue: false, renewals: 0 }, 1), false);
  assert.equal(h.loanText({ overdue: true, days_overdue: 1 }), "1 day overdue");
  assert.equal(h.loanText({ overdue: true, days_overdue: 3 }), "3 days overdue");
  assert.equal(h.copiesText({ copies: 0 }), "No physical copies");
  assert.equal(
    h.copiesText({ copies: 3, can_borrow_now: 1, holds_waiting: 2 }),
    "1 of 3 can be borrowed now, 2 waiting",
  );
  assert.deepEqual(h.checkoutBody({ student_id: "s", days: "21" }), { student_id: "s", days: 21 });
  assert.throws(() => h.checkoutBody({ days: "5" }), /Choose a student/);
  assert.throws(() => h.checkoutBody({ student_id: "s", days: "61" }), /1 to 60/);
  assert.deepEqual(h.copiesBody({}), { count: 1 });
  assert.throws(() => h.copiesBody({ count: "0" }));
  assert.throws(() => h.copiesBody({ count: "51" }));
});
test("LMS import body and mismatch rows", () => {
  assert.throws(() => h.lmsImportBody({ csv: "  " }), /Paste/);
  assert.deepEqual(h.lmsImportBody({ csv: "a,b" }), { csv: "a,b", layout: "generic" });
  assert.deepEqual(h.lmsImportBody({ csv: "a", layout: "moodle", grade_column: " Final " }), {
    csv: "a",
    layout: "moodle",
    grade_column: "Final",
  });
  assert.equal(h.mismatchRows({ items: [{ flag: "MATCH" }, { flag: "LMS_HIGHER" }] }).length, 1);
  assert.equal(h.runNeedsConfirm({ status: "HELD" }), true);
  assert.equal(h.runNeedsConfirm({ status: "APPLIED" }), false);
});
test("secrets, scan and prompt bodies", () => {
  assert.throws(() => h.secretBody({ name: "", value: "x" }), /Name/);
  assert.throws(() => h.secretBody({ name: "n", value: "" }), /value/);
  assert.deepEqual(
    h.secretBody({ name: "n", value: "v", rotate_every_days: "30", owner: " me " }),
    { name: "n", value: "v", rotate_every_days: 30, owner: "me" },
  );
  assert.deepEqual(h.scanBody({}), {});
  assert.deepEqual(h.scanBody({ window_minutes: "30" }), { window_minutes: 30 });
  assert.throws(() => h.scanBody({ device_threshold: "0" }));
  assert.deepEqual(h.promptBody({ key: "tutor_feedback", body: "Be kind", variables: "a, b  c" }), {
    key: "tutor_feedback",
    body: "Be kind",
    variables: ["a", "b", "c"],
  });
  assert.throws(() => h.promptBody({ key: "tutor.feedback", body: "x" }), /lower-case/);
  assert.throws(() => h.promptBody({ key: "", body: "x" }), /key/);
  assert.throws(() => h.promptBody({ key: "k", body: " " }), /prompt text/);
  const me = { id: "u1" };
  assert.deepEqual(h.promptMoves({ status: "DRAFT", created_by: "u1" }, me), []);
  assert.deepEqual(h.promptMoves({ status: "DRAFT", created_by: "u2" }, me), ["approve"]);
  assert.deepEqual(h.promptMoves({ status: "APPROVED", created_by: "u1" }, me), ["activate"]);
  assert.equal(h.alertOpen({ acknowledged: 0 }), true);
  assert.equal(h.alertOpen({ acknowledged: 1 }), false);
});
test("eval case and memory bodies", () => {
  const ok = { name: "n", actor_key: "a", input_text: "hi", checks: '{"contains":["x"]}' };
  assert.deepEqual(h.evalCaseBody(ok).checks, { contains: ["x"] });
  assert.throws(() => h.evalCaseBody({ ...ok, checks: "{bad" }), /valid JSON/);
  assert.throws(() => h.evalCaseBody({ ...ok, checks: "[1]" }), /JSON object/);
  assert.throws(() => h.evalCaseBody({ ...ok, name: " " }), /Name the case/);
  const m = { scope: "ROLE", subject_id: "r", actor_key: "a", fact: "short" };
  assert.deepEqual(h.memoryBody(m), m);
  assert.throws(() => h.memoryBody({ ...m, fact: "x".repeat(301) }), /300/);
  assert.throws(() => h.memoryBody({ ...m, actor_key: "" }), /actor/);
});
test("assessment event body: each kind needs its own extra", () => {
  const base = { competency: "c1", assessment_type: "PRACTICAL", title: " Bank rec " };
  assert.deepEqual(h.eventBody(base), {
    competency: "c1",
    assessment_type: "PRACTICAL",
    title: "Bank rec",
  });
  assert.throws(() => h.eventBody({ ...base, competency: "" }), /competency/);
  assert.throws(() => h.eventBody({ ...base, assessment_type: "X" }), /kind/);
  assert.throws(() => h.eventBody({ ...base, title: " " }), /title/);
  assert.throws(() => h.eventBody({ ...base, assessment_type: "ORAL" }), /question/);
  assert.deepEqual(
    h.eventBody({ ...base, assessment_type: "ORAL", questions: "a\n\n b \n" }).questions,
    ["a", "b"],
  );
  assert.throws(() => h.eventBody({ ...base, assessment_type: "OBSERVATION" }), /checklist/);
  assert.throws(
    () => h.eventBody({ ...base, assessment_type: "PORTFOLIO", evidence_required: "0" }),
    /evidence/,
  );
  assert.equal(
    h.eventBody({ ...base, assessment_type: "PORTFOLIO", evidence_required: "3" })
      .evidence_required,
    3,
  );
  assert.throws(() => h.eventBody({ ...base, assessment_type: "GROUP", students: "one" }), /two/);
  assert.throws(() => h.eventBody({ ...base, max_score: "0" }), /Maximum/);
  assert.throws(() => h.eventBody({ ...base, scheduled_at: "not a date" }), /date and time/);
  assert.match(
    h.eventBody({ ...base, scheduled_at: "2026-10-20T09:30" }).scheduled_at,
    /^2026-10-20T/,
  );
  assert.equal(h.eventTone("PLANNED"), "warn");
});
test("allocate body", () => {
  assert.throws(() => h.allocateBody({}), /assessor/);
  assert.deepEqual(h.allocateBody({ assessor_id: "a" }), { assessor_id: "a" });
  assert.deepEqual(h.allocateBody({ assessor_id: "a", max_open: "5" }), {
    assessor_id: "a",
    max_open: 5,
  });
  assert.throws(() => h.allocateBody({ assessor_id: "a", max_open: "0" }), /whole number/);
});
test("feedback release body and which drafts qualify", () => {
  assert.throws(() => h.releaseBody({ text: "long enough text" }, "a1"), /draft/);
  assert.throws(() => h.releaseBody({ output_id: "o", text: "short" }, "a1"), /10 to 4000/);
  assert.throws(
    () => h.releaseBody({ output_id: "o", text: "x".repeat(4001) }, "a1"),
    /10 to 4000/,
  );
  assert.deepEqual(
    h.releaseBody({ output_id: "o", text: "  Good work overall.  ", reviewed: "yes" }, "a1"),
    { attempt_id: "a1", text: "Good work overall.", reviewed: true },
  );
  assert.equal(h.releaseBody({ output_id: "o", text: "Good work overall." }, "a1").reviewed, false);
  const outs = [
    { subject_id: "e1", status: "PROPOSED" },
    { subject_id: "e1", status: "REJECTED" },
    { subject_id: "e2", status: "ACCEPTED" },
    { subject_id: "e1", status: "ACCEPTED" },
  ];
  assert.equal(h.draftsFor(outs, "e1").length, 2);
  assert.equal(h.draftsFor(undefined, "e1").length, 0);
});
