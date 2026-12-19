// B7 TVC-017 candidate and assessor records for awarding bodies, with independent assessor assignment and a validated export.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-car-rules.js";

export const WORK = [
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "PROGRAMME_COORDINATOR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const READ = [...WORK, "QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD"] as const;

export async function board(actor: Actor, body?: string) {
  may(READ, actor, "Candidate and assessor records are for examination and quality staff.");
  const now = new Date();
  const cands = await prisma.b7CandidateRecord.findMany({
    where: body ? { bodyCode: body } : {},
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const stu = await prisma.student.findMany({
    where: { id: { in: cands.map((c) => c.studentId) } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  const assessors = await prisma.b7AssessorRecord.findMany({
    where: body ? { bodyCode: body } : {},
    orderBy: { expiresAt: "asc" },
  });
  const asg = await prisma.b7AssessorAssignment.findMany({
    where: { status: { not: "cancelled" } },
    orderBy: { sessionDate: "asc" },
    take: 500,
  });
  const who = await people([...assessors.map((a) => a.userId)]);
  return {
    bodies: R.BODIES,
    statuses: R.CAND_STATUS,
    maxPerDay: R.MAX_PER_DAY,
    canWork: (WORK as readonly string[]).includes(actor.role),
    candidates: cands.map((c) => {
      const s = stu.find((x) => x.id === c.studentId);
      return {
        id: c.id,
        bodyCode: c.bodyCode,
        regNo: c.regNo,
        name: s?.fullName ?? "",
        studentNumber: s?.studentNumber ?? "",
        qualification: c.qualification,
        level: c.level,
        registeredOn: c.registeredOn,
        status: c.status,
        assigned: asg.filter((a) => a.candidateId === c.id).length,
      };
    }),
    assessors: assessors.map((a) => ({
      id: a.id,
      name: nameOf(who, a.userId),
      bodyCode: a.bodyCode,
      licenceNo: a.licenceNo,
      expiresAt: a.expiresAt,
      expiry: R.expiryState(a.expiresAt, now),
      units: a.units,
      status: a.status,
      upcoming: asg.filter((x) => x.assessorId === a.id && x.sessionDate >= now).length,
    })),
    assignments: asg.map((a) => ({
      id: a.id,
      candidate: cands.find((c) => c.id === a.candidateId)?.regNo ?? "",
      candidateName:
        stu.find((s) => s.id === cands.find((c) => c.id === a.candidateId)?.studentId)?.fullName ??
        "",
      assessor: nameOf(who, assessors.find((x) => x.id === a.assessorId)?.userId ?? ""),
      sessionDate: a.sessionDate,
      venue: a.venue,
      unitCode: a.unitCode,
      status: a.status,
    })),
    tally: {
      registered: cands.filter((c) => c.status === "registered").length,
      expired: assessors.filter((a) => R.expiryState(a.expiresAt, now) === "expired").length,
      expiring: assessors.filter((a) => R.expiryState(a.expiresAt, now) === "soon").length,
    },
  };
}
export async function pickStudents(actor: Actor, q: string) {
  may(WORK, actor, "Only examination staff register candidates.");
  const rows = await prisma.student.findMany({
    where: q.trim()
      ? {
          OR: [
            { fullName: { contains: q.trim(), mode: "insensitive" } },
            { studentNumber: { contains: q.trim(), mode: "insensitive" } },
          ],
        }
      : {},
    select: { id: true, fullName: true, studentNumber: true },
    take: 25,
    orderBy: { fullName: "asc" },
  });
  return { items: rows.map((s) => ({ id: s.id, label: `${s.fullName} (${s.studentNumber})` })) };
}
export async function pickAssessors(actor: Actor) {
  may(WORK, actor, "Only examination staff add assessors.");
  const u = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { in: ["TRAINER", "EXAMINATION_OFFICER", "AUDITOR"] as never[] },
    },
    select: { id: true },
  });
  const who = await people(u.map((x) => x.id));
  return {
    items: u
      .map((x) => ({ id: x.id, label: nameOf(who, x.id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}
export async function addCandidate(
  actor: Actor,
  i: {
    studentId: string;
    bodyCode: string;
    regNo: string;
    qualification: string;
    level: number;
    registeredOn: Date;
  },
) {
  may(WORK, actor, "Only examination staff register candidates.");
  const bad = R.candidateProblem(i, new Date());
  if (bad) fail(400, bad);
  if (!(await prisma.student.findUnique({ where: { id: i.studentId }, select: { id: true } })))
    fail(404, "Choose a student from the list.");
  if (
    await prisma.b7CandidateRecord.findUnique({
      where: { bodyCode_regNo: { bodyCode: i.bodyCode, regNo: i.regNo.trim() } },
    })
  )
    fail(409, "That registration number is already used for this body.");
  const dup = await prisma.b7CandidateRecord.findFirst({
    where: {
      studentId: i.studentId,
      bodyCode: i.bodyCode,
      qualification: i.qualification.trim(),
      status: { not: "withdrawn" },
    },
  });
  if (dup) fail(409, "This student is already registered for that qualification with this body.");
  const row = await prisma.b7CandidateRecord.create({
    data: {
      ...i,
      regNo: i.regNo.trim(),
      qualification: i.qualification.trim(),
      createdById: actor.id,
    },
  });
  await audit(actor, "CAR_CANDIDATE", "B7CandidateRecord", row.id);
  return { id: row.id };
}
export async function setCandidateStatus(actor: Actor, id: string, status: string) {
  may(WORK, actor, "Only examination staff change candidate status.");
  if (!(R.CAND_STATUS as readonly string[]).includes(status)) fail(400, "Choose a status.");
  const c = await prisma.b7CandidateRecord.findUnique({ where: { id } });
  if (!c) fail(404, "Candidate not found.");
  const ok: Record<string, string[]> = {
    registered: ["withdrawn", "assessed"],
    assessed: ["certified", "registered"],
    withdrawn: [],
    certified: [],
  };
  if (!ok[c.status]?.includes(status))
    fail(409, `A ${c.status} candidate cannot become ${status}.`);
  if (
    status === "assessed" &&
    !(await prisma.b7AssessorAssignment.findFirst({ where: { candidateId: id, status: "held" } }))
  )
    fail(409, "Record a held assessment session first.");
  await prisma.b7CandidateRecord.update({ where: { id }, data: { status } });
  return { status };
}
export async function addAssessor(
  actor: Actor,
  i: { userId: string; bodyCode: string; licenceNo: string; expiresAt: Date; units: string[] },
) {
  may(WORK, actor, "Only examination staff add assessors.");
  const bad = R.assessorProblem(i, new Date());
  if (bad) fail(400, bad);
  if (
    !(await prisma.user.findFirst({
      where: { id: i.userId, isActive: true },
      select: { id: true },
    }))
  )
    fail(404, "Choose a person from the list.");
  if (
    await prisma.b7AssessorRecord.findUnique({
      where: { bodyCode_licenceNo: { bodyCode: i.bodyCode, licenceNo: i.licenceNo.trim() } },
    })
  )
    fail(409, "That licence is already recorded.");
  const row = await prisma.b7AssessorRecord.create({
    data: {
      ...i,
      licenceNo: i.licenceNo.trim(),
      units: i.units.map((u) => u.trim()).filter(Boolean),
      createdById: actor.id,
    },
  });
  return { id: row.id };
}
export async function suspendAssessor(actor: Actor, id: string, reinstate: boolean) {
  may(WORK, actor, "Only examination staff change assessor status.");
  const a = await prisma.b7AssessorRecord.findUnique({ where: { id } });
  if (!a) fail(404, "Assessor not found.");
  if (reinstate && a.expiresAt < new Date())
    fail(409, "The licence has expired. Record the renewed licence instead.");
  await prisma.b7AssessorRecord.update({
    where: { id },
    data: { status: reinstate ? "active" : "suspended" },
  });
  if (!reinstate)
    await prisma.b7AssessorAssignment.updateMany({
      where: { assessorId: id, status: "planned", sessionDate: { gte: new Date() } },
      data: { status: "cancelled" },
    });
  return { status: reinstate ? "active" : "suspended" };
}
export async function assign(
  actor: Actor,
  i: {
    candidateId: string;
    assessorId: string;
    sessionDate: Date;
    venue: string;
    unitCode: string;
  },
) {
  may(WORK, actor, "Only examination staff assign assessors.");
  const c = await prisma.b7CandidateRecord.findUnique({ where: { id: i.candidateId } });
  const a = await prisma.b7AssessorRecord.findUnique({ where: { id: i.assessorId } });
  if (!c || !a) fail(404, "Candidate or assessor not found.");
  if (c.bodyCode !== a.bodyCode)
    fail(400, "The assessor and candidate belong to different awarding bodies.");
  if (i.venue.trim().length < 3) fail(400, "Enter the venue.");
  const enr = await prisma.enrollment.findMany({
    where: { studentId: c.studentId },
    select: { course: { select: { trainer: { select: { userId: true } } } } },
  });
  const trainers = enr.map((e) => e.course?.trainer?.userId).filter((x): x is string => !!x);
  const dayStart = new Date(
    Date.UTC(
      i.sessionDate.getUTCFullYear(),
      i.sessionDate.getUTCMonth(),
      i.sessionDate.getUTCDate(),
    ),
  );
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const same = await prisma.b7AssessorAssignment.findMany({
    where: {
      assessorId: i.assessorId,
      status: { not: "cancelled" },
      sessionDate: { gte: dayStart, lt: dayEnd },
    },
  });
  const bad = R.assignProblem({
    candidateStatus: c.status,
    assessor: { status: a.status, expiresAt: a.expiresAt, units: a.units, userId: a.userId },
    candidateTrainerUserIds: trainers,
    sessionDate: i.sessionDate,
    unitCode: i.unitCode,
    now: new Date(),
    assignedThatDay: same.length,
    alreadyAssigned: same.some((x) => x.candidateId === i.candidateId && x.unitCode === i.unitCode),
  });
  if (bad) fail(400, bad);
  const row = await prisma.b7AssessorAssignment.create({
    data: { ...i, venue: i.venue.trim(), unitCode: i.unitCode.trim(), createdById: actor.id },
  });
  await notify(
    [a.userId],
    "Assessment session assigned",
    `You are assigned a candidate on ${i.sessionDate.toISOString().slice(0, 10)}.`,
  );
  await audit(actor, "CAR_ASSIGN", "B7AssessorAssignment", row.id);
  return { id: row.id };
}
export async function markHeld(actor: Actor, id: string, held: boolean) {
  may(WORK, actor, "Only examination staff record sessions.");
  const a = await prisma.b7AssessorAssignment.findUnique({ where: { id } });
  if (!a) fail(404, "Assignment not found.");
  if (a.status !== "planned") fail(409, "This session is already closed.");
  if (held && a.sessionDate.getTime() > Date.now()) fail(409, "The session has not happened yet.");
  await prisma.b7AssessorAssignment.update({
    where: { id },
    data: { status: held ? "held" : "cancelled" },
  });
  return { status: held ? "held" : "cancelled" };
}
export async function exportFile(actor: Actor, bodyCode: string) {
  may(WORK, actor, "Only examination staff export candidate lists.");
  if (!R.BODIES.some((b) => b.id === bodyCode)) fail(400, "Choose the awarding body.");
  const cands = await prisma.b7CandidateRecord.findMany({
    where: { bodyCode, status: { not: "withdrawn" } },
    orderBy: { regNo: "asc" },
  });
  const stu = await prisma.student.findMany({
    where: { id: { in: cands.map((c) => c.studentId) } },
    select: { id: true, fullName: true },
  });
  const out = R.exportCsv(
    cands.map((c) => ({
      regNo: c.regNo,
      name: stu.find((s) => s.id === c.studentId)?.fullName ?? "",
      qualification: c.qualification,
      level: c.level,
      registeredOn: c.registeredOn,
      status: c.status,
    })),
  );
  await audit(actor, "CAR_EXPORT", "B7CandidateRecord", bodyCode, { rows: cands.length });
  return {
    filename: `${bodyCode.toLowerCase()}-candidates-${new Date().toISOString().slice(0, 10)}.csv`,
    ...out,
    rows: cands.length,
  };
}
