import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/certificate-ops-rules.ts";

test("CER005: template validation and rendering", () => {
  const ok = { name: "Standard", bodyText: R.DEFAULT_TEMPLATE_BODY };
  assert.equal(R.templateProblem(ok), null);
  assert.match(R.templateProblem({ ...ok, name: "x" })!, /3 to 80/);
  assert.match(R.templateProblem({ ...ok, bodyText: "short {{student}}" })!, /20 to 2000/);
  assert.match(
    R.templateProblem({
      ...ok,
      bodyText: "This certifies {{student}} finished {{course}} on {{birthday}}.",
    })!,
    /Unknown placeholder: \{\{birthday\}\}/,
  );
  assert.match(
    R.templateProblem({
      ...ok,
      bodyText: "This certifies somebody finished {{course}} successfully.",
    })!,
    /\{\{student\}\}/,
  );
  assert.match(
    R.templateProblem({
      ...ok,
      bodyText: "This certifies {{student}} finished something successfully.",
    })!,
    /\{\{course\}\} or \{\{code\}\}/,
  );
  assert.match(R.templateProblem({ ...ok, kind: "poster" })!, /course, programme or award/);
  assert.equal(
    R.renderTemplate("Hi {{ student }}, {{course}} {{missing}}!", {
      student: "Amina",
      course: "Welding",
    }),
    "Hi Amina, Welding !",
  );
});
test("CER006: eligibility reasons", () => {
  const base = {
    rule: { ...R.DEFAULT_CERT_RULE },
    enrollmentStatus: "in_progress",
    percent: 70,
    attendanceRate: 90,
    hasHold: false,
    resultsWithheld: false,
  };
  assert.deepEqual(R.eligibilityReasons(base), []);
  assert.match(R.eligibilityReasons({ ...base, enrollmentStatus: null })[0], /not enrolled/);
  assert.match(R.eligibilityReasons({ ...base, enrollmentStatus: "withdrawn" })[0], /not enrolled/);
  assert.match(
    R.eligibilityReasons({ ...base, rule: { ...base.rule, requireCompletion: true } })[0],
    /not marked completed/,
  );
  assert.deepEqual(
    R.eligibilityReasons({
      ...base,
      enrollmentStatus: "completed",
      rule: { ...base.rule, requireCompletion: true },
    }),
    [],
  );
  assert.match(
    R.eligibilityReasons({ ...base, rule: { ...base.rule, minGradePercent: 80 } })[0],
    /70% but 80% is required/,
  );
  assert.match(
    R.eligibilityReasons({
      ...base,
      percent: null,
      rule: { ...base.rule, minGradePercent: 50 },
    })[0],
    /no course grade/,
  );
  assert.match(
    R.eligibilityReasons({
      ...base,
      attendanceRate: 60,
      rule: { ...base.rule, minAttendancePercent: 75 },
    })[0],
    /Attendance is 60% but 75%/,
  );
  assert.match(R.eligibilityReasons({ ...base, hasHold: true })[0], /access restriction/);
  assert.equal(
    R.eligibilityReasons({ ...base, hasHold: true, rule: { ...base.rule, blockOnHold: false } })
      .length,
    0,
  );
  assert.match(R.eligibilityReasons({ ...base, resultsWithheld: true })[0], /withheld/);
  assert.match(R.certRuleProblem({ minGradePercent: 120 })!, /0 to 100/);
  assert.equal(R.certRuleProblem({ minGradePercent: 50, minAttendancePercent: null }), null);
});
test("CER025: who may issue and who may approve", () => {
  const P = R.DEFAULT_CERT_POLICY;
  assert.equal(R.issuePath(P, "REGISTRAR"), "direct");
  assert.equal(R.issuePath(P, "TRAINER"), "request");
  assert.equal(R.issuePath(P, "STUDENT"), "denied");
  assert.equal(R.issuePath({ ...P, requireApprovalForOthers: false }, "TRAINER"), "direct");
  assert.deepEqual(
    R.normaliseCertPolicy({ directIssuerRoles: ["registrar", "PRINCIPAL"], autoIssue: true }),
    { autoIssue: true, directIssuerRoles: ["PRINCIPAL"], requireApprovalForOthers: true },
  );
  assert.deepEqual(R.normaliseCertPolicy(null), P);
  const r = { status: "pending", requestedById: "t" };
  assert.match(
    R.issueRequestDecisionProblem(r, "t", "REGISTRAR", P, true, null)!,
    /different person/,
  );
  assert.match(R.issueRequestDecisionProblem(r, "x", "TRAINER", P, true, null)!, /cannot approve/);
  assert.match(R.issueRequestDecisionProblem(r, "x", "REGISTRAR", P, false, "")!, /why/);
  assert.match(
    R.issueRequestDecisionProblem({ ...r, status: "issued" }, "x", "REGISTRAR", P, true, null)!,
    /already/,
  );
  assert.equal(R.issueRequestDecisionProblem(r, "x", "REGISTRAR", P, true, null), null);
});
test("CER019/020: badge criteria and evidence", () => {
  assert.match(R.badgeCriteriaProblem({ kind: "luck" })!, /how the badge/);
  assert.match(
    R.badgeCriteriaProblem({ kind: "grade_at_least", threshold: 70 })!,
    /Choose the course/,
  );
  assert.match(
    R.badgeCriteriaProblem({ kind: "grade_at_least", courseId: "c", threshold: 0 })!,
    /percentage/,
  );
  assert.equal(R.badgeCriteriaProblem({ kind: "course_completion", courseId: "c" }), null);
  assert.equal(R.badgeCriteriaProblem({ kind: "manual" }), null);
  const s = { completed: true, percent: 82, attendanceRate: 70 };
  assert.equal(R.badgeCriteriaMet({ kind: "course_completion", threshold: null }, s), true);
  assert.equal(R.badgeCriteriaMet({ kind: "grade_at_least", threshold: 80 }, s), true);
  assert.equal(R.badgeCriteriaMet({ kind: "grade_at_least", threshold: 90 }, s), false);
  assert.equal(R.badgeCriteriaMet({ kind: "attendance_at_least", threshold: 75 }, s), false);
  assert.equal(R.badgeCriteriaMet({ kind: "manual", threshold: null }, s), false);
  assert.equal(
    R.badgeCriteriaMet({ kind: "grade_at_least", threshold: 50 }, { ...s, percent: null }),
    false,
  );
  assert.match(
    R.evidenceProblem({ evidenceType: "gossip", reference: "abc" })!,
    /kind of evidence/,
  );
  assert.match(R.evidenceProblem({ evidenceType: "portfolio", reference: "a" })!, /3 to 300/);
  assert.equal(
    R.evidenceProblem({ evidenceType: "assessment", reference: "Practical exam, 14 Oct" }),
    null,
  );
});
test("CER014/016: the certificate page is accessible, escaped and printable", () => {
  const doc = {
    institution: "Open <Institute>",
    title: "Certificate of Completion — Welding",
    body: 'This certifies "Amina" & co.',
    code: "CC-ABC123",
    verifyUrl: "https://x.test/verify/CC-ABC123",
    issuedOn: "2026-10-27",
    footer: "Valid when verified",
    signatory: "J. Doe",
    signatoryTitle: "Registrar",
  };
  const html = R.certificateHtml(doc);
  assert.match(html, /<html lang="en">/);
  assert.match(
    html,
    /<title>Certificate of Completion — Welding — Open &lt;Institute&gt;<\/title>/,
  );
  assert.match(html, /<h1 id="cert-title">/);
  assert.match(html, /aria-labelledby="cert-title"/);
  assert.match(html, /viewport/);
  assert.match(html, /@media print/);
  assert.match(html, /&quot;Amina&quot; &amp; co\./);
  assert.doesNotMatch(html, /<Institute>/);
  assert.match(
    html,
    /<a href="https:\/\/x\.test\/verify\/CC-ABC123">Verify this certificate online<\/a>/,
  );
  assert.doesNotMatch(html, /role="alert"/);
  assert.match(
    R.certificateHtml({ ...doc, revoked: true }),
    /role="alert">This certificate has been withdrawn/,
  );
  assert.equal(
    R.certificateHtml({ ...doc, code: null, verifyUrl: null }).includes("Verification code"),
    false,
  );
  const txt = R.certificateText({ ...doc, revoked: true });
  assert.match(txt, /WITHDRAWN/);
  assert.match(txt, /Verification code: CC-ABC123/);
  assert.match(txt, /Signed: J\. Doe, Registrar/);
});
test("CER023/022: export is formula-safe and the trail reads well", () => {
  const csv = R.certificateCsv([
    {
      code: "CC-1",
      studentNumber: "S1",
      studentName: '=HYPERLINK("x")',
      course: "Welding, Level 2",
      grade: "A",
      issuedAt: new Date("2026-10-27T00:00:00Z"),
      revoked: false,
    },
    {
      code: null,
      studentNumber: "S2",
      studentName: "Ben",
      course: "Plumbing",
      grade: null,
      issuedAt: new Date("2026-10-01T00:00:00Z"),
      revoked: true,
    },
  ]);
  const lines = csv.trim().split("\n");
  assert.equal(lines[0], R.CERT_EXPORT_HEADER.join(","));
  assert.equal(lines[1], `CC-1,S1,"'=HYPERLINK(""x"")","Welding, Level 2",A,2026-10-27,Valid`);
  assert.equal(lines[2], ",S2,Ben,Plumbing,,2026-10-01,Withdrawn");
  assert.equal(R.eventLabel("auto_issued"), "Issued automatically");
  assert.equal(R.eventLabel("something_new"), "something new");
});
