// A42 ACC015 — accessible examination workflows. Beyond extra time: rest breaks, reader, scribe, separate room, paper format and assistive tools per learner and exam, with a request → decision → applied flow, the adjusted timetable for the learner and a preparation checklist for the invigilator.
import { prisma } from "./prisma.js";
import {
  arrangementProblem,
  examChecklist,
  examTiming,
  ARRANGEMENT_STATUS,
  EXAM_VIEWERS,
  ACCOMMODATION_VIEWERS,
  redactAccommodation,
} from "./a42-acc-rules.js";
import { fail, audit, notify, mustBeRole, type Actor } from "./a42-kit.js";
import { teachingAssessment } from "./a42-kit.js";
import { logAccess } from "./accommodation-confidentiality-service.js";
type In = {
  restBreakMinutes?: number;
  reader?: boolean;
  scribe?: boolean;
  separateRoom?: boolean;
  assistiveTech?: string[];
  paperFormat?: string;
};
export async function request(actor: Actor, assessmentId: string, studentUserId: string, i: In) {
  mustBeRole(actor, EXAM_VIEWERS, "Not allowed.");
  await teachingAssessment(actor, assessmentId);
  const bad = arrangementProblem(i);
  if (bad) return fail(400, bad);
  if (
    !(await prisma.student.findUnique({ where: { userId: studentUserId }, select: { id: true } }))
  )
    return fail(404, "Learner not found.");
  const d = {
    restBreakMinutes: i.restBreakMinutes ?? 0,
    reader: !!i.reader,
    scribe: !!i.scribe,
    separateRoom: !!i.separateRoom,
    assistiveTech: (i.assistiveTech ?? []) as object,
    paperFormat: i.paperFormat ?? "standard",
    status: "requested",
    decidedById: null,
    decidedAt: null,
  };
  const row = await prisma.a11yExamArrangement.upsert({
    where: { assessmentId_studentUserId: { assessmentId, studentUserId } },
    create: { assessmentId, studentUserId, createdById: actor.id, ...d },
    update: d,
  });
  await audit(actor.id, "a11y.exam.request", "Assessment", assessmentId, { studentUserId });
  return row;
}
export async function decide(actor: Actor, id: string, status: string) {
  mustBeRole(
    actor,
    ACCOMMODATION_VIEWERS,
    "Decisions are made by the registry or counselling office.",
  );
  if (!(ARRANGEMENT_STATUS as readonly string[]).includes(status) || status === "requested")
    return fail(400, "Decide approved, declined or applied.");
  const row = await prisma.a11yExamArrangement.findUnique({ where: { id } });
  if (!row) return fail(404, "Arrangement not found.");
  if (status === "applied" && row.status !== "approved")
    return fail(409, "Only an approved arrangement can be marked applied.");
  const u = await prisma.a11yExamArrangement.update({
    where: { id },
    data: { status, decidedById: actor.id, decidedAt: new Date() },
  });
  await audit(actor.id, `a11y.exam.${status}`, "Assessment", row.assessmentId, {
    studentUserId: row.studentUserId,
  });
  await notify(row.studentUserId, "Exam arrangements", `Your exam arrangements were ${status}.`);
  return u;
}
export async function mine(actor: Actor, assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { durationMinutes: true, title: true, scheduledAt: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const [arr, acc] = await Promise.all([
    prisma.a11yExamArrangement.findUnique({
      where: { assessmentId_studentUserId: { assessmentId, studentUserId: actor.id } },
    }),
    prisma.examAccommodation.findUnique({
      where: { assessmentId_studentUserId: { assessmentId, studentUserId: actor.id } },
      select: { extraTimeMinutes: true, status: true },
    }),
  ]);
  const extra = acc?.status === "approved" ? acc.extraTimeMinutes : 0;
  const ok = arr && ["approved", "applied"].includes(arr.status);
  return {
    exam: a.title,
    scheduledAt: a.scheduledAt,
    status: arr?.status ?? "none",
    timing: a.durationMinutes
      ? examTiming(a.durationMinutes, extra, ok ? arr!.restBreakMinutes : 0)
      : null,
    arrangements: ok
      ? {
          reader: arr!.reader,
          scribe: arr!.scribe,
          separateRoom: arr!.separateRoom,
          paperFormat: arr!.paperFormat,
          assistiveTech: arr!.assistiveTech,
        }
      : null,
  };
}
export async function roster(actor: Actor, assessmentId: string) {
  mustBeRole(actor, EXAM_VIEWERS, "Not allowed.");
  await teachingAssessment(actor, assessmentId);
  const [rows, accs] = await Promise.all([
    prisma.a11yExamArrangement.findMany({
      where: { assessmentId, status: { in: ["approved", "applied"] } },
    }),
    prisma.examAccommodation.findMany({
      where: { assessmentId, status: "approved" },
      select: { studentUserId: true, extraTimeMinutes: true },
    }),
  ]);
  await logAccess(
    actor,
    rows.map((r) => r.studentUserId),
    "exam roster",
    ["arrangement"],
  );
  const names = await prisma.student.findMany({
    where: { userId: { in: rows.map((r) => r.studentUserId) } },
    select: { userId: true, fullName: true, studentNumber: true },
  });
  return rows.map((r) => {
    const extra = accs.find((a) => a.studentUserId === r.studentUserId)?.extraTimeMinutes ?? 0;
    const n = names.find((x) => x.userId === r.studentUserId);
    return redactAccommodation(actor.role, false, {
      learner: n?.fullName ?? "",
      studentNumber: n?.studentNumber ?? "",
      status: r.status,
      checklist: examChecklist({ ...r, assistiveTech: (r.assistiveTech as string[]) ?? [] }, extra),
    });
  });
}
