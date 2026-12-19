import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a37-data-rules.ts";
import {
  ENTITIES,
  validateRow,
  dedupeKeys,
  autoMap,
  templateCsv,
} from "../src/lib/data-import-rules.ts";

const now = new Date("2027-01-20T09:00:00Z");
const DAY = 86_400_000;
test("DATA002/004/005: trainer, cohort and curriculum rows", () => {
  assert.deepEqual(
    R.validateRow37(
      "trainers",
      {
        email: "a@b.org",
        fullName: "Peter K",
        staffNumber: "TR-1",
        department: "",
        tvetaLicenceNumber: "",
        licenceExpiry: "2027-06-30",
      },
      now,
    ),
    [],
  );
  assert.match(
    R.validateRow37(
      "trainers",
      {
        email: "nope",
        fullName: "P",
        staffNumber: "",
        department: "",
        tvetaLicenceNumber: "",
        licenceExpiry: "30/06/2027",
      },
      now,
    ).join(),
    /valid e-mail.*licenceExpiry/,
  );
  assert.deepEqual(
    R.validateRow37(
      "cohorts",
      {
        code: "ENG-2026-S1",
        programmeSlug: "eng",
        intake: "2026",
        studyMode: "full_time",
        capacity: "40",
        startsOn: "2026-09-07",
      },
      now,
    ),
    [],
  );
  assert.match(
    R.validateRow37(
      "cohorts",
      {
        code: "x",
        programmeSlug: "eng",
        intake: "1980",
        studyMode: "NIGHT",
        capacity: "0",
        startsOn: "",
      },
      now,
    ).join(),
    /code may use.*intake must be.*studyMode.*capacity/,
  );
  assert.deepEqual(
    R.validateRow37(
      "curriculum",
      {
        programmeSlug: "p",
        unitCode: "BUS101",
        title: "Intro",
        semester: "1",
        creditHours: "3",
        outcomes: "",
      },
      now,
    ),
    [],
  );
  assert.match(
    R.validateRow37(
      "curriculum",
      {
        programmeSlug: "p",
        unitCode: "B",
        title: "Intro",
        semester: "13",
        creditHours: "20",
        outcomes: "",
      },
      now,
    ).join(),
    /semester.*creditHours.*unitCode/,
  );
});
test("DATA007/008: learning content and assignments", () => {
  const base = {
    unitCode: "BUS101",
    courseTitle: "Intro",
    moduleTitle: "Week 1",
    lessonTitle: "L1",
    contentType: "reading",
    contentUrl: "",
    contentBody: "text",
    durationMins: "20",
  };
  assert.deepEqual(R.validateRow37("content", base, now), []);
  assert.match(
    R.validateRow37("content", { ...base, contentBody: "" }, now).join(),
    /contentBody is required/,
  );
  assert.match(
    R.validateRow37("content", { ...base, contentType: "video", contentUrl: "" }, now).join(),
    /contentUrl is required for video/,
  );
  assert.match(
    R.validateRow37(
      "content",
      { ...base, contentType: "video", contentUrl: "http://x" },
      now,
    ).join(),
    /https/,
  );
  const a = {
    unitCode: "BUS101",
    courseTitle: "Intro",
    title: "Plan",
    instructions: "Write",
    dueAt: "2027-02-15",
    totalMarks: "50",
    category: "project",
  };
  assert.deepEqual(R.validateRow37("assignments", a, now), []);
  assert.match(
    R.validateRow37(
      "assignments",
      { ...a, totalMarks: "0", dueAt: "soon", category: "QUIZ" },
      now,
    ).join(),
    /dueAt.*totalMarks.*category/,
  );
});
test("DATA009/010/011: grades, attendance, competency rows", () => {
  assert.deepEqual(
    R.validateRow37(
      "grades",
      { assessmentId: "a1", studentNumber: "S1", score: "72", feedback: "" },
      now,
    ),
    [],
  );
  assert.match(
    R.validateRow37(
      "grades",
      { assessmentId: "a1", studentNumber: "S1", score: "-3", feedback: "" },
      now,
    ).join(),
    /score/,
  );
  assert.deepEqual(
    R.validateRow37(
      "attendance",
      { studentNumber: "S1", unitCode: "U1", sessionDate: "2027-01-18", status: "late", note: "" },
      now,
    ),
    [],
  );
  assert.match(
    R.validateRow37(
      "attendance",
      { studentNumber: "S1", unitCode: "U1", sessionDate: "2027-03-01", status: "HERE", note: "" },
      now,
    ).join(),
    /in the future.*status/,
  );
  assert.deepEqual(
    R.validateRow37(
      "competencies",
      {
        studentNumber: "S1",
        programmeSlug: "p",
        competencyName: "Weld",
        level: "advanced",
        achievedAt: "2027-01-10",
        evidenceSummary: "",
      },
      now,
    ),
    [],
  );
  assert.match(
    R.validateRow37(
      "competencies",
      {
        studentNumber: "S1",
        programmeSlug: "p",
        competencyName: "Weld",
        level: "expert",
        achievedAt: "yesterday",
        evidenceSummary: "",
      },
      now,
    ).join(),
    /level.*achievedAt/,
  );
});
test("importers plug into the shared import rules (templates, mapping, validation, duplicates)", () => {
  for (const e of R.NEW_ENTITY_LIST) {
    assert.ok(ENTITIES[e].columns.length > 0);
    assert.match(templateCsv(e), /\n/);
  }
  assert.equal(ENTITIES.grades.roles.includes("TRAINER"), false);
  assert.ok(ENTITIES.grades.roles.includes("EXAMINATION_OFFICER"));
  const m = autoMap("attendance", ["Student No", "Unit", "Date", "Attendance"]);
  assert.deepEqual(m.missingRequired, []);
  assert.match(
    validateRow("cohorts", {
      code: "x",
      programmeSlug: "",
      intake: "2026",
      studyMode: "",
      capacity: "",
      startsOn: "",
    }).join(),
    /programmeSlug is required/,
  );
  assert.deepEqual(
    dedupeKeys("attendance", {
      studentNumber: " S1 ",
      unitCode: "u1",
      sessionDate: "2027-01-18T00:00:00Z",
      status: "PRESENT",
      note: "",
    }),
    ["att:s1|u1|2027-01-18"],
  );
  assert.equal(R.isNewEntity("grades"), true);
  assert.equal(R.isNewEntity("students"), false);
});
test("DATA012: bulk user updates diff and guards", () => {
  const cur: R.UserNow = {
    email: "j@x.org",
    phone: "+254700000001",
    isActive: true,
    mustChangePassword: false,
    fullName: "Jane W",
  };
  assert.deepEqual(
    R.diffUserUpdate(
      2,
      {
        email: "j@x.org",
        phone: "+254 700 000 001",
        fullName: "Jane W",
        isActive: "",
        mustChangePassword: "",
      },
      cur,
    ),
    [],
  );
  const d = R.diffUserUpdate(
    3,
    {
      email: "j@x.org",
      phone: "+254700000009",
      fullName: "Jane Wanjiku",
      isActive: "false",
      mustChangePassword: "true",
    },
    cur,
  );
  assert.deepEqual(
    d.map((c) => c.field),
    ["phone", "fullName", "isActive", "mustChangePassword"],
  );
  assert.match(
    R.validateRow37(
      "userupdates",
      { email: "j@x.org", phone: "", fullName: "", isActive: "", mustChangePassword: "" },
      now,
    ).join(),
    /at least one field/,
  );
  assert.match(
    R.validateRow37(
      "userupdates",
      { email: "j@x.org", phone: "12", fullName: "", isActive: "maybe", mustChangePassword: "" },
      now,
    ).join(),
    /phone.*isActive/,
  );
  assert.match(
    R.lastAdminProblem(
      [{ line: 2, email: "a@x.org", field: "isActive", before: "true", after: "false" }],
      ["a@x.org"],
    )!,
    /every active super administrator/,
  );
  assert.equal(
    R.lastAdminProblem(
      [{ line: 2, email: "a@x.org", field: "isActive", before: "true", after: "false" }],
      ["a@x.org", "b@x.org"],
    ),
    null,
  );
});
test("DATA019: partial-import policy and resume file", () => {
  assert.equal(R.policyProblem("skip_bad", 5), null);
  assert.equal(R.policyProblem("abort_on_error", 0), null);
  assert.match(R.policyProblem("abort_on_error", 2)!, /nothing was imported/);
  const csv = R.resumeCsv(
    ["email", "name"],
    [{ line: 4, problem: "bad, e-mail", raw: { email: "x", name: 'Jo "J"' } }],
  );
  assert.equal(csv, 'email,name,problem\nx,"Jo ""J""","bad, e-mail"\n');
  assert.match(R.resumeProblem("rolled_back", 3)!, /rolled back/);
  assert.match(R.resumeProblem("committed", 0)!, /nothing to resume/);
  assert.equal(R.resumeProblem("committed", 2), null);
});
test("DATA020: rollback window and untouched rule", () => {
  const m = {
    status: "committed",
    committedAt: new Date(now.getTime() - 2 * DAY),
    entity: "students",
    canRollback: true,
    touched: 0,
    createdCount: 10,
  };
  assert.equal(R.rollbackProblem(m, now), null);
  assert.match(
    R.rollbackProblem({ ...m, committedAt: new Date(now.getTime() - 8 * DAY) }, now)!,
    /window has closed/,
  );
  assert.match(R.rollbackProblem({ ...m, touched: 3 }, now)!, /3 imported record/);
  assert.match(R.rollbackProblem({ ...m, status: "rolled_back" }, now)!, /already/);
  assert.match(R.rollbackProblem({ ...m, createdCount: 0 }, now)!, /created nothing/);
  assert.match(
    R.rollbackProblem({ ...m, canRollback: false, entity: "grades" }, now)!,
    /grade-change/,
  );
  assert.equal(R.ROLLBACKABLE.grades, false);
  assert.equal(R.ROLLBACKABLE.cohorts, true);
  assert.equal(R.rollbackDeadline(m.committedAt).getTime(), m.committedAt.getTime() + 7 * DAY);
});
test("DATA021: sensitive imports need a second approver", () => {
  assert.equal(R.isSensitive("grades"), true);
  assert.equal(R.isSensitive("students"), false);
  const a: R.Approval = { status: "pending", requestedById: "u1" };
  assert.equal(R.approvalDecisionProblem(a, "u2", "PRINCIPAL", true, ""), null);
  assert.match(R.approvalDecisionProblem(a, "u1", "PRINCIPAL", true, "")!, /second person/);
  assert.match(R.approvalDecisionProblem(a, "u2", "TRAINER", true, "")!, /Only a super/);
  assert.match(R.approvalDecisionProblem(a, "u2", "REGISTRAR", false, "no")!, /why/);
  assert.match(
    R.approvalDecisionProblem({ ...a, status: "approved" }, "u2", "REGISTRAR", true, "")!,
    /not waiting/,
  );
  assert.equal(R.commitApprovalProblem(false, null), null);
  assert.match(R.commitApprovalProblem(true, null)!, /second person/);
  assert.match(R.commitApprovalProblem(true, a)!, /Waiting/);
  assert.equal(R.commitApprovalProblem(true, { ...a, status: "approved" }), null);
  assert.match(R.commitApprovalProblem(true, { ...a, status: "rejected" })!, /rejected/);
});
test("DATA034/035: migration validation and reconciliation", () => {
  const ok = R.validateMigration({
    entity: "students",
    source: 100,
    target: 100,
    orphans: 0,
    duplicates: 0,
  });
  assert.ok(ok.every((f) => f.ok));
  const bad = R.validateMigration({
    entity: "units",
    source: 80,
    target: 78,
    orphans: 2,
    duplicates: 1,
  });
  assert.equal(bad.filter((f) => !f.ok).length, 3);
  assert.match(bad[0].detail, /-2/);
  const src = [
      { k: "1", n: "A" },
      { k: "2", n: "B" },
    ],
    same = [
      { n: "B", k: "2" },
      { k: "1", n: "A" },
    ];
  assert.equal(R.rowChecksum(src), R.rowChecksum(same));
  assert.equal(R.reconcile("x", src, same, "k").status, "match");
  assert.equal(
    R.reconcile(
      "x",
      src,
      [
        { k: "1", n: "A" },
        { k: "2", n: "b" },
      ],
      "k",
    ).status,
    "content_mismatch",
  );
  const miss = R.reconcile(
    "x",
    src,
    [
      { k: "1", n: "A" },
      { k: "3", n: "C" },
    ],
    "k",
  );
  assert.equal(miss.status, "count_mismatch");
  assert.deepEqual(miss.missingInTarget, ["2"]);
  assert.deepEqual(miss.unexpectedInTarget, ["3"]);
  assert.equal(R.migrationVerdict(ok, [R.reconcile("x", src, same, "k")]), "pass");
  assert.equal(R.migrationVerdict(bad, []), "fail");
});
