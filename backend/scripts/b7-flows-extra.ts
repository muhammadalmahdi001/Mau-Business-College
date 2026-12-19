// B7 live flows for the watch and planner services: observation plan, employer expiry watch, counselling caseload, timetable load, assessor licence watch.
import { check, report, results as R } from "./b4-lib.js";
import { prisma } from "../src/lib/prisma.js";
import { day, userId } from "./b7-fixtures.js";

const ok = (f: (b: any) => boolean) => (r: { status: number; body: any }) =>
  r.status < 300 && f(r.body);

async function observationPlan() {
  const B = "/registry-b7-qa/observation-plan";
  await check("OCP student refused", "STUDENT", "GET", B, undefined, 403);
  await check("OCP trainer refused", "TRAINER", "GET", B, undefined, 403);
  await check(
    "OCP plan shape",
    "QA_OFFICER",
    "GET",
    B,
    undefined,
    ok(
      (b) =>
        Array.isArray(b.items) &&
        b.summary.total === b.items.length &&
        b.cycleDays.inadequate === 45,
    ),
  );
  await check(
    "OCP counts add up",
    "QA_OFFICER",
    "GET",
    B,
    undefined,
    ok(
      (b) =>
        b.summary.never + b.summary.overdue + b.summary.dueSoon + b.summary.onTrack ===
        b.summary.total,
    ),
  );
  await check(
    "OCP filter overdue",
    "QA_OFFICER",
    "GET",
    `${B}?state=overdue`,
    undefined,
    ok((b) => b.items.every((i: any) => i.state === "overdue")),
  );
  await check(
    "OCP never suggests self",
    "QA_OFFICER",
    "GET",
    B,
    undefined,
    ok((b) => b.items.every((i: any) => i.suggestedObserverId !== i.trainerUserId)),
  );
  await check("OCP nudge by auditor refused", "AUDITOR", "POST", `${B}/nudge`, {}, 403);
  await check(
    "OCP nudge",
    "QA_OFFICER",
    "POST",
    `${B}/nudge`,
    {},
    ok((b) => typeof b.observers === "number"),
  );
}
async function expiryWatch() {
  const B = "/registry-b7-att/expiry-watch";
  const e = await prisma.employer.create({
    data: {
      name: "B7 Expiry Watch Foundry",
      sector: "Metal",
      location: "Nakuru",
      contactEmail: "x@b7foundry.example",
    },
  });
  const by = await userId("ATTACHMENT_OFFICER");
  await prisma.b7EmployerVerification.create({
    data: {
      employerId: e.id,
      status: "verified",
      checks: {},
      insuranceUntil: day(20),
      validUntil: day(300),
      maxStudents: 1,
      requestedById: by,
      decidedById: by,
      decidedAt: new Date(),
    },
  });
  await check("VXP student refused", "STUDENT", "GET", B, undefined, 403);
  await check(
    "VXP lists employer with insurance soon",
    "ATTACHMENT_OFFICER",
    "GET",
    B,
    undefined,
    ok((b) =>
      b.items.some(
        (i: any) =>
          i.employerId === e.id &&
          i.findings.some((f: any) => f.kind === "insurance" && f.state === "soon"),
      ),
    ),
  );
  await check(
    "VXP long verification not flagged",
    "ATTACHMENT_OFFICER",
    "GET",
    B,
    undefined,
    ok(
      (b) =>
        !b.items
          .find((i: any) => i.employerId === e.id)
          ?.findings.some((f: any) => f.kind === "verification"),
    ),
  );
  await check(
    "VXP capacity shown",
    "ATTACHMENT_OFFICER",
    "GET",
    B,
    undefined,
    ok((b) => b.items.find((i: any) => i.employerId === e.id)?.capacity.max === 1),
  );
  await prisma.b7EmployerVerification.create({
    data: {
      employerId: e.id,
      status: "verified",
      checks: {},
      insuranceUntil: day(-3),
      validUntil: day(300),
      maxStudents: 1,
      requestedById: by,
      createdAt: new Date(Date.now() + 1000),
    },
  });
  await check(
    "VXP newest decision counts: expired",
    "AUDITOR",
    "GET",
    B,
    undefined,
    ok((b) => b.items.find((i: any) => i.employerId === e.id)?.severity === 2),
  );
  await check(
    "VXP expired sorted first",
    "AUDITOR",
    "GET",
    B,
    undefined,
    ok((b) => b.items[0].severity === 2),
  );
  await check("VXP notify by auditor refused", "AUDITOR", "POST", `${B}/notify`, {}, 403);
  await check(
    "VXP notify",
    "DEPUTY_PRINCIPAL",
    "POST",
    `${B}/notify`,
    {},
    ok((b) => b.employers >= 1),
  );
}
async function caseload() {
  const B = "/registry-b7-cnl/caseload";
  await check("CLD admin refused", "PRINCIPAL", "GET", B, undefined, 403);
  await check("CLD student refused", "STUDENT", "GET", B, undefined, 403);
  await check(
    "CLD board",
    "COUNSELLOR",
    "GET",
    B,
    undefined,
    ok(
      (b) =>
        Array.isArray(b.counsellors) && b.ageing.length === 3 && b.summary.firstContactDays === 3,
    ),
  );
  const st = await prisma.student.findFirst({ select: { id: true } });
  const rq = await prisma.counsellingRequest.create({
    data: { studentId: st!.id, reason: "B7 caseload flow", createdAt: day(-20) },
  });
  await check(
    "CLD aged case counted",
    "COUNSELLOR",
    "GET",
    B,
    undefined,
    ok((b) => b.summary.aged >= 1 && b.summary.waitingFirstContact >= 1),
  );
  await check(
    "CLD unassigned lists it",
    "COUNSELLOR",
    "GET",
    `${B}/unassigned`,
    undefined,
    ok((b) => b.items.some((i: any) => i.id === rq.id && i.band === "aged")),
  );
  await check("CLD claim unknown", "COUNSELLOR", "POST", `${B}/cases/nope/claim`, {}, 404);
  await check("CLD claim", "COUNSELLOR", "POST", `${B}/cases/${rq.id}/claim`, {}, 200);
  await check(
    "CLD claim again by same",
    "COUNSELLOR",
    "POST",
    `${B}/cases/${rq.id}/claim`,
    {},
    200,
  );
  await prisma.counsellingRequest.update({
    where: { id: rq.id },
    data: { handledById: "someone-else" },
  });
  await check(
    "CLD claim taken case refused",
    "COUNSELLOR",
    "POST",
    `${B}/cases/${rq.id}/claim`,
    {},
    409,
  );
  await prisma.counsellingRequest.update({
    where: { id: rq.id },
    data: { status: "completed", closedAt: new Date() },
  });
  await check(
    "CLD claim closed refused",
    "COUNSELLOR",
    "POST",
    `${B}/cases/${rq.id}/claim`,
    {},
    409,
  );
  await check(
    "CLD closed gone from unassigned",
    "COUNSELLOR",
    "GET",
    `${B}/unassigned`,
    undefined,
    ok((b) => !b.items.some((i: any) => i.id === rq.id)),
  );
}
async function timetableLoad() {
  const B = "/registry-b7-tvc/timetable";
  const v = await prisma.b7TimetableVersion.findFirst({ orderBy: { createdAt: "desc" } });
  await check(
    "TTL student refused",
    "STUDENT",
    "GET",
    `${B}/versions/${v?.id}/load`,
    undefined,
    403,
  );
  await check("TTL unknown version", "REGISTRAR", "GET", `${B}/versions/nope/load`, undefined, 404);
  const course = await prisma.course.findFirst({ select: { id: true } });
  const tr = await prisma.trainer.findFirst({ select: { id: true } });
  const ver = await prisma.b7TimetableVersion.create({
    data: {
      term: `${4000 + (Date.now() % 900)}-T1`,
      versionNo: 1,
      createdById: await userId("REGISTRAR"),
    },
  });
  const mk = (
    startMin: number,
    endMin: number,
    trainerId: string | null,
    cohort = "C1",
    day = 1,
  ) => ({
    versionId: ver.id,
    courseId: course!.id,
    trainerId,
    room: "R1",
    day,
    startMin,
    endMin,
    mode: "in_person",
    cohort,
  });
  await prisma.b7TimetableSlot.createMany({
    data: [
      mk(480, 600, tr!.id),
      mk(610, 730, tr!.id),
      mk(735, 855, tr!.id),
      mk(1050, 1110, null, "C1", 1),
      mk(540, 600, null, "C2", 2),
      mk(400, 460, tr!.id, "C3", 3),
    ],
  });
  const P = `${B}/versions/${ver.id}/load`;
  await check(
    "TTL counts",
    "REGISTRAR",
    "GET",
    P,
    undefined,
    ok((b) => b.summary.slots === 6 && b.summary.unstaffed === 2),
  );
  await check(
    "TTL long run detected",
    "REGISTRAR",
    "GET",
    P,
    undefined,
    ok(
      (b) =>
        b.trainers[0].longestRunMin === 375 &&
        b.trainers[0].longRun === true &&
        b.summary.longRuns === 1,
    ),
  );
  await check(
    "TTL outside hours",
    "TRAINER",
    "GET",
    P,
    undefined,
    ok((b) => b.summary.outsideHours === 2),
  );
  await check(
    "TTL hours total",
    "REGISTRAR",
    "GET",
    P,
    undefined,
    ok((b) => b.trainers[0].hours === 7 && b.trainers[0].days === 2),
  );
  await check(
    "TTL room use",
    "REGISTRAR",
    "GET",
    P,
    undefined,
    ok((b) => b.rooms[0].room === "R1" && b.rooms[0].percent > 0),
  );
}
async function assessorWatch() {
  const B = "/registry-b7-tvc/assessor-watch";
  await check("ALW student refused", "STUDENT", "GET", B, undefined, 403);
  const uid = await userId("TRAINER");
  const lic = await prisma.b7AssessorRecord.create({
    data: {
      userId: uid,
      bodyCode: "KNEC",
      licenceNo: `B7W-${Date.now() % 100000}`,
      expiresAt: day(10),
      units: [],
      createdById: uid,
    },
  });
  await prisma.b7AssessorAssignment.create({
    data: {
      candidateId: "c-b7",
      assessorId: lic.id,
      sessionDate: day(20),
      venue: "Lab 1",
      unitCode: "U1",
      createdById: uid,
    },
  });
  await prisma.b7AssessorAssignment.create({
    data: {
      candidateId: "c-b7",
      assessorId: lic.id,
      sessionDate: day(5),
      venue: "Lab 1",
      unitCode: "U1",
      createdById: uid,
    },
  });
  await check(
    "ALW expiring with exposure",
    "EXAMINATION_OFFICER",
    "GET",
    B,
    undefined,
    ok((b) => {
      const i = b.items.find((x: any) => x.id === lic.id);
      return i?.state === "expiring" && i.exposedSessions === 1 && i.nextThirtyDays === 2;
    }),
  );
  await prisma.b7AssessorRecord.update({ where: { id: lic.id }, data: { expiresAt: day(-2) } });
  await check(
    "ALW lapsed",
    "AUDITOR",
    "GET",
    B,
    undefined,
    ok(
      (b) => b.items.find((x: any) => x.id === lic.id)?.state === "lapsed" && b.summary.lapsed >= 1,
    ),
  );
  await prisma.b7AssessorRecord.update({ where: { id: lic.id }, data: { status: "suspended" } });
  await check(
    "ALW suspended wins",
    "AUDITOR",
    "GET",
    B,
    undefined,
    ok((b) => b.items.find((x: any) => x.id === lic.id)?.state === "suspended"),
  );
  await check("ALW remind by auditor refused", "AUDITOR", "POST", `${B}/remind`, {}, 403);
  await prisma.b7AssessorRecord.update({ where: { id: lic.id }, data: { status: "active" } });
  await check(
    "ALW remind",
    "EXAMINATION_OFFICER",
    "POST",
    `${B}/remind`,
    {},
    ok((b) => b.reminded >= 1),
  );
}
(async () => {
  await observationPlan();
  await expiryWatch();
  await caseload();
  await timetableLoad();
  await assessorWatch();
  report();
  process.exit(R.some((x: any) => !x.ok) ? 1 : 0);
})();
