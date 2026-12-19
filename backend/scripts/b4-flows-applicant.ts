// B4 flows: applicant slice (B2 APP/ADS + B3 ADS-003/005/011/013/014/015/017, APP-003/008/009/010) against a live API and database.
import { call, check, report } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
const A = "/registry-b3-applicant",
  A2 = "/registry-b2-applicant";
const TAG = Date.now().toString(36);
const iso = (d = 0) => new Date(Date.now() + d * 86400000).toISOString();
const rows = (b: any) => (Array.isArray(b) ? b : (b?.rows ?? b?.items ?? []));
async function main() {
  const progs = await prisma.programme.findMany({
    where: { slug: { startsWith: "b4-" } },
    orderBy: { slug: "asc" },
  });
  const [p2, p1x] = progs;
  void p1x;
  const apps = await prisma.application.findMany({
    where: { refNumber: { startsWith: "B4-APP" } },
    orderBy: { refNumber: "asc" },
  });
  const mine = apps[0];
  const p1 = { id: mine.programmeId };
  // B2 applicant side
  await check("dashboard", "APPLICANT", "GET", `${A2}/me/dashboard`, undefined, 200);
  await check(
    "timeline",
    "APPLICANT",
    "GET",
    `${A2}/me/applications/${mine.id}/timeline`,
    undefined,
    200,
  );
  await check(
    "summary",
    "APPLICANT",
    "GET",
    `${A2}/me/applications/${mine.id}/summary`,
    undefined,
    200,
  );
  await check(
    "documents",
    "APPLICANT",
    "GET",
    `${A2}/me/applications/${mine.id}/documents`,
    undefined,
    200,
  );
  await check(
    "staff doc status",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A2}/applications/${mine.id}/documents`,
    undefined,
    200,
  );
  await check(
    "another applicant cannot read mine",
    "APPLICANT",
    "GET",
    `${A2}/me/applications/${apps[1].id}/summary`,
    undefined,
    [403, 404],
  );
  const ir = await check(
    "raise info request",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A2}/applications/${mine.id}/info-requests`,
    {
      note: "Please clarify",
      items: [{ kind: "field", label: "Your KCSE index number", detail: "As on the slip" }],
    },
    [200, 201],
  );
  const mir = await check(
    "applicant info requests",
    "APPLICANT",
    "GET",
    `${A2}/me/applications/${mine.id}/info-requests`,
    undefined,
    200,
  );
  const item = rows(mir.body)[0]?.items?.[0] ?? rows(mir.body?.requests)[0]?.items?.[0];
  if (item)
    await check(
      "answer item",
      "APPLICANT",
      "POST",
      `${A2}/me/info-items/${item.id}/answer`,
      { response: "12345/2020" },
      200,
    );
  else console.log("NOTE  no item in", JSON.stringify(mir.body).slice(0, 200));
  await check("info desk", "ADMISSIONS_OFFICER", "GET", `${A2}/info-requests/desk`, undefined, 200);
  await check("offers desk", "ADMISSIONS_OFFICER", "GET", `${A2}/offers/desk`, undefined, 200);
  await check(
    "set capacity (full)",
    "REGISTRAR",
    "PUT",
    `${A2}/capacity`,
    { programmeId: p1.id, intakeKey: "2027-JAN", capacity: 1, note: "small cohort" },
    [200, 201],
  );
  await check("capacity board", "ADMISSIONS_OFFICER", "GET", `${A2}/capacity`, undefined, 200);
  await check(
    "messages (applicant)",
    "APPLICANT",
    "GET",
    `${A2}/me/applications/${mine.id}/messages`,
    undefined,
    200,
  );
  await check(
    "staff message",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A2}/applications/${mine.id}/messages`,
    { subject: "Hello", body: "We have received your documents." },
    [200, 201],
  );
  await check(
    "support request",
    "APPLICANT",
    "POST",
    `${A2}/me/support`,
    {
      category: "other",
      subject: "Question on fees",
      body: "When are fees due?",
      applicationId: mine.id,
    },
    [200, 201, 400],
  );
  await check("preferences", "APPLICANT", "GET", `${A2}/me/preferences`, undefined, 200);
  await check(
    "staff search",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A2}/staff/search?q=amina`,
    undefined,
    200,
  );
  await check(
    "applicant file",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A2}/applications/${mine.id}/file`,
    undefined,
    200,
  );
  await check("overview", "ADMISSIONS_OFFICER", "GET", `${A2}/overview`, undefined, 200);
  await check("retention desk", "REGISTRAR", "GET", `${A2}/retention`, undefined, 200);

  // ADS-003 / APP-003
  await check(
    "checklist types",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/checklists/types`,
    undefined,
    200,
  );
  await check(
    "programme list",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/checklists`,
    undefined,
    200,
  );
  const items = [
    {
      category: "id_document",
      label: "National ID or birth certificate",
      hint: "",
      mandatory: true,
      appliesWhen: "always",
      acceptedFormats: ["pdf", "jpg"],
      maxSizeMb: 5,
      sortOrder: 1,
    },
    {
      category: "certificate",
      label: "KCSE certificate",
      hint: "",
      mandatory: true,
      appliesWhen: "always",
      acceptedFormats: ["pdf"],
      maxSizeMb: 5,
      sortOrder: 2,
    },
    {
      category: "evidence",
      label: "Evidence of prior learning",
      hint: "Letters, portfolios",
      mandatory: false,
      appliesWhen: "prior_learning",
      acceptedFormats: ["pdf"],
      maxSizeMb: 10,
      sortOrder: 3,
    },
  ];
  await check(
    "admissions officer cannot save checklist",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/checklists/${p1.id}`,
    { items },
    403,
  );
  await check(
    "registrar saves checklist",
    "REGISTRAR",
    "POST",
    `${A}/staff/checklists/${p1.id}`,
    { items },
    [200, 409],
  );
  await check(
    "checklist of programme",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/checklists/${p1.id}`,
    undefined,
    200,
  );
  await check(
    "checklist history",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/checklists/${p1.id}/history`,
    undefined,
    200,
  );
  await check(
    "copy checklist",
    "REGISTRAR",
    "POST",
    `${A}/staff/checklists/${p2.id}/copy`,
    { fromProgrammeId: p1.id },
    [200, 409],
  );
  await check(
    "staff requirements",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/applications/${mine.id}/requirements`,
    undefined,
    200,
  );
  await check(
    "my requirements",
    "APPLICANT",
    "GET",
    `${A}/me/applications/${mine.id}/requirements`,
    undefined,
    200,
  );
  await check(
    "check-upload ok",
    "APPLICANT",
    "POST",
    `${A}/me/applications/${mine.id}/check-upload`,
    { category: "id_document", fileName: "id.pdf", sizeBytes: 100000 },
    (r) => r.status === 200 && r.body?.ok === true,
  );
  await check(
    "check-upload too big",
    "APPLICANT",
    "POST",
    `${A}/me/applications/${mine.id}/check-upload`,
    { category: "id_document", fileName: "id.pdf", sizeBytes: 9_000_000 },
    (r) => r.status === 200 && r.body?.ok === false,
  );
  await check(
    "check-upload wrong format",
    "APPLICANT",
    "POST",
    `${A}/me/applications/${mine.id}/check-upload`,
    { category: "id_document", fileName: "id.exe", sizeBytes: 1000 },
    (r) => r.status === 200 && r.body?.ok === false,
  );

  // ADS-005
  const rule = await check(
    "add min-mean rule",
    "REGISTRAR",
    "POST",
    `${A}/staff/eligibility/programmes/${p1.id}/rules`,
    {
      kind: "min_mean_grade",
      label: "Mean grade C or better",
      severity: "fail",
      config: { minPoints: 6 },
    },
    [200, 201],
  );
  await check(
    "add cluster rule",
    "REGISTRAR",
    "POST",
    `${A}/staff/eligibility/programmes/${p1.id}/rules`,
    {
      kind: "min_cluster_grade",
      label: "Maths and English C-",
      severity: "refer",
      config: { subjects: ["Mathematics", "English"], minGrade: "C-" },
    },
    [200, 201],
  );
  await check(
    "rules",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/eligibility/programmes/${p1.id}/rules`,
    undefined,
    200,
  );
  await check(
    "record facts",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/eligibility/applications/${mine.id}/facts`,
    {
      dateOfBirth: "2004-05-01",
      priorQualification: "KCSE",
      priorQualificationLevel: 4,
      subjectGrades: { Mathematics: "C", English: "B-", Kiswahili: "C+" },
    },
    200,
  );
  const ev = await check(
    "evaluate",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/eligibility/applications/${mine.id}/evaluate`,
    {},
    200,
  );
  console.log("NOTE  eval:", JSON.stringify(ev.body).slice(0, 220));
  await check(
    "eligibility application view",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/eligibility/applications/${mine.id}`,
    undefined,
    200,
  );
  await check(
    "eligibility queue",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/eligibility/queue`,
    undefined,
    200,
  );
  const rid = ev.body?.id ?? ev.body?.result?.id;
  if (rid) {
    await check(
      "release result",
      "REGISTRAR",
      "POST",
      `${A}/staff/eligibility/results/${rid}/release`,
      { applicantNote: "You meet the entry requirements." },
      200,
    );
    await check(
      "applicant outcomes",
      "APPLICANT",
      "GET",
      `${A}/me/eligibility`,
      undefined,
      (r) => r.status === 200 && rows(r.body).length > 0,
    );
  }
  await check(
    "remove rule",
    "REGISTRAR",
    "POST",
    `${A}/staff/eligibility/rules/${rule.body?.id}/remove`,
    {},
    200,
  );

  // ADS-013
  await check(
    "dup scan",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/duplicates/scan`,
    { days: 365 },
    200,
  );
  const dc = await check(
    "dup cases",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/duplicates`,
    undefined,
    (r) => r.status === 200 && rows(r.body).length >= 1,
  );
  await check(
    "dup summary",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/duplicates/summary`,
    undefined,
    200,
  );
  await check(
    "dups of application",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/duplicates/of/${mine.id}`,
    undefined,
    200,
  );
  const d0 = rows(dc.body)[0];
  if (d0)
    await check(
      "decide dup",
      "REGISTRAR",
      "POST",
      `${A}/staff/duplicates/${d0.id}/decide`,
      { to: "dismissed", note: "Different people with the same name" },
      200,
    );

  // ADS-014
  await check("statistics", "QA_OFFICER", "GET", `${A}/staff/statistics`, undefined, 200);
  await check(
    "statistics csv",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/statistics/csv`,
    undefined,
    200,
  );

  // ADS-015
  await check(
    "capacity watch board",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/capacity-watch`,
    undefined,
    200,
  );
  await check(
    "capacity sweep",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/capacity-watch/sweep`,
    {},
    200,
  );
  await check(
    "capacity alerts",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/capacity-watch/alerts`,
    undefined,
    200,
  );
  await check(
    "thresholds get",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/capacity-watch/thresholds`,
    undefined,
    200,
  );
  await check(
    "thresholds set",
    "REGISTRAR",
    "POST",
    `${A}/staff/capacity-watch/thresholds/${p1.id}`,
    { warnPct: 70, criticalPct: 100, declineBufferPct: 5 },
    200,
  );
  await check(
    "thresholds clear",
    "REGISTRAR",
    "POST",
    `${A}/staff/capacity-watch/thresholds/${p1.id}/clear`,
    {},
    200,
  );
  await check(
    "waitlist suggestions",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/capacity-watch/waitlist?programmeId=${p1.id}&intakeKey=2027-JAN`,
    undefined,
    200,
  );

  // over-capacity offer (DIR-027): capacity is 1 for this intake
  await prisma.application.updateMany({
    where: { id: { in: [apps[2].id, apps[4].id] } },
    data: { status: "ADMITTED" },
  });
  await prisma.admOffer.deleteMany({ where: { applicationId: { in: [apps[2].id, apps[4].id] } } });
  await check(
    "first offer fills the intake",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A2}/applications/${apps[2].id}/offers`,
    { intakeKey: "2027-JAN", expiresAt: iso(14) },
    201,
  );
  await check(
    "second offer refused without override",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A2}/applications/${apps[4].id}/offers`,
    { intakeKey: "2027-JAN", expiresAt: iso(14) },
    [409, 403],
  );
  await check(
    "deputy cannot override capacity (DIR-027)",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${A2}/applications/${apps[4].id}/offers`,
    {
      intakeKey: "2027-JAN",
      expiresAt: iso(14),
      overrideReason: "Strong candidate, bursary secured",
    },
    [403, 409],
  );
  await check(
    "registrar passes the role rule but not the capability matrix (DIR-027)",
    "REGISTRAR",
    "POST",
    `${A2}/applications/${apps[4].id}/offers`,
    {
      intakeKey: "2027-JAN",
      expiresAt: iso(14),
      overrideReason: "Strong candidate, bursary secured",
    },
    403,
  );
  await check(
    "principal overrides capacity with a reason",
    "PRINCIPAL",
    "POST",
    `${A2}/applications/${apps[4].id}/offers`,
    {
      intakeKey: "2027-JAN",
      expiresAt: iso(14),
      overrideReason: "Strong candidate, bursary secured",
    },
    201,
  );

  // ADS-017
  await check(
    "audit find",
    "REGISTRAR",
    "GET",
    `${A}/staff/audit-trail/find?q=Amina`,
    undefined,
    200,
  );
  await check(
    "audit trail",
    "REGISTRAR",
    "GET",
    `${A}/staff/audit-trail/${mine.id}`,
    undefined,
    200,
  );
  await check(
    "audit trail export",
    "REGISTRAR",
    "GET",
    `${A}/staff/audit-trail/${mine.id}/export`,
    undefined,
    200,
  );

  // comms
  await check(
    "templates",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/comms/templates`,
    undefined,
    200,
  );
  const tp = await check(
    "save template",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/comms/templates`,
    {
      name: `Docs reminder ${TAG}`,
      topic: "reminders",
      subject: "Documents for {{reference}}",
      body: "Dear {{name}}, please upload your documents for {{programme}}.",
    },
    [200, 201],
  );
  await check(
    "preview audience",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/comms/preview`,
    {
      audience: { programmeId: p1.id, statuses: ["SUBMITTED", "UNDER_REVIEW"] },
      topic: "reminders",
    },
    200,
  );
  const sd = await check(
    "send campaign",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/comms/send`,
    {
      name: `Docs reminder ${TAG}`,
      topic: "reminders",
      subject: "Documents for {{reference}}",
      body: "Dear {{name}}, please upload your documents for {{programme}}.",
      audience: { programmeId: p1.id, statuses: ["SUBMITTED", "UNDER_REVIEW"] },
    },
    [200, 201],
  );
  console.log("NOTE  campaign:", JSON.stringify(sd.body).slice(0, 220));
  await check(
    "campaigns",
    "ADMISSIONS_OFFICER",
    "GET",
    `${A}/staff/comms/campaigns`,
    undefined,
    200,
  );
  const cid = sd.body?.id ?? sd.body?.campaignId;
  if (cid)
    await check(
      "deliveries",
      "ADMISSIONS_OFFICER",
      "GET",
      `${A}/staff/comms/campaigns/${cid}/deliveries`,
      undefined,
      200,
    );
  await check(
    "message one",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/comms/applications/${mine.id}/send`,
    { topic: "support", subject: "Hello", body: "Dear {{name}}, we received your query." },
    [200, 201],
  );
  await check(
    "my correspondence",
    "APPLICANT",
    "GET",
    `${A}/me/applications/${mine.id}/correspondence`,
    undefined,
    200,
  );
  await check(
    "retire template",
    "ADMISSIONS_OFFICER",
    "POST",
    `${A}/staff/comms/templates/${tp.body?.id}/retire`,
    {},
    200,
  );

  // APP-010
  await check("notice (applicant)", "APPLICANT", "GET", `${A}/me/notice`, undefined, 200);
  await check(
    "preview notice",
    "REGISTRAR",
    "POST",
    `${A}/staff/notice/preview`,
    {
      title: "How we use your data",
      summary: "Short summary of the privacy notice.",
      body: "We process your data to assess your application, and nothing else. The college is the data controller and the registrar is the contact. Your documents are kept for the period set by the retention schedule, and then reviewed for deletion. You may ask to see, correct or delete your data, to object to its use, and to complain to the Data Protection Commissioner.",
      changeNote: "First version",
    },
    200,
  );
  await check(
    "publish notice",
    "REGISTRAR",
    "POST",
    `${A}/staff/notice/publish`,
    {
      title: "How we use your data",
      summary: "Short summary of the privacy notice.",
      body: "We process your data to assess your application, and nothing else. The college is the data controller and the registrar is the contact. Your documents are kept for the period set by the retention schedule, and then reviewed for deletion. You may ask to see, correct or delete your data, to object to its use, and to complain to the Data Protection Commissioner.",
      changeNote: "First version",
    },
    [200, 201],
  );
  const nt = await call("APPLICANT", "GET", `${A}/me/notice`);
  await check(
    "acknowledge",
    "APPLICANT",
    "POST",
    `${A}/me/notice/acknowledge`,
    { version: nt.body?.version ?? nt.body?.notice?.version ?? 1 },
    200,
  );
  await check("notice versions", "REGISTRAR", "GET", `${A}/staff/notice/versions`, undefined, 200);
  await check("notice report", "REGISTRAR", "GET", `${A}/staff/notice/report`, undefined, 200);
  process.exit(report() ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
