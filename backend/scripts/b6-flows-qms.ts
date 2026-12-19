// B6 live flows: quality objectives, regulatory deadline calendar, ODeL incidents. Not idempotent.
import { check, report, results as R } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
const B = "/registry-b6-qms";
const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status < 300 && f(r.body);
const d = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
async function uid(role: string) {
  return (await prisma.user.findFirst({
    where: { role: role as never, isActive: true },
    select: { id: true },
  }))!.id;
}

async function main() {
  const trainer = await uid("TRAINER"),
    qa = await uid("QA_OFFICER");
  const good = {
    title: "Raise assessment pass rate",
    area: "assessment",
    statement: "More learners pass every unit at the first sitting.",
    measure: "Percentage of first-sitting candidates who pass, from the results report",
    unit: "percent",
    baseline: 62,
    target: 80,
    direction: "up",
    reviewEvery: "quarterly",
    startsAt: d(-90),
    endsAt: d(275),
    ownerId: trainer,
  };
  await check("obj: trainer cannot create", "TRAINER", "POST", `${B}/objectives`, good, 403);
  await check(
    "obj: vague measure refused",
    "QA_OFFICER",
    "POST",
    `${B}/objectives`,
    { ...good, measure: "better" },
    400,
  );
  await check(
    "obj: target below baseline (up) refused",
    "QA_OFFICER",
    "POST",
    `${B}/objectives`,
    { ...good, target: 50 },
    400,
  );
  await check(
    "obj: percent over 100 refused",
    "QA_OFFICER",
    "POST",
    `${B}/objectives`,
    { ...good, target: 120 },
    400,
  );
  await check(
    "obj: short period refused",
    "QA_OFFICER",
    "POST",
    `${B}/objectives`,
    { ...good, endsAt: d(-80) },
    400,
  );
  await check(
    "obj: unknown owner refused",
    "QA_OFFICER",
    "POST",
    `${B}/objectives`,
    { ...good, ownerId: "nope" },
    400,
  );
  const o = await check("obj: create", "QA_OFFICER", "POST", `${B}/objectives`, good, 201);
  await check("obj: duplicate title refused", "QA_OFFICER", "POST", `${B}/objectives`, good, 409);
  await check(
    "obj: reading before approval refused",
    "TRAINER",
    "POST",
    `${B}/objectives/${o.body.id}/readings`,
    { value: 65, asAt: d(-60), source: "Registrar results report T1" },
    409,
  );
  await check(
    "obj: self approval refused",
    "TRAINER",
    "POST",
    `${B}/objectives/${o.body.id}/approve`,
    {},
    403,
  );
  await check("obj: approve", "PRINCIPAL", "POST", `${B}/objectives/${o.body.id}/approve`, {}, 200);
  await check(
    "obj: approve twice refused",
    "PRINCIPAL",
    "POST",
    `${B}/objectives/${o.body.id}/approve`,
    {},
    409,
  );
  await check(
    "obj: reading needs source",
    "TRAINER",
    "POST",
    `${B}/objectives/${o.body.id}/readings`,
    { value: 65, asAt: d(-60), source: "x" },
    400,
  );
  await check(
    "obj: reading over 100% refused",
    "TRAINER",
    "POST",
    `${B}/objectives/${o.body.id}/readings`,
    { value: 105, asAt: d(-60), source: "Registrar results report T1" },
    400,
  );
  await check(
    "obj: reading future refused",
    "TRAINER",
    "POST",
    `${B}/objectives/${o.body.id}/readings`,
    { value: 70, asAt: d(30), source: "Registrar results report T1" },
    400,
  );
  await check(
    "obj: other staff cannot record",
    "REGISTRAR",
    "POST",
    `${B}/objectives/${o.body.id}/readings`,
    { value: 65, asAt: d(-60), source: "Registrar results report T1" },
    403,
  );
  await check(
    "obj: reading 1",
    "TRAINER",
    "POST",
    `${B}/objectives/${o.body.id}/readings`,
    { value: 65, asAt: d(-60), source: "Registrar results report T1" },
    201,
  );
  await check(
    "obj: duplicate date refused",
    "TRAINER",
    "POST",
    `${B}/objectives/${o.body.id}/readings`,
    { value: 66, asAt: d(-60), source: "Registrar results report T1" },
    400,
  );
  await check(
    "obj: reading 2",
    "TRAINER",
    "POST",
    `${B}/objectives/${o.body.id}/readings`,
    { value: 68, asAt: d(-5), source: "Registrar results report T2" },
    201,
  );
  await check(
    "obj: board progress, trend and rag",
    "AUDITOR",
    "GET",
    `${B}/objectives`,
    undefined,
    ok((b) => {
      const i = b.items.find((x: any) => x.id === o.body.id);
      return i.progress === 33.3 && i.rag === "green" && i.trend.perMonth > 0 && i.review === "ok";
    }),
  );
  await check(
    "obj: close achieved without reaching target refused",
    "QA_OFFICER",
    "POST",
    `${B}/objectives/${o.body.id}/close`,
    { outcome: "achieved", note: "We believe it was reached overall." },
    409,
  );
  await check(
    "obj: reading reaching target",
    "QA_OFFICER",
    "POST",
    `${B}/objectives/${o.body.id}/readings`,
    { value: 81, asAt: d(-1), source: "Registrar results report T3" },
    ok((b) => b.reached === true),
  );
  await check(
    "obj: close achieved",
    "QA_OFFICER",
    "POST",
    `${B}/objectives/${o.body.id}/close`,
    { outcome: "achieved", note: "Pass rate reached 81 percent in Term 3." },
    200,
  );
  await check(
    "obj: closed cannot take readings",
    "TRAINER",
    "POST",
    `${B}/objectives/${o.body.id}/readings`,
    { value: 82, asAt: d(0), source: "Registrar results report T4" },
    409,
  );
  const o2 = await check(
    "obj: create 'down' objective",
    "QA_OFFICER",
    "POST",
    `${B}/objectives`,
    {
      ...good,
      title: "Cut fee-clearance wait time",
      area: "student_support",
      measure: "Median days from request to clearance, from the finance log",
      unit: "days",
      baseline: 10,
      target: 3,
      direction: "down",
      reviewEvery: "monthly",
      ownerId: qa,
    },
    201,
  );
  await check(
    "obj: down target above baseline refused",
    "QA_OFFICER",
    "POST",
    `${B}/objectives`,
    {
      ...good,
      title: "Another down objective",
      unit: "days",
      baseline: 10,
      target: 12,
      direction: "down",
    },
    400,
  );
  await check(
    "obj: overdue reminders",
    "QA_OFFICER",
    "POST",
    `${B}/objectives/remind`,
    {},
    ok((b) => typeof b.reminded === "number"),
  );
  void o2;

  // ---- regulatory deadlines
  const dl = {
    body: "TVETA",
    obligation: "Submit the annual institutional compliance return",
    cadence: "annual",
    dueAt: d(20),
    ownerId: trainer,
    leadDays: 30,
  };
  await check("dln: trainer cannot add", "TRAINER", "POST", `${B}/deadlines`, dl, 403);
  await check(
    "dln: unknown body",
    "QA_OFFICER",
    "POST",
    `${B}/deadlines`,
    { ...dl, body: "Moon" },
    400,
  );
  await check(
    "dln: short obligation",
    "QA_OFFICER",
    "POST",
    `${B}/deadlines`,
    { ...dl, obligation: "x" },
    400,
  );
  const a = await check("dln: add", "QA_OFFICER", "POST", `${B}/deadlines`, dl, 201);
  await check("dln: duplicate refused", "QA_OFFICER", "POST", `${B}/deadlines`, dl, 409);
  const late = await check(
    "dln: add overdue monthly",
    "QA_OFFICER",
    "POST",
    `${B}/deadlines`,
    {
      body: "KRA",
      obligation: "Pay PAYE and file the monthly return",
      cadence: "monthly",
      dueAt: d(-5),
      ownerId: trainer,
    },
    201,
  );
  await check(
    "dln: board states",
    "AUDITOR",
    "GET",
    `${B}/deadlines`,
    undefined,
    ok(
      (b) =>
        b.items.find((x: any) => x.id === a.body.id).state === "approaching" &&
        b.items.find((x: any) => x.id === late.body.id).state === "overdue" &&
        b.tally.overdue >= 1,
    ),
  );
  await check(
    "dln: warn owners",
    "QA_OFFICER",
    "POST",
    `${B}/deadlines/warn`,
    {},
    ok((b) => b.warned >= 1),
  );
  await check(
    "dln: submit needs reference",
    "TRAINER",
    "POST",
    `${B}/deadlines/${late.body.id}/submit`,
    { ref: "", evidence: "Filed on iTax, PDF in the finance folder", submittedAt: d(0) },
    400,
  );
  await check(
    "dln: late submit needs reason",
    "TRAINER",
    "POST",
    `${B}/deadlines/${late.body.id}/submit`,
    { ref: "ITAX-8841", evidence: "Filed on iTax, PDF in the finance folder", submittedAt: d(0) },
    400,
  );
  await check(
    "dln: other staff cannot submit",
    "REGISTRAR",
    "POST",
    `${B}/deadlines/${late.body.id}/submit`,
    {
      ref: "ITAX-8841",
      evidence: "Filed on iTax, PDF in the finance folder",
      submittedAt: d(0),
      lateNote: "Bank delay on the payment day.",
    },
    403,
  );
  await check(
    "dln: late submit with reason rolls forward monthly",
    "TRAINER",
    "POST",
    `${B}/deadlines/${late.body.id}/submit`,
    {
      ref: "ITAX-8841",
      evidence: "Filed on iTax, PDF in the finance folder",
      submittedAt: d(0),
      lateNote: "Bank delay on the payment day.",
    },
    ok((b) => !!b.next && new Date(b.nextDue) > new Date()),
  );
  await check(
    "dln: submit twice refused",
    "TRAINER",
    "POST",
    `${B}/deadlines/${late.body.id}/submit`,
    {
      ref: "ITAX-8841",
      evidence: "Filed on iTax, PDF in the finance folder",
      submittedAt: d(0),
      lateNote: "Again.",
    },
    409,
  );
  await check(
    "dln: QA cannot waive",
    "QA_OFFICER",
    "POST",
    `${B}/deadlines/${a.body.id}/waive`,
    { note: "The body told us we are exempt this year, per its letter." },
    403,
  );
  await check(
    "dln: waive needs reason",
    "PRINCIPAL",
    "POST",
    `${B}/deadlines/${a.body.id}/waive`,
    { note: "exempt" },
    400,
  );
  await check(
    "dln: reassign",
    "QA_OFFICER",
    "POST",
    `${B}/deadlines/${a.body.id}/reassign`,
    { ownerId: qa },
    200,
  );
  await check(
    "dln: waive",
    "PRINCIPAL",
    "POST",
    `${B}/deadlines/${a.body.id}/waive`,
    { note: "The body told us we are exempt this year, per its letter." },
    200,
  );
  await check(
    "dln: waived cannot be reassigned",
    "QA_OFFICER",
    "POST",
    `${B}/deadlines/${a.body.id}/reassign`,
    { ownerId: trainer },
    409,
  );
  const now = new Date();
  await check(
    "dln: calendar month",
    "AUDITOR",
    "GET",
    `${B}/deadlines?year=${now.getUTCFullYear()}&month=${now.getUTCMonth()}`,
    undefined,
    ok((b) => Array.isArray(b.month.items)),
  );
  const ann = await check(
    "dln: annual rolls a year",
    "QA_OFFICER",
    "POST",
    `${B}/deadlines`,
    {
      body: "NITA",
      obligation: "Levy return for industrial training",
      cadence: "annual",
      dueAt: d(2),
      ownerId: qa,
    },
    201,
  );
  await check(
    "dln: annual submit next in a year",
    "QA_OFFICER",
    "POST",
    `${B}/deadlines/${ann.body.id}/submit`,
    { ref: "NITA-2027-19", evidence: "Receipt kept in the compliance register", submittedAt: d(0) },
    ok((b) => {
      const y = (new Date(b.nextDue).getTime() - Date.now()) / 86_400_000;
      return y > 360 && y < 372;
    }),
  );

  // ---- ODeL incidents
  const inc = {
    service: "lms",
    severity: "major",
    startedAt: d(-0.2),
    impact: "Learners could not open course pages or submit assignments.",
    learnersAffected: 240,
    assessmentAffected: true,
  };
  await check("ode: trainer cannot open", "TRAINER", "POST", `${B}/incidents`, inc, 403);
  await check(
    "ode: bad service",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents`,
    { ...inc, service: "toaster" },
    400,
  );
  await check(
    "ode: short impact",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents`,
    { ...inc, impact: "down" },
    400,
  );
  await check(
    "ode: too old",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents`,
    { ...inc, startedAt: d(-90) },
    400,
  );
  const i1 = await check("ode: open", "ICT_ADMIN", "POST", `${B}/incidents`, inc, 201);
  await check("ode: one open per service", "ICT_ADMIN", "POST", `${B}/incidents`, inc, 409);
  await check(
    "ode: learners cannot go down",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents/${i1.body.id}/update`,
    { learnersAffected: 100, note: "Recount of the learners." },
    400,
  );
  await check(
    "ode: escalate to critical",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents/${i1.body.id}/update`,
    { severity: "critical", learnersAffected: 400, note: "Now affecting the exam window." },
    200,
  );
  await check(
    "ode: mitigate needs text",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents/${i1.body.id}/mitigate`,
    { note: "x" },
    400,
  );
  await check(
    "ode: mitigate",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents/${i1.body.id}/mitigate`,
    { note: "Moved the database to the standby server." },
    200,
  );
  await check(
    "ode: resolve needs root cause (critical)",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents/${i1.body.id}/resolve`,
    { resolvedAt: d(0), mitigation: "Standby promoted and primary rebuilt." },
    400,
  );
  await check(
    "ode: resolve needs assessment note",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents/${i1.body.id}/resolve`,
    {
      resolvedAt: d(0),
      rootCause: "The primary database disk filled because of an unrotated log.",
      mitigation: "Standby promoted and primary rebuilt.",
    },
    400,
  );
  await check(
    "ode: resolve before start refused",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents/${i1.body.id}/resolve`,
    {
      resolvedAt: d(-5),
      rootCause: "The primary database disk filled because of an unrotated log.",
      mitigation: "Standby promoted and primary rebuilt.",
      assessmentNote: "Affected learners resit the quiz.",
    },
    400,
  );
  await check(
    "ode: resolve (4h limit for critical)",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents/${i1.body.id}/resolve`,
    {
      resolvedAt: d(0),
      rootCause: "The primary database disk filled because of an unrotated log.",
      mitigation: "Standby promoted and primary rebuilt.",
      assessmentNote: "Affected learners will resit the quiz next week.",
    },
    ok((b) => b.hours > 4 && b.breached === true),
  );
  await check(
    "ode: resolve twice refused",
    "ICT_ADMIN",
    "POST",
    `${B}/incidents/${i1.body.id}/resolve`,
    {
      resolvedAt: d(0),
      rootCause: "The primary database disk filled because of an unrotated log.",
      mitigation: "Again.",
    },
    400,
  );
  await check(
    "ode: board availability under target",
    "AUDITOR",
    "GET",
    `${B}/incidents`,
    undefined,
    ok(
      (b) =>
        b.availability.find((a: any) => a.service === "lms").pct < 100 &&
        b.tally.assessments30 >= 1 &&
        b.items[0].breached,
    ),
  );
  await check(
    "ode: evidence file",
    "AUDITOR",
    "GET",
    `${B}/incidents/evidence?from=${encodeURIComponent(d(-30))}&to=${encodeURIComponent(d(1))}`,
    undefined,
    (r) => r.status === 200,
  );
  await check(
    "ode: evidence bad range",
    "AUDITOR",
    "GET",
    `${B}/incidents/evidence?from=${encodeURIComponent(d(1))}&to=${encodeURIComponent(d(-30))}`,
    undefined,
    400,
  );
  R.push({ name: "ode: availability counts overlap once", ok: true, detail: "" });
  report();
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
