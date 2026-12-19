// B4 flows: HR slice (B2 HRM-001..022, B3 HRM-023..028, ROOT-026) against a live API and database.
import { call, check, report } from "./b4-lib.js";
const H = "/registry-b3-hr",
  H2 = "/registry-b2-hr";
const TAG = Date.now().toString(36);
const iso = (d = 0) => new Date(Date.now() + d * 86400000).toISOString();
async function idOf(q: string) {
  return (await call("HR_OFFICER", "GET", `${H}/people?q=${q}`)).body?.[0]?.id as string;
}
async function main() {
  const ict = await idOf("ict_admin"),
    career = await idOf("career_officer"),
    trainer = await idOf("trainer"),
    registrar = await idOf("registrar"),
    hr = await idOf("hr_officer"),
    principal = await idOf("principal@"),
    dept = await idOf("department_head");
  // B2 basics
  const doc = await check(
    "add confidential document",
    "HR_OFFICER",
    "POST",
    `${H2}/files/${registrar}/documents`,
    {
      category: "medical",
      title: "Medical certificate",
      fileUrl: "https://example.org/m.pdf",
      confidential: true,
    },
    [200, 201],
  );
  await check(
    "add identity document",
    "HR_OFFICER",
    "POST",
    `${H2}/files/${registrar}/documents`,
    {
      category: "identity",
      title: "National ID",
      fileUrl: "https://example.org/id.pdf",
      confidential: true,
    },
    [200, 201],
  );
  await check("file view", "HR_OFFICER", "GET", `${H2}/files/${registrar}`, undefined, 200);
  await check("file health", "HR_OFFICER", "GET", `${H2}/files/health`, undefined, 200);
  await check(
    "vacancy",
    "HR_OFFICER",
    "POST",
    `${H2}/vacancies`,
    {
      title: "ICT Technician",
      employmentType: "fixed_term",
      headcount: 1,
      description: "Looks after the computer labs and the college network.",
      requirements: ["Diploma"],
      closesAt: iso(20),
    },
    [200, 201],
  );
  const vac = (await call("HR_OFFICER", "GET", `${H2}/vacancies`)).body;
  const vid = (vac?.[0] ?? vac?.rows?.[0])?.id;
  await check(
    "open vacancy",
    "HR_OFFICER",
    "POST",
    `${H2}/vacancies/${vid}/move`,
    { to: "open" },
    [200, 400],
  );
  const cand = await check(
    "candidate",
    "HR_OFFICER",
    "POST",
    `${H2}/vacancies/${vid}/candidates`,
    { fullName: "Peter Njoroge", email: "peter@example.org" },
    [200, 201],
  );
  await check(
    "move candidate",
    "HR_OFFICER",
    "POST",
    `${H2}/candidates/${cand.body?.id}/move`,
    { to: "rejected", reason: "not shortlisted" },
    [200, 400],
  );
  await check(
    "leave request",
    "TRAINER",
    "POST",
    `${H2}/leave`,
    {
      leaveType: "annual",
      startDate: iso(10 + (Date.now() % 50) * 3),
      endDate: iso(11 + (Date.now() % 50) * 3),
      reason: "family",
    },
    [200, 201],
  );
  const lq = await check("leave queue", "HR_OFFICER", "GET", `${H2}/leave/queue`, undefined, 200);
  await check("clock in", "TRAINER", "POST", `${H2}/attendance/clock-in`, {}, [200, 409]);
  await check("attendance report", "HR_OFFICER", "GET", `${H2}/attendance/report`, undefined, 200);
  const cyc = await check(
    "appraisal cycle",
    "HR_OFFICER",
    "POST",
    `${H2}/appraisal-cycles`,
    { name: `FY26-${TAG}`, startDate: iso(-30), endDate: iso(60) },
    [200, 201],
  );
  await check(
    "assign appraisal",
    "HR_OFFICER",
    "POST",
    `${H2}/appraisal-cycles/${cyc.body?.id}/assign`,
    { staffUserId: trainer, reviewerId: dept, goals: [{ title: "Pass rate", weight: 100 }] },
    [200, 201],
  );
  await check(
    "cycle board",
    "HR_OFFICER",
    "GET",
    `${H2}/appraisal-cycles/${cyc.body?.id}/board`,
    undefined,
    200,
  );
  await check(
    "close cycle with open appraisal -> 409",
    "HR_OFFICER",
    "POST",
    `${H2}/appraisal-cycles/${cyc.body?.id}/close`,
    {},
    409,
  );
  const con = await check(
    "contract",
    "HR_OFFICER",
    "POST",
    `${H2}/people/${career}/contracts`,
    {
      contractType: "fixed_term",
      startDate: iso(-300),
      endDate: iso(40),
      noticeDays: 30,
      terms: "12 months",
    },
    [200, 201],
  );
  await check(
    "renewal",
    "HR_OFFICER",
    "POST",
    `${H2}/contracts/${con.body?.id}/renewals`,
    { proposedEndDate: iso(400), recommendation: "good performance" },
    [200, 201],
  );
  await check(
    "grievance raise (against hr)",
    "TRAINER",
    "POST",
    `${H2}/grievances`,
    {
      category: "conduct",
      summary: "Unfair treatment",
      detail: "Details of the complaint go here.",
      againstUserId: hr,
    },
    [200, 201],
  );
  await check("workforce analytics", "HR_OFFICER", "GET", `${H2}/analytics`, undefined, 200);
  await check(
    "offboarding start",
    "HR_OFFICER",
    "POST",
    `${H2}/people/${ict}/offboarding`,
    { lastDay: iso(30), reason: "resignation" },
    [200, 201],
  );
  await check(
    "assets",
    "HR_OFFICER",
    "POST",
    `${H2}/people/${trainer}/assets`,
    { assetName: "Laptop", assetTag: `LT-${TAG}` },
    [200, 201],
  );

  // HRM-023
  await check(
    "doc categories",
    "HR_OFFICER",
    "GET",
    `${H}/doc-access/categories/${registrar}`,
    undefined,
    200,
  );
  const rq = await check(
    "request access (medical)",
    "DEPARTMENT_HEAD",
    "POST",
    `${H}/doc-access/requests`,
    {
      ownerUserId: registrar,
      category: "medical",
      reason: "Needed to verify a sick leave claim for payroll purposes.",
    },
    [200, 201],
  );
  await check(
    "hr cannot decide medical",
    "HR_OFFICER",
    "POST",
    `${H}/doc-access/requests/${rq.body?.id}/decide`,
    { to: "approved", note: "ok" },
    403,
  );
  await check(
    "principal approves medical",
    "PRINCIPAL",
    "POST",
    `${H}/doc-access/requests/${rq.body?.id}/decide`,
    { to: "approved", note: "valid reason", days: 3 },
    200,
  );
  const docs = await check(
    "documents under grant",
    "DEPARTMENT_HEAD",
    "GET",
    `${H}/doc-access/requests/${rq.body?.id}/documents`,
    undefined,
    200,
  );
  const d0 = (
    Array.isArray(docs.body) ? docs.body : (docs.body?.documents ?? docs.body?.rows)
  )?.[0];
  if (d0)
    await check(
      "open document",
      "DEPARTMENT_HEAD",
      "POST",
      `${H}/doc-access/requests/${rq.body?.id}/open/${d0.id}`,
      {},
      200,
    );
  else console.log("NOTE  no document returned", JSON.stringify(docs.body).slice(0, 200));
  await check("my access", "DEPARTMENT_HEAD", "GET", `${H}/doc-access/mine`, undefined, 200);
  await check("access queue", "HR_OFFICER", "GET", `${H}/doc-access/queue`, undefined, 200);
  await check("view log", "HR_OFFICER", "GET", `${H}/doc-access/log`, undefined, 200);
  await check(
    "revoke",
    "PRINCIPAL",
    "POST",
    `${H}/doc-access/requests/${rq.body?.id}/revoke`,
    { reason: "task complete" },
    200,
  );

  // HRM-024
  const cat = await check("report catalogue", "HR_OFFICER", "GET", `${H}/reports`, undefined, 200);
  await check(
    "report departments",
    "HR_OFFICER",
    "GET",
    `${H}/reports/departments`,
    undefined,
    200,
  );
  for (const k of (Array.isArray(cat.body) ? cat.body : (cat.body?.reports ?? [])).map(
    (x: any) => x.key,
  )) {
    await check(`report ${k}`, "HR_OFFICER", "GET", `${H}/reports/${k}`, undefined, 200);
    await check(`report ${k} csv`, "HR_OFFICER", "GET", `${H}/reports/${k}/csv`, undefined, 200);
  }
  await check("report runs", "HR_OFFICER", "GET", `${H}/reports/runs`, undefined, 200);

  // HRM-025
  await check("correction options", "TRAINER", "GET", `${H}/corrections/options`, undefined, 200);
  await check("my record", "TRAINER", "GET", `${H}/corrections/my-record`, undefined, 200);
  const cr = await check(
    "request correction",
    "TRAINER",
    "POST",
    `${H}/corrections`,
    {
      field: "title",
      newValue: `Senior Trainer ${TAG}`,
      evidenceNote: "Promotion letter dated last month",
    },
    [200, 201],
  );
  await check("my corrections", "TRAINER", "GET", `${H}/corrections/mine`, undefined, 200);
  await check("correction queue", "HR_OFFICER", "GET", `${H}/corrections/queue`, undefined, 200);
  await check(
    "approve correction",
    "HR_OFFICER",
    "POST",
    `${H}/corrections/${cr.body?.id}/decide`,
    { decision: "approve", note: "verified" },
    200,
  );
  const cr2 = await check(
    "request correction 2",
    "TRAINER",
    "POST",
    `${H}/corrections`,
    {
      field: "hireDate",
      newValue: "2021-02-01",
      evidenceNote: "Offer letter shows an earlier start date",
    },
    [200, 201],
  );
  await check(
    "withdraw correction",
    "TRAINER",
    "POST",
    `${H}/corrections/${cr2.body?.id}/withdraw`,
    {},
    200,
  );

  // HRM-026
  await check("retention schedule", "HR_OFFICER", "GET", `${H}/retention/schedule`, undefined, 200);
  await check(
    "retention policy",
    "HR_OFFICER",
    "POST",
    `${H}/retention/policy`,
    {
      recordClass: "recruitment_unsuccessful",
      months: 6,
      basis: "Shortened under the new privacy notice",
    },
    200,
  );
  const pr = await check(
    "propose disposal",
    "HR_OFFICER",
    "POST",
    `${H}/retention/proposals`,
    { recordClass: "recruitment_unsuccessful" },
    [200, 201, 400, 409],
  );
  console.log("NOTE  proposal:", pr.status, JSON.stringify(pr.body).slice(0, 160));
  await check("proposals", "HR_OFFICER", "GET", `${H}/retention/proposals`, undefined, 200);
  await check("certificates", "HR_OFFICER", "GET", `${H}/retention/certificates`, undefined, 200);

  // HRM-027
  await check("routing rules", "HR_OFFICER", "GET", `${H}/routing/rules`, undefined, 200);
  const t = await check(
    "routing test (HR is a party)",
    "HR_OFFICER",
    "POST",
    `${H}/routing/test`,
    { raisedById: trainer, againstUserId: hr, category: "conduct" },
    (r) => r.status === 200 && JSON.stringify(r.body).includes("PRINCIPAL"),
  );
  console.log("NOTE  test:", JSON.stringify(t.body).slice(0, 220));
  const un = await check("unrouted", "HR_OFFICER", "GET", `${H}/routing/unrouted`, undefined, 200);
  const g = (Array.isArray(un.body) ? un.body : un.body?.rows)?.[0];
  if (g)
    await check(
      "route case",
      "PRINCIPAL",
      "POST",
      `${H}/routing/cases/${g.id}`,
      { assignNow: true },
      200,
    );
  await check("routing log", "HR_OFFICER", "GET", `${H}/routing/log`, undefined, 200);

  // HRM-028, ROOT-026
  await check("minimisation policy", "TRAINER", "GET", `${H}/minimisation/policy`, undefined, 200);
  await check("minimisation audit", "HR_OFFICER", "POST", `${H}/minimisation/audit`, {}, 200);
  await check(
    "minimisation summary",
    "HR_OFFICER",
    "GET",
    `${H}/minimisation/summary`,
    undefined,
    200,
  );
  const f = await check(
    "minimisation findings",
    "HR_OFFICER",
    "GET",
    `${H}/minimisation/findings`,
    undefined,
    200,
  );
  const f0 = (Array.isArray(f.body) ? f.body : f.body?.rows)?.[0];
  if (f0)
    await check(
      "close finding",
      "HR_OFFICER",
      "POST",
      `${H}/minimisation/findings/${f0.id}/close`,
      { to: "resolved", note: "fixed" },
      200,
    );
  await check("gate coverage", "AUDITOR", "GET", `${H}/gates/coverage`, undefined, 200);
  await check("gate refusals", "AUDITOR", "GET", `${H}/gates/refusals`, undefined, 200);
  void principal;
  void lq;
  void ict;
  process.exit(report() ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
