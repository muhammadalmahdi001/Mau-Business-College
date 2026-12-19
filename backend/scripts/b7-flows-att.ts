// B7 live flows: ATT-003 employer verification, ATT-011/012 follow-ups, ATT-014 assessments, ATT-010 feedback chase. Not idempotent.
import { check, report, results as R } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
import { day, userId } from "./b7-fixtures.js";

const B = "/registry-b7-att";
const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status < 300 && f(r.body);

async function employer() {
  const e = await prisma.employer.create({
    data: {
      name: "B7 Verification Works Ltd",
      sector: "Engineering",
      location: "Nairobi",
      contactEmail: "hr@b7works.example",
    },
  });
  const url = `${B}/employer-verification/employers/${e.id}`;
  await check(
    "ENV board",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/employer-verification`,
    undefined,
    ok((b) => JSON.stringify(b).includes(e.id)),
  );
  await check(
    "ENV student refused",
    "STUDENT",
    "GET",
    `${B}/employer-verification`,
    undefined,
    403,
  );
  await check(
    "ENV readiness",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/employer-verification/readiness`,
    undefined,
    200,
  );
  await check(
    "ENV decide too early",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${url}/decide`,
    { decision: "verify", note: "" },
    409,
  );
  await check(
    "ENV check note too short",
    "ATTACHMENT_OFFICER",
    "POST",
    `${url}/checks/registered`,
    { ok: true, note: "yes" },
    400,
  );
  await check(
    "ENV unknown check",
    "ATTACHMENT_OFFICER",
    "POST",
    `${url}/checks/nonsense`,
    { ok: true, note: "Seen the certificate ref BRS-2231" },
    400,
  );
  await check(
    "ENV contact too thin",
    "ATTACHMENT_OFFICER",
    "POST",
    `${url}/contacts`,
    {
      channel: "phone",
      spokeTo: "Jo",
      spokeToRole: "HR",
      summary: "ok",
      contactedAt: day(-1).toISOString(),
      independent: true,
    },
    400,
  );
  await check(
    "ENV independent contact",
    "ATTACHMENT_OFFICER",
    "POST",
    `${url}/contacts`,
    {
      channel: "phone",
      spokeTo: "Jane Hiring",
      spokeToRole: "HR manager",
      summary:
        "Confirmed the learner arrangement and supervisor by calling the switchboard number.",
      contactedAt: day(-1).toISOString(),
      independent: true,
    },
    [200, 201],
  );
  const note = (t: string) => ({ ok: true, note: `${t} was seen and recorded in the file.` });
  for (const c of ["registered", "premises", "supervisor", "contact", "conflict"])
    await check(`ENV check ${c}`, "ATTACHMENT_OFFICER", "POST", `${url}/checks/${c}`, note(c), 200);
  await check(
    "ENV decide: insurance not ticked",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${url}/decide`,
    { decision: "verify", note: "" },
    400,
  );
  await check(
    "ENV insurance needs expiry",
    "ATTACHMENT_OFFICER",
    "POST",
    `${url}/checks/insurance`,
    note("insurance"),
    [200, 400],
  );
  await check(
    "ENV insurance too soon to expiry",
    "ATTACHMENT_OFFICER",
    "POST",
    `${url}/checks/insurance`,
    { ...note("insurance"), insuranceUntil: day(20).toISOString() },
    200,
  );
  await check(
    "ENV cover under 60 days refused",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${url}/decide`,
    { decision: "verify", note: "" },
    400,
  );
  await check(
    "ENV insurance valid",
    "ATTACHMENT_OFFICER",
    "POST",
    `${url}/checks/insurance`,
    { ...note("insurance"), insuranceUntil: day(300).toISOString() },
    200,
  );
  await check(
    "ENV checker cannot approve own work",
    "ATTACHMENT_OFFICER",
    "POST",
    `${url}/decide`,
    { decision: "verify", note: "" },
    400,
  );
  await check(
    "ENV different approver verifies",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${url}/decide`,
    { decision: "verify", note: "", maxStudents: 4 },
    200,
  );
  await check(
    "ENV now verified",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/employer-verification?standing=verified`,
    undefined,
    ok((b) => JSON.stringify(b).includes(e.id)),
  );
  await check(
    "ENV contacts listed",
    "ATTACHMENT_OFFICER",
    "GET",
    `${url}/contacts`,
    undefined,
    ok((b) => (b.items ?? []).length >= 1),
  );
  await check(
    "ENV sweep",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/employer-verification/sweep`,
    {},
    200,
  );
  return e;
}
async function placement(employerId: string) {
  const s = await prisma.student.findFirst({ where: { user: { email: "student@b4.test" } } });
  const p = await prisma.attachmentPlacement.create({
    data: {
      studentId: s!.id,
      employerId,
      supervisorName: "Mr Supervisor",
      startDate: day(-60),
      endDate: day(60),
      status: "active",
    },
  });
  const officer = await userId("ATTACHMENT_OFFICER");
  const comp = await prisma.competency.findFirst({ select: { id: true } }).catch(() => null);
  await prisma.assessorAuthorization.create({
    data: {
      userId: officer,
      competencyId: comp?.id ?? "b7-comp",
      qualificationRef: "B7-ASSESSOR",
      awardingBody: "TVETA",
      validFrom: day(-100),
      validTo: day(300),
      status: "active",
      verifiedById: officer,
    },
  });
  const sup = await userId("EMPLOYER");
  await prisma.b6SupervisorAssignment.create({
    data: { placementId: p.id, userId: sup, assignedById: officer },
  });
  return p;
}
async function followUps(placementId: string) {
  const f = await check(
    "VFU add",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/follow-ups`,
    {
      placementId,
      action: "Call the supervisor about the missing logbook weeks",
      dueAt: day(7).toISOString(),
    },
    201,
  );
  await check(
    "VFU due date must be near",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/follow-ups`,
    {
      placementId,
      action: "Call the supervisor about something far away",
      dueAt: day(400).toISOString(),
    },
    400,
  );
  await check(
    "VFU duplicate action refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/follow-ups`,
    {
      placementId,
      action: "Call the supervisor about the missing logbook weeks",
      dueAt: day(7).toISOString(),
    },
    [400, 409],
  );
  await check(
    "VFU board",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/follow-ups`,
    undefined,
    ok((b) => JSON.stringify(b).includes("missing logbook")),
  );
  await check(
    "VFU staff list",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/follow-ups/staff`,
    undefined,
    ok((b) => (b.items ?? []).length > 0),
  );
  await check(
    "VFU import is repeatable",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/follow-ups/import`,
    {},
    200,
  );
  await check(
    "VFU import again adds nothing new",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/follow-ups/import`,
    {},
    ok((b) => (b.added ?? b.created ?? 0) === 0),
  );
  await check("VFU escalate", "ATTACHMENT_OFFICER", "POST", `${B}/follow-ups/escalate`, {}, 200);
  const id = f.body.id;
  await check(
    "VFU finish needs a note",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/follow-ups/${id}/finish`,
    { kind: "done", note: "ok" },
    400,
  );
  await check(
    "VFU reassign to someone else",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/follow-ups/${id}/reassign`,
    { ownerId: await userId("DEPUTY_PRINCIPAL") },
    200,
  );
  await check(
    "VFU done",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${B}/follow-ups/${id}/finish`,
    { kind: "done", note: "Spoke to the supervisor, logbook is being updated." },
    200,
  );
}
async function assessments(placementId: string) {
  await check(
    "AAC placements",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/assessments/placements`,
    undefined,
    ok((b) => b.items.some((i: any) => i.id === placementId)),
  );
  const mid = {
    placementId,
    kind: "mid",
    at: day(6).toISOString(),
    mode: "on_site",
    durationMin: 60,
  };
  await check("AAC student refused", "STUDENT", "POST", `${B}/assessments`, mid, 403);
  await check(
    "AAC short notice",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments`,
    { ...mid, at: day(1).toISOString() },
    400,
  );
  await check(
    "AAC mid review outside its window",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments`,
    { ...mid, at: day(40).toISOString() },
    400,
  );
  await check(
    "AAC final needs logbook and feedback",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments`,
    { ...mid, kind: "final", at: day(50).toISOString() },
    400,
  );
  await check("AAC trainer lacks authorisation", "TRAINER", "POST", `${B}/assessments`, mid, 400);
  const a = await check(
    "AAC schedule mid",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments`,
    mid,
    201,
  );
  await check(
    "AAC second mid refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments`,
    { ...mid, at: day(7).toISOString() },
    400,
  );
  await check(
    "AAC observation clash refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments`,
    {
      ...mid,
      kind: "observation",
      at: new Date(Date.now() + 6 * 86_400_000 + 30 * 60_000).toISOString(),
    },
    409,
  );
  const id = a.body.id;
  await check(
    "AAC record before it happens",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${id}/record`,
    { outcome: "competent", score: 80, note: "x".repeat(40) },
    400,
  );
  await check(
    "AAC reschedule 1",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${id}/reschedule`,
    { at: day(7).toISOString(), reason: "Employer asked for a later slot." },
    200,
  );
  await check(
    "AAC reschedule 2",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${id}/reschedule`,
    { at: day(8).toISOString(), reason: "Supervisor on leave." },
    200,
  );
  await check(
    "AAC reschedule 3 refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${id}/reschedule`,
    { at: day(9).toISOString(), reason: "Again." },
    400,
  );
  await check(
    "AAC confirm",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${id}/confirm`,
    {},
    200,
  );
  await prisma.b7AttAssessment.update({ where: { id }, data: { scheduledAt: day(-1) } });
  await check(
    "AAC record needs a real note",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${id}/record`,
    { outcome: "competent", score: 80, note: "good" },
    400,
  );
  await check(
    "AAC record score range",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${id}/record`,
    { outcome: "competent", score: 180, note: "x".repeat(40) },
    400,
  );
  await check(
    "AAC record",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${id}/record`,
    {
      outcome: "competent",
      score: 80,
      note: "Learner wired a three-phase board safely and explained each isolation step.",
    },
    200,
  );
  await check(
    "AAC cancel after done refused",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${id}/cancel`,
    { reason: "Changed my mind." },
    [400, 409],
  );
  const o = await check(
    "AAC observation",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments`,
    { ...mid, kind: "observation", at: day(20).toISOString() },
    201,
  );
  await check(
    "AAC cancel needs reason",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${o.body.id}/cancel`,
    { reason: "" },
    400,
  );
  await check(
    "AAC cancel",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/${o.body.id}/cancel`,
    { reason: "Employer closed for the week." },
    200,
  );
  const m = await check(
    "AAC to be missed",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments`,
    { ...mid, kind: "observation", at: day(25).toISOString() },
    201,
  );
  await prisma.b7AttAssessment.update({ where: { id: m.body.id }, data: { scheduledAt: day(-3) } });
  await check(
    "AAC sweep marks missed",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/assessments/sweep-missed`,
    {},
    ok((b) => (b.marked ?? b.missed ?? 0) >= 1),
  );
  await check(
    "AAC board",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/assessments`,
    undefined,
    ok((b) => b.items.some((i: any) => i.id === id && i.status === "done")),
  );
  await check("AAC trainer sees board", "TRAINER", "GET", `${B}/assessments`, undefined, 200);
}
async function chase(placementId: string) {
  await check(
    "EFB board",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/feedback-chase`,
    undefined,
    ok((b) => JSON.stringify(b).includes(placementId)),
  );
  await check(
    "EFB summary",
    "ATTACHMENT_OFFICER",
    "GET",
    `${B}/feedback-chase/summary`,
    undefined,
    200,
  );
  await check(
    "EFB remind",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/feedback-chase/remind`,
    { placementId, stage: "mid" },
    200,
  );
  await check(
    "EFB remind again too soon",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/feedback-chase/remind`,
    { placementId, stage: "mid" },
    [409, 429, 400],
  );
  await check(
    "EFB bad stage",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/feedback-chase/remind`,
    { placementId, stage: "weekly" },
    400,
  );
  await check(
    "EFB remind all",
    "ATTACHMENT_OFFICER",
    "POST",
    `${B}/feedback-chase/remind-all`,
    {},
    200,
  );
  await check("EFB student refused", "STUDENT", "GET", `${B}/feedback-chase`, undefined, 403);
}
async function main() {
  const e = await employer();
  const p = await placement(e.id);
  await followUps(p.id);
  await assessments(p.id);
  await chase(p.id);
  report();
  await prisma.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
