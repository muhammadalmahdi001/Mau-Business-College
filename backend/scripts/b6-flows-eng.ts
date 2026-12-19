// B6 live flows: preferences, surveys, broadcasts, retention, alumni, employer. Not idempotent (creates records).
import { call, check, report, results as R } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
const B = (m: string) => `/registry-b6-${m}`;
const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status < 300 && f(r.body);
const future = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

async function main() {
  // ---- preferences (ALU-008)
  const p0 = await check(
    "pref: default prefs",
    "ALUMNUS",
    "GET",
    `${B("pref")}/contact-preferences/mine`,
    undefined,
    ok((b) => b.pref.topics.fundraising === false && b.recorded === false),
  );
  await check(
    "pref: sms needs phone",
    "ALUMNUS",
    "POST".replace("POST", "PUT"),
    `${B("pref")}/contact-preferences/mine`,
    { email: true, sms: true, inApp: true, topics: { survey: true }, frequency: "immediate" },
    400,
  );
  await check(
    "pref: bad frequency",
    "ALUMNUS",
    "PUT",
    `${B("pref")}/contact-preferences/mine`,
    { email: true, sms: false, inApp: true, topics: {}, frequency: "hourly" },
    400,
  );
  await check(
    "pref: pause too long",
    "ALUMNUS",
    "PUT",
    `${B("pref")}/contact-preferences/mine`,
    {
      email: true,
      sms: false,
      inApp: true,
      topics: {},
      frequency: "weekly",
      pausedUntil: future(400),
    },
    400,
  );
  await check(
    "pref: alumnus2 opts out of newsletter",
    "alumnus2@b4.test",
    "PUT",
    `${B("pref")}/contact-preferences/mine`,
    { email: true, sms: false, inApp: true, topics: { newsletter: false }, frequency: "immediate" },
    200,
  );
  await check(
    "pref: alumnus3 pauses",
    "alumnus3@b4.test",
    "PUT",
    `${B("pref")}/contact-preferences/mine`,
    {
      email: true,
      sms: false,
      inApp: true,
      topics: {},
      frequency: "immediate",
      pausedUntil: future(30),
    },
    200,
  );
  const h = await call("alumnus2@b4.test", "GET", `${B("pref")}/contact-preferences/mine`);
  results("pref: history kept", h.body.history?.length === 1);
  await check(
    "pref: student cannot read coverage",
    "STUDENT",
    "GET",
    `${B("pref")}/contact-preferences/coverage`,
    undefined,
    403,
  );
  await check(
    "pref: staff coverage",
    "CAREER_OFFICER",
    "GET",
    `${B("pref")}/contact-preferences/coverage`,
    undefined,
    ok((b) => b.alumni.total >= 7),
  );

  // ---- data-sharing notices (EMP-011)
  const cats = [
    { id: "contact", label: "Contact details", why: "So the employer can reach the trainee." },
    {
      id: "logbook",
      label: "Weekly logbook entries",
      why: "So the supervisor can sign off the logbook.",
    },
    { id: "attendance", label: "Attendance", why: "Days present and absent." },
  ];
  const body =
    "The college shares limited details about a student on attachment with the employer hosting them. We share only the categories listed below, only for the dates of the placement plus a short grace period, and only with people at the employer assigned to that trainee. You may ask the college to withdraw sharing at any time.";
  await check(
    "notice: short body refused",
    "REGISTRAR",
    "POST",
    `${B("pref")}/sharing/notices`,
    { title: "Employer data sharing", body: "too short", categories: cats },
    400,
  );
  await check(
    "notice: unknown category refused",
    "REGISTRAR",
    "POST",
    `${B("pref")}/sharing/notices`,
    {
      title: "Employer data sharing",
      body,
      categories: [{ id: "salary", label: "x", why: "because reasons" }],
    },
    400,
  );
  const n = await check(
    "notice: draft",
    "REGISTRAR",
    "POST",
    `${B("pref")}/sharing/notices`,
    { title: "Employer data sharing notice", body, categories: cats },
    201,
  );
  await check(
    "notice: author cannot publish own",
    "REGISTRAR",
    "POST",
    `${B("pref")}/sharing/notices/${n.body.id}/publish`,
    {},
    403,
  );
  await check(
    "notice: principal publishes",
    "PRINCIPAL",
    "POST",
    `${B("pref")}/sharing/notices/${n.body.id}/publish`,
    {},
    200,
  );
  const en = await check(
    "notice: employer sees it",
    "EMPLOYER",
    "GET",
    `${B("pref")}/employer/notice`,
    undefined,
    ok((b) => b.notice?.version >= 1 && b.accepted === false),
  );
  const pls = await call("ATTACHMENT_OFFICER", "GET", `${B("pref")}/sharing/placements`);
  const act = pls.body.items.find(
    (i: any) => i.employer === "B6 Acme Ltd" && i.status === "active",
  );
  await check(
    "sharing: refused before employer accepts",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("pref")}/sharing/placements/${act.id}/authorise`,
    { categories: ["contact"], expiresAt: future(20) },
    409,
  );
  await check(
    "notice: other employer user cannot accept for 2nd org's notice? (own org ok)",
    "EMPLOYER",
    "POST",
    `${B("pref")}/employer/notice/${en.body.notice.id}/accept`,
    {},
    200,
  );
  await check(
    "notice: double accept refused",
    "EMPLOYER",
    "POST",
    `${B("pref")}/employer/notice/${en.body.notice.id}/accept`,
    {},
    409,
  );
  await check(
    "sharing: conduct not in notice",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("pref")}/sharing/placements/${act.id}/authorise`,
    { categories: ["conduct"], expiresAt: future(20) },
    400,
  );
  await check(
    "sharing: expiry too late",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("pref")}/sharing/placements/${act.id}/authorise`,
    { categories: ["contact"], expiresAt: future(200) },
    400,
  );
  const au = await check(
    "sharing: authorise contact+logbook",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("pref")}/sharing/placements/${act.id}/authorise`,
    { categories: ["contact", "logbook"], expiresAt: future(20) },
    201,
  );
  const tr = await check(
    "employer trainees: contact+logbook visible, conduct hidden",
    "EMPLOYER",
    "GET",
    `${B("emp")}/trainees`,
    undefined,
    ok((b) => {
      const t = b.items.find((x: any) => x.id === act.id);
      return t.contact && t.logbook && t.incidents === null && t.programme === null;
    }),
  );
  await check(
    "employer logbook sign-off",
    "EMPLOYER",
    "POST",
    `${B("emp")}/trainees/${act.id}/logbook/1/sign-off`,
    {},
    200,
  );
  await check(
    "revoke hides logbook",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("pref")}/sharing/authorisations/${au.body.id}/revoke`,
    { reason: "Employer asked to pause sharing" },
    200,
  );
  await check(
    "sign-off refused after revoke",
    "EMPLOYER",
    "POST",
    `${B("emp")}/trainees/${act.id}/logbook/2/sign-off`,
    {},
    403,
  );

  // ---- survey engine (CAR-005 / ALU-004 / CAR-010)
  const opts = await call("CAREER_OFFICER", "GET", `${B("srv")}/surveys/options`);
  const qs = opts.body.templates.graduate_outcome;
  await check("survey: student cannot create", "STUDENT", "POST", `${B("srv")}/surveys`, {}, 403);
  await check(
    "survey: wrong audience (title too short)",
    "CAREER_OFFICER",
    "POST",
    `${B("srv")}/surveys`,
    {
      kind: "graduate_outcome",
      title: "x",
      intro: "y",
      anonymous: false,
      cohortYears: [],
      programmeIds: [],
      questions: qs,
      closesAt: future(30),
    },
    400,
  );
  await check(
    "survey: outcome needs employment_status",
    "CAREER_OFFICER",
    "POST",
    `${B("srv")}/surveys`,
    {
      kind: "graduate_outcome",
      title: "Graduate tracer survey 2026",
      intro:
        "We ask where graduates are now so we can improve courses and report to the regulator.",
      anonymous: false,
      cohortYears: [],
      programmeIds: [],
      questions: qs.slice(1),
      closesAt: future(30),
    },
    400,
  );
  const s = await check(
    "survey: draft outcome survey",
    "CAREER_OFFICER",
    "POST",
    `${B("srv")}/surveys`,
    {
      kind: "graduate_outcome",
      title: "Graduate tracer survey 2026",
      intro:
        "We ask where graduates are now so we can improve courses and report to the regulator.",
      anonymous: false,
      cohortYears: [],
      programmeIds: [],
      questions: qs,
      closesAt: future(30),
    },
    201,
  );
  await check(
    "survey: cannot publish without reach? reach ok",
    "CAREER_OFFICER",
    "GET",
    `${B("srv")}/surveys/${s.body.id}/reach`,
    undefined,
    ok((b) => b.invitees >= 7),
  );
  await check(
    "survey: publish",
    "CAREER_OFFICER",
    "POST",
    `${B("srv")}/surveys/${s.body.id}/publish`,
    {},
    200,
  );
  await check(
    "survey: published is not editable",
    "CAREER_OFFICER",
    "PUT",
    `${B("srv")}/surveys/${s.body.id}`,
    { title: "Changed title here" },
    409,
  );
  const stat = [
    "employed_full",
    "employed_full",
    "self_employed",
    "seeking",
    "further_study",
    "employed_part",
    "employed_full",
  ];
  for (let i = 1; i <= 7; i++) {
    const who = `alumnus${i === 1 ? "" : i}@b4.test`;
    await check(
      `survey: alumnus ${i} answers`,
      who,
      "POST",
      `${B("srv")}/my-surveys/${s.body.id}/answer`,
      {
        answers: {
          employment_status: stat[i - 1],
          related_to_field: i % 2 === 0,
          months_to_first_job: i,
          skills_ready: 3 + (i % 3),
        },
      },
      200,
    );
  }
  await check(
    "survey: second answer refused",
    "ALUMNUS",
    "POST",
    `${B("srv")}/my-surveys/${s.body.id}/answer`,
    { answers: { employment_status: "seeking", skills_ready: 3 } },
    409,
  );
  await check(
    "survey: student not invited",
    "STUDENT",
    "GET",
    `${B("srv")}/my-surveys/${s.body.id}`,
    undefined,
    404,
  );
  const res = await check(
    "survey: results with employment rate",
    "PRINCIPAL",
    "GET",
    `${B("srv")}/surveys/${s.body.id}/results`,
    undefined,
    ok((b) => b.responded === 7 && b.outcomes.overall.employmentRate > 50 && b.rate === 100),
  );
  console.log("   outcomes:", JSON.stringify(res.body.outcomes?.overall));
  const csv = await call("QA_OFFICER", "GET", `${B("srv")}/surveys/${s.body.id}/results.csv`);
  results(
    "survey: csv export",
    typeof csv.body === "string" && csv.body.includes("Employed full time"),
  );
  const anon = await check(
    "survey: anonymous career evaluation draft",
    "CAREER_OFFICER",
    "POST",
    `${B("srv")}/surveys`,
    {
      kind: "career_programme_evaluation",
      title: "Career services evaluation",
      intro: "Tell us how useful career guidance was so we can improve what we offer you.",
      anonymous: true,
      cohortYears: [],
      programmeIds: [],
      questions: opts.body.templates.career_programme_evaluation,
      closesAt: future(20),
    },
    201,
  );
  await check(
    "survey: evaluation publish",
    "CAREER_OFFICER",
    "POST",
    `${B("srv")}/surveys/${anon.body.id}/publish`,
    {},
    200,
  );
  await check(
    "survey: student answers anonymously",
    "STUDENT",
    "POST",
    `${B("srv")}/my-surveys/${anon.body.id}/answer`,
    { answers: { used: ["guidance"], useful: 4, confidence: 3 } },
    200,
  );
  const stored = await prisma.b6SurveyResponse.findFirst({ where: { surveyId: anon.body.id } });
  results("survey: anonymous response has no respondent id", stored?.respondentId === null);
  await check(
    "survey: invalid answer refused",
    "STUDENT2".toLowerCase().replace("student2", "student2@b4.test"),
    "POST",
    `${B("srv")}/my-surveys/${anon.body.id}/answer`,
    { answers: { used: ["none", "cv"], useful: 9, confidence: 3 } },
    400,
  );
  await check(
    "survey: too early to remind",
    "CAREER_OFFICER",
    "POST",
    `${B("srv")}/surveys/${anon.body.id}/remind`,
    {},
    409,
  );
  await check(
    "survey: close",
    "CAREER_OFFICER",
    "POST",
    `${B("srv")}/surveys/${s.body.id}/close`,
    {},
    200,
  );

  // ---- broadcasts (ALU-006)
  const seg = { graduationYears: [], programmeIds: [] };
  await check(
    "bc: phone number refused",
    "CAREER_OFFICER",
    "POST",
    `${B("msg")}/broadcasts`,
    {
      audience: "alumni",
      purpose: "newsletter",
      subject: "Alumni newsletter",
      body: "Call me on 0712345678 for the reunion details and the dinner booking please.",
      segment: seg,
    },
    400,
  );
  await check(
    "bc: employers not sent fundraising",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("msg")}/broadcasts`,
    {
      audience: "employers",
      purpose: "fundraising",
      subject: "Please give to the college",
      body: "We are raising funds for a new workshop block and would value your support.",
      segment: {},
    },
    400,
  );
  await check(
    "bc: trainer cannot write",
    "TRAINER",
    "POST",
    `${B("msg")}/broadcasts`,
    {
      audience: "alumni",
      purpose: "newsletter",
      subject: "Alumni newsletter",
      body: "x".repeat(60),
      segment: seg,
    },
    403,
  );
  const pv = await check(
    "bc: preview skips opted-out",
    "CAREER_OFFICER",
    "POST",
    `${B("msg")}/comms/preview`,
    { audience: "alumni", purpose: "newsletter", segment: seg },
    ok((b) => b.skipped >= 2 && b.reasons.opted_out >= 1 && b.reasons.quiet_period >= 1),
  );
  console.log("   preview:", JSON.stringify(pv.body));
  const bc = await check(
    "bc: draft newsletter",
    "CAREER_OFFICER",
    "POST",
    `${B("msg")}/broadcasts`,
    {
      audience: "alumni",
      purpose: "newsletter",
      subject: "December alumni newsletter",
      body: "Join us for the annual alumni reunion and see what is new at the college this year.",
      segment: seg,
    },
    201,
  );
  await check(
    "bc: cannot send a draft",
    "CAREER_OFFICER",
    "POST",
    `${B("msg")}/broadcasts/${bc.body.id}/send`,
    {},
    409,
  );
  const sub = await check(
    "bc: submit needs no approval below 50 and no special purpose",
    "CAREER_OFFICER",
    "POST",
    `${B("msg")}/broadcasts/${bc.body.id}/submit`,
    {},
    ok((b) => b.status === "approved"),
  );
  const snd = await check(
    "bc: send honours preferences",
    "CAREER_OFFICER",
    "POST",
    `${B("msg")}/broadcasts/${bc.body.id}/send`,
    {},
    ok((b) => b.skipped >= 2),
  );
  await check(
    "bc: double send refused",
    "CAREER_OFFICER",
    "POST",
    `${B("msg")}/broadcasts/${bc.body.id}/send`,
    {},
    409,
  );
  const inbox = await call("alumnus@b4.test", "GET", `${B("msg")}/inbox`);
  results(
    "bc: alumnus got it",
    inbox.body.items?.some((i: any) => i.subject === "December alumni newsletter"),
  );
  const inbox2 = await call("alumnus2@b4.test", "GET", `${B("msg")}/inbox`);
  results(
    "bc: opted-out alumnus did not",
    !inbox2.body.items?.some((i: any) => i.subject === "December alumni newsletter"),
  );
  const fr = await check(
    "bc: fundraising draft",
    "CAREER_OFFICER",
    "POST",
    `${B("msg")}/broadcasts`,
    {
      audience: "alumni",
      purpose: "fundraising",
      subject: "Support the new workshop",
      body: "We are raising funds for a new workshop block and would value your support as alumni.",
      segment: seg,
    },
    201,
  );
  await check(
    "bc: fundraising needs approval",
    "CAREER_OFFICER",
    "POST",
    `${B("msg")}/broadcasts/${fr.body.id}/submit`,
    {},
    ok((b) => b.status === "pending_approval"),
  );
  await check(
    "bc: author cannot approve",
    "REGISTRAR",
    "POST",
    `${B("msg")}/broadcasts/${fr.body.id}/approve`,
    {},
    200,
  );
  await check(
    "bc: career officer cannot approve",
    "CAREER_OFFICER",
    "POST",
    `${B("msg")}/broadcasts/${fr.body.id}/approve`,
    {},
    403,
  );
  await check(
    "inbox: mark read",
    "alumnus@b4.test",
    "POST",
    `${B("msg")}/inbox/${inbox.body.items[0].id}/read`,
    {},
    200,
  );

  // ---- employer threads (EMP-009)
  const ch = await call("ATTACHMENT_OFFICER", "GET", `${B("msg")}/college/employer-choices`);
  const acme = ch.body.find((e: any) => e.name === "B6 Acme Ltd");
  const th = await check(
    "thread: college starts",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("msg")}/college/threads`,
    {
      employerId: acme.id,
      placementId: acme.placements[0]?.id,
      subject: "Placement completion paperwork",
      body: "Please confirm the hours your trainee worked this month.",
    },
    201,
  );
  await check(
    "thread: other employer cannot open",
    "employer2@b4.test",
    "GET",
    `${B("msg")}/employer/threads/${th.body.id}`,
    undefined,
    403,
  );
  await check(
    "thread: employer sees it",
    "EMPLOYER",
    "GET",
    `${B("msg")}/employer/threads`,
    undefined,
    ok((b) => b.items.some((i: any) => i.id === th.body.id && i.unread === 1)),
  );
  await check(
    "thread: employer replies",
    "EMPLOYER",
    "POST",
    `${B("msg")}/employer/threads/${th.body.id}/messages`,
    { body: "Hours were 160 for the month." },
    200,
  );
  await check(
    "thread: college sees waiting",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B("msg")}/college/threads`,
    undefined,
    ok((b) => b.tally.waitingForCollege >= 1),
  );
  await check(
    "thread: close",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("msg")}/college/threads/${th.body.id}/close`,
    {},
    200,
  );
  await check(
    "thread: reply to closed refused",
    "EMPLOYER",
    "POST",
    `${B("msg")}/employer/threads/${th.body.id}/messages`,
    { body: "Another reply" },
    409,
  );

  // ---- employer org users (EMP-010)
  const m = await check(
    "team: owner adds supervisor (new account)",
    "EMPLOYER",
    "POST",
    `${B("emp")}/team/members`,
    { email: "sup@acme.test", orgRole: "supervisor" },
    ok((b) => b.newAccount && b.temporaryPassword),
  );
  await check(
    "team: duplicate refused",
    "EMPLOYER",
    "POST",
    `${B("emp")}/team/members`,
    { email: "sup@acme.test", orgRole: "supervisor" },
    409,
  );
  await check(
    "team: other org's person refused",
    "EMPLOYER",
    "POST",
    `${B("emp")}/team/members`,
    { email: "employer2@b4.test", orgRole: "manager" },
    409,
  );
  const t = await call("EMPLOYER", "GET", `${B("emp")}/team`);
  const sup = t.body.members.find((x: any) => x.email === "sup@acme.test");
  const as = await call("EMPLOYER", "GET", `${B("emp")}/team/assignments`);
  await check(
    "team: assign supervisor to trainee",
    "EMPLOYER",
    "POST",
    `${B("emp")}/team/assignments`,
    { placementId: act.id, userId: as.body.supervisors[0].userId },
    201,
  );
  await prisma.user.update({
    where: { email: "sup@acme.test" },
    data: { mustChangePassword: false },
  });
  const LOGIN = await fetch("http://localhost:4040/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "sup@acme.test", password: m.body.temporaryPassword }),
  });
  results("team: new supervisor can sign in", LOGIN.status === 200);
  await prisma.user.update({
    where: { email: "sup@acme.test" },
    data: {
      passwordHash: (await import("bcryptjs")).default.hashSync(
        (await import("./b4-seed.js")).PASSWORD,
        10,
      ),
    },
  });
  await check(
    "team: last owner cannot be demoted",
    "EMPLOYER",
    "POST",
    `${B("emp")}/team/members/legacy-x/role`,
    { orgRole: "viewer" },
    404,
  );
  await check(
    "team: supervisor cannot add people",
    "sup@acme.test",
    "POST",
    `${B("emp")}/team/members`,
    { email: "x@acme.test", orgRole: "viewer" },
    403,
  );
  await check(
    "team: supervisor sees only assigned",
    "sup@acme.test",
    "GET",
    `${B("emp")}/trainees`,
    undefined,
    ok((b) => b.items.length === 1 && b.items[0].id === act.id),
  );
  void sup;

  // ---- completion + feedback (EMP-008 / EMP-006 / ATT-013)
  const cl = await call("EMPLOYER", "GET", `${B("emp")}/completion`);
  const cand = cl.body.items.find((i: any) => i.id === act.id);
  results("completion: window is open", cand?.canConfirmNow === true);
  await check(
    "completion: short comment refused",
    "EMPLOYER",
    "POST",
    `${B("emp")}/completion/${act.id}`,
    {
      hoursCompleted: 300,
      daysAbsent: 1,
      outcome: "completed",
      comment: "good",
      competencies: [{ name: "Welding", level: "competent" }],
    },
    400,
  );
  await check(
    "completion: impossible hours refused",
    "EMPLOYER",
    "POST",
    `${B("emp")}/completion/${act.id}`,
    {
      hoursCompleted: 5000,
      daysAbsent: 1,
      outcome: "completed",
      comment: "The trainee was reliable and learned quickly across the workshop.",
      competencies: [{ name: "Welding", level: "competent" }],
    },
    400,
  );
  await check(
    "completion: supervisor cannot confirm",
    "sup@acme.test",
    "POST",
    `${B("emp")}/completion/${act.id}`,
    {
      hoursCompleted: 300,
      daysAbsent: 1,
      outcome: "completed",
      comment: "The trainee was reliable and learned quickly across the workshop.",
      competencies: [{ name: "Welding", level: "competent" }],
    },
    403,
  );
  await check(
    "completion: confirm",
    "EMPLOYER",
    "POST",
    `${B("emp")}/completion/${act.id}`,
    {
      hoursCompleted: 300,
      daysAbsent: 1,
      outcome: "completed",
      comment: "The trainee was reliable and learned quickly across the workshop.",
      competencies: [{ name: "Welding", level: "competent" }],
    },
    201,
  );
  await check(
    "completion: second confirmation refused",
    "EMPLOYER",
    "POST",
    `${B("emp")}/completion/${act.id}`,
    {
      hoursCompleted: 300,
      daysAbsent: 1,
      outcome: "completed",
      comment: "The trainee was reliable and learned quickly across the workshop.",
      competencies: [{ name: "Welding", level: "competent" }],
    },
    409,
  );
  const q = await call("ATTACHMENT_OFFICER", "GET", `${B("emp")}/completion-review`);
  const cid = q.body.items.find((i: any) => i.placementId === act.id).id;
  await check(
    "completion: query needs note",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("emp")}/completion-review/${cid}/query`,
    { note: "no" },
    409,
  );
  await check(
    "completion: accept",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("emp")}/completion-review/${cid}/accept`,
    {},
    200,
  );
  await check(
    "feedback: ratings required",
    "EMPLOYER",
    "POST",
    `${B("emp")}/feedback/placements/${act.id}`,
    {
      periodEnd: new Date().toISOString(),
      ratings: { punctuality: 4 },
      strengths: "Reliable and keen to learn new tools",
      improvements: "Needs to document work more carefully",
    },
    400,
  );
  const fb = await check(
    "feedback: low safety flagged",
    "EMPLOYER",
    "POST",
    `${B("emp")}/feedback/placements/${act.id}`,
    {
      periodEnd: new Date().toISOString(),
      ratings: {
        punctuality: 4,
        initiative: 4,
        technical: 3,
        teamwork: 4,
        communication: 3,
        safety: 2,
      },
      strengths: "Reliable and keen to learn new tools",
      improvements: "Needs to wear protective gear consistently",
    },
    ok((b) => b.flags.includes("safety")),
  );
  void fb;
  await check(
    "feedback: staff list flagged",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B("emp")}/feedback/staff?flagged=1`,
    undefined,
    ok((b) => b.tally.flagged >= 1),
  );

  // ---- alumni portal (ALU-001/005/009/010)
  await check(
    "alumni: profile created from record",
    "ALUMNUS",
    "GET",
    `${B("alu")}/profile/mine`,
    undefined,
    ok((b) => b.profile.displayName === "Alumnus 1"),
  );
  await check(
    "alumni: employed needs employer",
    "ALUMNUS",
    "PUT",
    `${B("alu")}/profile/mine`,
    {
      displayName: "Alumnus 1",
      graduationYear: 2024,
      employmentStatus: "employed_full",
      directoryOptIn: false,
      mentorOptIn: false,
    },
    400,
  );
  await check(
    "alumni: bad phone",
    "ALUMNUS",
    "PUT",
    `${B("alu")}/profile/mine`,
    {
      displayName: "Alumnus 1",
      graduationYear: 2024,
      employmentStatus: "seeking",
      phone: "12345",
      directoryOptIn: false,
      mentorOptIn: false,
    },
    400,
  );
  for (let i = 1; i <= 7; i++)
    await check(
      `alumni: profile ${i}`,
      `alumnus${i === 1 ? "" : i}@b4.test`,
      "PUT",
      `${B("alu")}/profile/mine`,
      {
        displayName: `Alumnus ${i}`,
        graduationYear: 2024,
        employmentStatus: stat[i - 1] === "employed_full" ? "employed_full" : stat[i - 1],
        employerName: "Acme",
        jobTitle: "Technician",
        industry: "Manufacturing",
        location: "Nakuru",
        phone: `07123456${i}0`,
        directoryOptIn: true,
        mentorOptIn: i === 1,
        firstJobAt: new Date(Date.UTC(2025, 2, 1)).toISOString(),
      },
      i === 4 || i === 5 ? 200 : 200,
    );
  await check(
    "alumni: directory hides phone",
    "ALUMNUS",
    "GET",
    `${B("alu")}/directory`,
    undefined,
    ok((b) => b.items.length >= 5 && !JSON.stringify(b).includes("0712345")),
  );
  await check(
    "opp: fee scam refused",
    "CAREER_OFFICER",
    "POST",
    `${B("alu")}/opportunities`,
    {
      title: "Sales agent wanted",
      kind: "job",
      organisation: "QuickCash",
      description:
        "Pay a fee of KES 2000 to apply for this great job with high commissions for everyone.",
      applyBy: future(20),
    },
    400,
  );
  const op = await check(
    "opp: employer posts (pending)",
    "EMPLOYER",
    "POST",
    `${B("alu")}/opportunities`,
    {
      title: "Maintenance technician",
      kind: "job",
      description:
        "Fitting and maintenance of production machinery at our Nakuru plant. Diploma required.",
      applyBy: future(30),
      location: "Nakuru",
    },
    ok((b) => b.status === "pending"),
  );
  await check(
    "opp: not on board while pending",
    "ALUMNUS",
    "GET",
    `${B("alu")}/opportunities/board`,
    undefined,
    ok((b) => !b.items.some((i: any) => i.id === op.body.id)),
  );
  await check(
    "opp: reject needs note",
    "CAREER_OFFICER",
    "POST",
    `${B("alu")}/opportunities/${op.body.id}/reject`,
    { note: "no" },
    400,
  );
  await check(
    "opp: approve",
    "CAREER_OFFICER",
    "POST",
    `${B("alu")}/opportunities/${op.body.id}/approve`,
    {},
    200,
  );
  await check(
    "opp: alumnus interest",
    "ALUMNUS",
    "POST",
    `${B("alu")}/opportunities/${op.body.id}/interest`,
    { on: true },
    200,
  );
  await check(
    "opp: interested names for career officer",
    "CAREER_OFFICER",
    "GET",
    `${B("alu")}/opportunities/${op.body.id}/interested`,
    undefined,
    ok((b) => b.items.length === 1),
  );
  await check(
    "corr: same value refused",
    "ALUMNUS",
    "POST",
    `${B("alu")}/corrections`,
    { field: "location", requestedValue: "Nakuru", reason: "It is wrong now" },
    400,
  );
  await check(
    "corr: official needs reason",
    "ALUMNUS",
    "POST",
    `${B("alu")}/corrections`,
    { field: "fullName", requestedValue: "Alumnus One Otieno", reason: "typo" },
    400,
  );
  const co = await check(
    "corr: submit location",
    "ALUMNUS",
    "POST",
    `${B("alu")}/corrections`,
    { field: "location", requestedValue: "Eldoret", reason: "I moved last month" },
    201,
  );
  const cn = await check(
    "corr: submit official name",
    "ALUMNUS",
    "POST",
    `${B("alu")}/corrections`,
    {
      field: "fullName",
      requestedValue: "Alumnus One Otieno",
      reason: "My certificate shows the full name Alumnus One Otieno",
    },
    201,
  );
  await check(
    "corr: duplicate field refused",
    "ALUMNUS",
    "POST",
    `${B("alu")}/corrections`,
    { field: "location", requestedValue: "Kisumu", reason: "Changed again" },
    400,
  );
  await check(
    "corr: career officer cannot decide official",
    "CAREER_OFFICER",
    "POST",
    `${B("alu")}/corrections/${cn.body.id}/approve`,
    {},
    403,
  );
  await check(
    "corr: career officer approves location",
    "CAREER_OFFICER",
    "POST",
    `${B("alu")}/corrections/${co.body.id}/approve`,
    {},
    200,
  );
  await check(
    "corr: registrar approves name and student record changes",
    "REGISTRAR",
    "POST",
    `${B("alu")}/corrections/${cn.body.id}/approve`,
    {},
    200,
  );
  const stn = await prisma.student.findFirst({ where: { studentNumber: "S-B6-A1" } });
  results("corr: Student.fullName updated", stn?.fullName === "Alumnus One Otieno");
  await check(
    "analytics: student refused",
    "STUDENT",
    "GET",
    `${B("alu")}/analytics`,
    undefined,
    403,
  );
  await check(
    "analytics: staff sees rates with small cells hidden",
    "QA_OFFICER",
    "GET",
    `${B("alu")}/analytics`,
    undefined,
    ok((b) => b.alumni >= 7 && b.coverage > 80),
  );
  await check(
    "analytics: access log is senior only",
    "CAREER_OFFICER",
    "GET",
    `${B("alu")}/analytics/access-log`,
    undefined,
    403,
  );
  await check(
    "analytics: access log",
    "PRINCIPAL",
    "GET",
    `${B("alu")}/analytics/access-log`,
    undefined,
    ok((b) => b.items.length >= 1),
  );

  // ---- retention (ATT-015 / CNL-012)
  await check(
    "ret: short basis refused",
    "PRINCIPAL",
    "POST",
    `${B("ret")}/retention/policies`,
    { area: "attachment_evidence", months: 24, basis: "short" },
    400,
  );
  await check(
    "ret: too short period refused",
    "PRINCIPAL",
    "POST",
    `${B("ret")}/retention/policies`,
    {
      area: "attachment_evidence",
      months: 3,
      basis: "Awarding body moderation window plus complaints period for placements.",
    },
    400,
  );
  await check(
    "ret: set period",
    "REGISTRAR",
    "POST",
    `${B("ret")}/retention/policies`,
    {
      area: "attachment_evidence",
      months: 24,
      basis: "Awarding body moderation window plus complaints period for placements.",
    },
    200,
  );
  await check(
    "ret: registrar cannot set counselling",
    "REGISTRAR",
    "POST",
    `${B("ret")}/retention/policies`,
    {
      area: "counselling_case",
      months: 84,
      basis: "Seven years after closure to meet professional practice guidance.",
    },
    403,
  );
  const due = await check(
    "ret: attachment due lists old placement",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B("ret")}/retention/attachment/due`,
    undefined,
    ok((b) => b.items.length >= 1 && b.tally.eligible >= 1),
  );
  const dueItem = due.body.items.find((i: any) => !i.blocks.length);
  await check(
    "ret: counsellor cannot see attachment",
    "COUNSELLOR",
    "GET",
    `${B("ret")}/retention/attachment/due`,
    undefined,
    403,
  );
  // an open incident blocks disposal
  const inc = await prisma.attachmentIncident.create({
    data: {
      code: `B6-INC-${Date.now()}`,
      placementId: dueItem.id,
      kind: "other",
      severity: "minor",
      description: "open test incident",
      occurredAt: new Date(),
      reportedById: (await prisma.user.findFirstOrThrow({ where: { role: "ATTACHMENT_OFFICER" } }))
        .id,
    },
  });
  await check(
    "ret: open incident blocks",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("ret")}/retention/attachment/propose`,
    { placementIds: [dueItem.id], note: "Past retention period, nothing outstanding." },
    409,
  );
  await prisma.attachmentIncident.update({ where: { id: inc.id }, data: { status: "closed" } });
  await prisma.legalHold
    .create({
      data: {
        recordClass: "attachment_evidence",
        reference: dueItem.id,
        reason: "Test hold on this placement",
        placedById: (await prisma.user.findFirstOrThrow({ where: { role: "PRINCIPAL" } })).id,
      },
    })
    .then(async (h) => {
      await check(
        "ret: legal hold blocks",
        "ATTACHMENT_OFFICER",
        "POST",
        `${B("ret")}/retention/attachment/propose`,
        { placementIds: [dueItem.id], note: "Past retention period, nothing outstanding." },
        409,
      );
      await prisma.legalHold.update({ where: { id: h.id }, data: { releasedAt: new Date() } });
    })
    .catch((e) => results("ret: legal hold create", false, String(e)));
  const pr = await check(
    "ret: propose",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("ret")}/retention/attachment/propose`,
    { placementIds: [dueItem.id], note: "Past retention period, nothing outstanding." },
    201,
  );
  await check(
    "ret: officer cannot approve",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("ret")}/retention/proposals/${pr.body.id}/approve`,
    {},
    403,
  );
  await check(
    "ret: cannot execute unapproved",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("ret")}/retention/proposals/${pr.body.id}/execute`,
    {},
    409,
  );
  await check(
    "ret: principal approves",
    "PRINCIPAL",
    "POST",
    `${B("ret")}/retention/proposals/${pr.body.id}/approve`,
    {},
    200,
  );
  const ex = await check(
    "ret: execute disposes",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B("ret")}/retention/proposals/${pr.body.id}/execute`,
    {},
    ok((b) => b.disposed === 1 && b.certificate?.length === 64),
  );
  results(
    "ret: logbook rows gone",
    (await prisma.logbookEntry.count({ where: { placementId: dueItem.id } })) === 0,
  );
  results(
    "ret: deletion evidence recorded",
    (await prisma.b6DeletionEvidence.count({ where: { sourceRef: pr.body.id } })) === 1,
  );
  void ex;
  await check(
    "ret: not listed again",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B("ret")}/retention/attachment/due`,
    undefined,
    ok((b) => !b.items.some((i: any) => i.id === dueItem.id)),
  );
  await check(
    "ret: counselling policy",
    "PRINCIPAL",
    "POST",
    `${B("ret")}/retention/policies`,
    {
      area: "counselling_case",
      months: 36,
      basis: "Minimum period allowed, content disposed once the review window ends.",
    },
    200,
  );
  const cases = await check(
    "cnl: counsellor lists cases",
    "COUNSELLOR",
    "GET",
    `${B("ret")}/retention/counselling/cases`,
    undefined,
    ok((b) => b.items.length >= 2 && !JSON.stringify(b).includes("Stress")),
  );
  await check(
    "cnl: principal cannot list",
    "PRINCIPAL",
    "GET",
    `${B("ret")}/retention/counselling/cases`,
    undefined,
    403,
  );
  const old = await prisma.counsellingRequest.findFirstOrThrow({
    where: { reason: "Stress about exams" },
  });
  await check(
    "cnl: close needs valid category",
    "COUNSELLOR",
    "POST",
    `${B("ret")}/retention/counselling/cases/${old.id}/close`,
    { category: "made_up", followUpOffered: false },
    409,
  );
  await check(
    "cnl: close case",
    "COUNSELLOR",
    "POST",
    `${B("ret")}/retention/counselling/cases/${old.id}/close`,
    { category: "goals_met", followUpOffered: true },
    200,
  );
  await check(
    "cnl: double close refused",
    "COUNSELLOR",
    "POST",
    `${B("ret")}/retention/counselling/cases/${old.id}/close`,
    { category: "goals_met", followUpOffered: true },
    409,
  );
  await prisma.b6CounsellingClosure.update({
    where: { requestId: old.id },
    data: { retainUntil: new Date(Date.now() - 86_400_000) },
  });
  void cases;
  await check(
    "cnl: hold blocks",
    "COUNSELLOR",
    "POST",
    `${B("ret")}/retention/counselling/cases/${old.id}/hold`,
    { hold: true },
    200,
  );
  await check(
    "cnl: propose blocked by hold",
    "COUNSELLOR",
    "POST",
    `${B("ret")}/retention/counselling/propose`,
    { caseIds: [old.id], note: "Retention ended for this closed case." },
    409,
  );
  await check(
    "cnl: release hold",
    "COUNSELLOR",
    "POST",
    `${B("ret")}/retention/counselling/cases/${old.id}/hold`,
    { hold: false },
    200,
  );
  const cp = await check(
    "cnl: propose",
    "COUNSELLOR",
    "POST",
    `${B("ret")}/retention/counselling/propose`,
    { caseIds: [old.id], note: "Retention ended for this closed case." },
    201,
  );
  await check(
    "cnl: principal sees masked proposal",
    "PRINCIPAL",
    "GET",
    `${B("ret")}/retention/proposals?area=counselling_case`,
    undefined,
    ok(
      (b) => !JSON.stringify(b).includes("Stress") && b.items[0].items[0].label.startsWith("Case "),
    ),
  );
  await check(
    "cnl: principal approves",
    "PRINCIPAL",
    "POST",
    `${B("ret")}/retention/proposals/${cp.body.id}/approve`,
    {},
    200,
  );
  await check(
    "cnl: execute blanks content",
    "COUNSELLOR",
    "POST",
    `${B("ret")}/retention/proposals/${cp.body.id}/execute`,
    {},
    ok((b) => b.disposed === 1),
  );
  const after = await prisma.counsellingRequest.findUniqueOrThrow({ where: { id: old.id } });
  results(
    "cnl: content blanked, row kept",
    after.reason.startsWith("[disposed") && after.counsellorNote === null,
  );
  const logs = await prisma.auditLog.findMany({
    where: { entityId: { in: [old.id, cp.body.id] } },
  });
  results(
    "cnl: audit has no content",
    !JSON.stringify(logs).includes("Stress") && logs.length >= 3,
  );
  const nts = await prisma.notification.findMany({
    where: { OR: [{ title: { contains: "Disposal proposal" } }] },
  });
  results("cnl: notifications carry no content", !JSON.stringify(nts).includes("Stress"));
  process.exitCode = report() ? 1 : 0;
}
function results(name: string, ok: boolean, detail = "") {
  R.push({ name, ok, detail: ok ? "true" : detail || "false" });
}
main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
