import test from "node:test";
import assert from "node:assert/strict";
import {
  assignmentAppealProblem,
  assignmentVisibleSince,
  appealRecipientRoles,
  EXAM_APPEAL_WINDOW_DAYS,
} from "../src/lib/exam-rules.js";

const now = new Date("2026-10-23T10:00:00Z");
const ok = {
  ownsSubmission: true,
  isDraft: false,
  graded: true,
  gradesVisible: true,
  visibleSince: new Date("2026-10-20T10:00:00Z"),
  now,
  hasOpenAppeal: false,
};

test("ASN054: a released, marked hand-in inside the window can be reviewed", () =>
  assert.equal(assignmentAppealProblem(ok), null));
test("ASN054: not your work / draft / unmarked / held back are all refused", () => {
  assert.match(assignmentAppealProblem({ ...ok, ownsSubmission: false })!, /your own/);
  assert.match(assignmentAppealProblem({ ...ok, isDraft: true })!, /Hand your work in/);
  assert.match(assignmentAppealProblem({ ...ok, graded: false })!, /not been marked/);
  assert.match(assignmentAppealProblem({ ...ok, gradesVisible: false })!, /not been released/);
});
test("ASN054: one open review at a time", () =>
  assert.match(assignmentAppealProblem({ ...ok, hasOpenAppeal: true })!, /already have an open/));
test("ASN054: window closes after the configured days, counted from release", () => {
  const late = new Date(now.getTime() - (EXAM_APPEAL_WINDOW_DAYS + 1) * 86_400_000);
  assert.match(assignmentAppealProblem({ ...ok, visibleSince: late })!, /window/);
  assert.equal(assignmentAppealProblem({ ...ok, visibleSince: null }), null);
});
test("ASN054: visibility start is the release time for held grades, the marking time otherwise", () => {
  const g = new Date("2026-10-01T00:00:00Z"),
    r = new Date("2026-10-05T00:00:00Z"),
    sch = new Date("2026-10-06T00:00:00Z");
  assert.equal(
    assignmentVisibleSince({ holdGrades: false, gradesReleasedAt: null, gradesReleaseAt: null }, g),
    g,
  );
  assert.equal(
    assignmentVisibleSince({ holdGrades: true, gradesReleasedAt: r, gradesReleaseAt: sch }, g),
    r,
  );
  assert.equal(
    assignmentVisibleSince({ holdGrades: true, gradesReleasedAt: null, gradesReleaseAt: sch }, g),
    sch,
  );
  assert.equal(
    assignmentVisibleSince({ holdGrades: true, gradesReleasedAt: null, gradesReleaseAt: null }, g),
    null,
  );
});
test("ASN054: grade-type review requests reach the examination office and registrar", () =>
  assert.deepEqual(appealRecipientRoles("grade"), ["EXAMINATION_OFFICER", "REGISTRAR"]));

import { labTaskProblem, labTaskView } from "../src/integration/sim-rules.js";
test("SIM012: a lab task must be a published assessment of this unit in a course the trainer teaches", () => {
  const ok = {
    assessmentUnitId: "u1",
    unitId: "u1",
    mayTeachAssessmentCourse: true,
    assessmentIsDraft: false,
  };
  assert.equal(labTaskProblem(ok), null);
  assert.match(labTaskProblem({ ...ok, assessmentUnitId: "u2" })!, /does not belong/);
  assert.match(labTaskProblem({ ...ok, assessmentUnitId: null })!, /does not belong/);
  assert.match(labTaskProblem({ ...ok, mayTeachAssessmentCourse: false })!, /course you teach/);
  assert.match(labTaskProblem({ ...ok, assessmentIsDraft: true })!, /Publish/);
});
test("SIM012: a task is overdue only while unfinished", () => {
  const now = new Date("2026-10-23T00:00:00Z"),
    due = new Date("2026-10-20T00:00:00Z");
  const t = {
    unitCode: "U1",
    unitTitle: "Unit",
    assessmentTitle: "Lab",
    dueAt: due,
    status: "in_progress",
  };
  assert.equal(labTaskView(t, now).overdue, true);
  assert.equal(labTaskView({ ...t, status: "competent" }, now).overdue, false);
  assert.equal(labTaskView({ ...t, status: "awaiting_review" }, now).overdue, false);
  assert.equal(labTaskView({ ...t, dueAt: null }, now).overdue, false);
});
