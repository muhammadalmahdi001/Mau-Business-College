// B5 live flows for ATT-011 workplace visits and ATT-012 incident escalation. Seeds its own employer and placements.
import { call, check, report } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
const D = 86_400_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const P = "/registry-b5-att/attachment-desk";
const good = {
  supervisorMet: true,
  safetyOk: true,
  tasksMatchPlan: true,
  logbookReviewed: true,
  studentInterviewed: true,
};
async function main() {
  const st = await prisma.student.findFirstOrThrow({ where: { studentNumber: "S-B5-001" } });
  const emp = await prisma.employer.create({ data: { name: "B5 Test Foods Ltd" } });
  const mk = (start: number, end: number, status = "active") =>
    prisma.attachmentPlacement.create({
      data: {
        studentId: st.id,
        employerId: emp.id,
        supervisorName: "Ms Wanjiku",
        startDate: new Date(Date.now() + start * D),
        endDate: new Date(Date.now() + end * D),
        status,
      },
    });
  const long = await mk(-40, 60),
    fresh = await mk(-2, 80),
    pending = await mk(5, 90, "pending");
  await check("trainer refused", "TRAINER", "GET", `${P}/schedule`, undefined, 403);
  await check(
    "schedule: 40 days in with no visit is overdue",
    "ATTACHMENT_OFFICER",
    "GET",
    `${P}/schedule`,
    undefined,
    (r) =>
      r.status === 200 &&
      r.body.items.find((i: any) => i.id === long.id)?.clock.state === "overdue" &&
      r.body.items.find((i: any) => i.id === fresh.id)?.clock.state === "on_track",
  );
  await check(
    "auditor cannot record visit",
    "AUDITOR",
    "POST",
    `${P}/placements/${long.id}/visits`,
    { visitedAt: iso(-D), mode: "on_site", summary: "x".repeat(50), checks: good },
    403,
  );
  await check(
    "pending placement cannot be visited",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${pending.id}/visits`,
    { visitedAt: iso(-D), mode: "on_site", summary: "x".repeat(50), checks: good },
    400,
  );
  await check(
    "future visit refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${long.id}/visits`,
    { visitedAt: iso(5 * D), mode: "on_site", summary: "x".repeat(50), checks: good },
    400,
  );
  await check(
    "short summary refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${long.id}/visits`,
    { visitedAt: iso(-D), mode: "on_site", summary: "ok", checks: good },
    400,
  );
  await check(
    "unsafe needs follow-up",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${long.id}/visits`,
    {
      visitedAt: iso(-D),
      mode: "on_site",
      summary: "The workshop floor had exposed wiring and no guards.",
      checks: { ...good, safetyOk: false },
    },
    400,
  );
  await check(
    "unsafe follow-up beyond 14 days refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${long.id}/visits`,
    {
      visitedAt: iso(-D),
      mode: "on_site",
      summary: "The workshop floor had exposed wiring and no guards.",
      checks: { ...good, safetyOk: false },
      followUpBy: iso(20 * D),
    },
    400,
  );
  const v = await check(
    "unsafe visit recorded; outcome derived",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${long.id}/visits`,
    {
      visitedAt: iso(-D),
      mode: "on_site",
      summary: "The workshop floor had exposed wiring and no guards.",
      checks: { ...good, safetyOk: false },
      followUpBy: iso(7 * D),
    },
    (r) => r.status === 201 && r.body.outcome === "unsafe",
  );
  await check(
    "two failed checks give concerns",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${fresh.id}/visits`,
    {
      visitedAt: iso(-D),
      mode: "virtual",
      summary: "Supervisor absent and the student had no logbook to show today.",
      checks: { ...good, supervisorMet: false, logbookReviewed: false },
      followUpBy: iso(10 * D),
    },
    (r) => r.status === 201 && r.body.outcome === "concerns",
  );
  await check(
    "long placement is covered after a visit",
    "ATTACHMENT_OFFICER",
    "GET",
    `${P}/schedule`,
    undefined,
    (r) =>
      r.body.items.find((i: any) => i.id === long.id)?.clock.state === "on_track" &&
      r.body.items.find((i: any) => i.id === long.id)?.openFollowUps === 1,
  );
  const vid = v.body.id;
  await check(
    "follow-up needs a note",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/visits/${vid}/follow-up`,
    { note: "done" },
    400,
  );
  await check(
    "follow-up done",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/visits/${vid}/follow-up`,
    { note: "Employer fitted guards and re-inspected by the officer." },
    200,
  );
  await check(
    "follow-up twice refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/visits/${vid}/follow-up`,
    { note: "Employer fitted guards and re-inspected by the officer." },
    409,
  );
  await check(
    "visit list",
    "PRINCIPAL",
    "GET",
    `${P}/placements/${long.id}/visits`,
    undefined,
    (r) => r.body.items.length === 1 && r.body.items[0].followUpDone === true,
  );
  // incidents
  const inc = {
    kind: "injury",
    severity: "serious",
    description: "The student cut a hand on a slicing machine and was taken to the clinic.",
    occurredAt: iso(-3600_000),
  };
  await check(
    "short incident description refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${long.id}/incidents`,
    { ...inc, description: "hurt" },
    400,
  );
  const minor = await check(
    "minor incident",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${long.id}/incidents`,
    {
      kind: "absence",
      severity: "minor",
      description: "The student did not report to work on Monday and Tuesday.",
      occurredAt: iso(-2 * D),
    },
    201,
  );
  const har = await check(
    "harassment is raised from minor to serious",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${long.id}/incidents`,
    {
      kind: "harassment",
      severity: "minor",
      description: "The student reports repeated inappropriate comments from a line supervisor.",
      occurredAt: iso(-D),
    },
    (r) => r.status === 201 && r.body.severity === "serious",
  );
  const ser = await check(
    "serious incident",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${long.id}/incidents`,
    inc,
    (r) => r.status === 201 && r.body.escalateWithinHours === 72,
  );
  const crit = await check(
    "critical incident",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/placements/${fresh.id}/incidents`,
    {
      ...inc,
      severity: "critical",
      description: "The student was hospitalised after a forklift collision at the loading bay.",
    },
    (r) => r.status === 201 && r.body.escalateWithinHours === 24,
  );
  await check(
    "serious cannot be resolved without escalation",
    "REGISTRAR",
    "POST",
    `${P}/incidents/${ser.body.id}/resolve`,
    { resolution: "Employer has reviewed machine guarding and training." },
    409,
  );
  await check(
    "officer cannot resolve a serious one even after escalating",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/incidents/${ser.body.id}/escalate`,
    { toRole: "REGISTRAR", note: "Please review the employer's safety arrangements and decide." },
    200,
  );
  await check(
    "officer cannot resolve escalated serious",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/incidents/${ser.body.id}/resolve`,
    { resolution: "Employer has reviewed machine guarding and training." },
    403,
  );
  await check(
    "critical must go to the principal",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/incidents/${crit.body.id}/escalate`,
    { toRole: "REGISTRAR", note: "Please decide what to do about this incident." },
    400,
  );
  await check(
    "escalate critical to principal",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/incidents/${crit.body.id}/escalate`,
    { toRole: "PRINCIPAL", note: "Student hospitalised; employer must explain forklift controls." },
    200,
  );
  await check(
    "registrar resolves serious",
    "REGISTRAR",
    "POST",
    `${P}/incidents/${ser.body.id}/resolve`,
    {
      resolution: "Employer fitted a guard and retrained staff; confirmed on site by the officer.",
    },
    200,
  );
  await check(
    "registrar cannot resolve critical",
    "REGISTRAR",
    "POST",
    `${P}/incidents/${crit.body.id}/resolve`,
    {
      resolution: "Employer fitted a guard and retrained staff; confirmed on site by the officer.",
    },
    403,
  );
  await check(
    "principal resolves critical",
    "PRINCIPAL",
    "POST",
    `${P}/incidents/${crit.body.id}/resolve`,
    {
      resolution:
        "Placement paused, employer forklift audit passed, student returned to a safe section.",
    },
    200,
  );
  await check(
    "registrar cannot close critical",
    "REGISTRAR",
    "POST",
    `${P}/incidents/${crit.body.id}/close`,
    {},
    403,
  );
  await check(
    "principal closes critical",
    "PRINCIPAL",
    "POST",
    `${P}/incidents/${crit.body.id}/close`,
    {},
    200,
  );
  await check(
    "minor incident handled by the officer",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/incidents/${minor.body.id}/resolve`,
    { resolution: "Student explained the absence, a family illness; warning not needed." },
    200,
  );
  await check(
    "cannot close an unresolved incident",
    "ATTACHMENT_OFFICER",
    "POST",
    `${P}/incidents/${har.body.id}/close`,
    {},
    409,
  );
  await check(
    "incident list and tally",
    "AUDITOR",
    "GET",
    `${P}/incidents?scope=open`,
    undefined,
    (r) =>
      r.status === 200 &&
      r.body.tally.open >= 1 &&
      r.body.items.every((i: any) => ["reported", "escalated"].includes(i.status)),
  );
  report();
  await prisma.$disconnect();
}
main();
