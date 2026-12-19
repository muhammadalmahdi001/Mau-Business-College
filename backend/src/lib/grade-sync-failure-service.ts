// A33 GRD042 — grade synchronisation error handling: pushes a final grade to Moodle; failures are stored, classified (transient/permanent), retried with backoff and surfaced for staff. BLACK: needs a live Moodle to confirm the web-service call.
import { prisma } from "./prisma.js";
import {
  classifySyncError,
  gradePayloadProblem,
  MAX_GRADE_SYNC_ATTEMPTS,
  nextRetryAt,
} from "./a33-exam-rules.js";
import { audit, fail, notify } from "./a33-kit.js";
import { callMoodle } from "../moodle/client.js";

export type GradePush = (p: {
  courseId: string;
  studentId: string;
  itemKind: string;
  itemId: string;
  percent: number;
}) => Promise<void>;
export const moodlePush: GradePush = async (p) => {
  const [course, student] = (await Promise.all([
    prisma.course.findUnique({
      where: { id: p.courseId },
      select: { moodleCourseId: true } as never,
    }),
    prisma.student.findUnique({
      where: { id: p.studentId },
      select: { user: { select: { moodleUserId: true } } } as never,
    }),
  ])) as [
    { moodleCourseId?: number | null } | null,
    { user?: { moodleUserId?: number | null } } | null,
  ];
  if (!course?.moodleCourseId || !student?.user?.moodleUserId)
    throw new Error("Not found: the course or student is not linked to Moodle yet.");
  await callMoodle("core_grades_update_grades", {
    source: "measur",
    courseid: course.moodleCourseId,
    component: "mod_assign",
    activityid: 0,
    itemnumber: 0,
    grades: [{ studentid: student.user.moodleUserId, grade: p.percent }],
  });
};
export async function pushGrade(
  input: {
    courseId: string;
    studentId: string;
    itemKind: string;
    itemId: string;
    percent: number | null;
  },
  push: GradePush = moodlePush,
) {
  const bad = gradePayloadProblem({
    percent: input.percent,
    studentId: input.studentId,
    itemId: input.itemId,
  });
  if (bad) {
    await record(input, bad, null);
    return { ok: false as const, error: bad };
  }
  try {
    await push({ ...input, percent: input.percent! });
    await resolveMatching(input);
    return { ok: true as const };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await record(input, msg, null);
    return { ok: false as const, error: msg };
  }
}
async function resolveMatching(i: {
  courseId: string;
  studentId: string;
  itemKind: string;
  itemId: string;
}) {
  await prisma.gradeSyncFailure.updateMany({
    where: { ...i, status: "open" },
    data: { status: "resolved", resolvedAt: new Date(), nextRetryAt: null },
  });
}
async function record(
  i: {
    courseId: string;
    studentId: string;
    itemKind: string;
    itemId: string;
    percent: number | null;
  },
  message: string,
  _x: null,
) {
  const cls = classifySyncError(message);
  const open = await prisma.gradeSyncFailure.findFirst({
    where: {
      courseId: i.courseId,
      studentId: i.studentId,
      itemKind: i.itemKind,
      itemId: i.itemId,
      status: "open",
    },
  });
  const attempts = (open?.attempts ?? 0) + 1;
  const abandon = cls === "permanent" || attempts >= MAX_GRADE_SYNC_ATTEMPTS;
  const data = {
    errorMessage: message.slice(0, 500),
    errorClass: cls,
    attempts,
    payload: { percent: i.percent } as object,
    nextRetryAt: abandon ? null : nextRetryAt(attempts, new Date()),
    status: abandon ? "needs_attention" : "open",
  };
  const row = open
    ? await prisma.gradeSyncFailure.update({ where: { id: open.id }, data })
    : await prisma.gradeSyncFailure.create({
        data: {
          courseId: i.courseId,
          studentId: i.studentId,
          itemKind: i.itemKind,
          itemId: i.itemId,
          ...data,
        },
      });
  if (abandon && !open?.status?.startsWith("needs")) {
    const staff = await prisma.user.findMany({
      where: { role: { in: ["REGISTRAR", "ICT_ADMIN"] } },
      select: { id: true },
      take: 10,
    });
    for (const u of staff)
      await notify(
        u.id,
        "Grade could not be synced",
        `A grade for one student could not be sent to Moodle (${cls}): ${message.slice(0, 120)}`,
      );
  }
  return row;
}
export async function retryDueGrades(push: GradePush = moodlePush, now = new Date()) {
  const due = await prisma.gradeSyncFailure.findMany({
    where: { status: "open", nextRetryAt: { lte: now } },
    take: 50,
  });
  let ok = 0,
    failed = 0;
  for (const f of due) {
    const pct = (f.payload as { percent?: number | null })?.percent ?? null;
    const r = await pushGrade(
      {
        courseId: f.courseId,
        studentId: f.studentId,
        itemKind: f.itemKind,
        itemId: f.itemId,
        percent: pct,
      },
      push,
    );
    if (r.ok) ok++;
    else failed++;
  }
  return { tried: due.length, ok, failed };
}
export async function resolveByHand(id: string, actorId: string, note: string) {
  const f = await prisma.gradeSyncFailure.findUnique({ where: { id } });
  if (!f || f.status === "resolved") return fail(404, "Failure not found or already resolved.");
  if ((note ?? "").trim().length < 5) fail(400, "Say how it was fixed.");
  await audit(actorId, "GRADE_SYNC_RESOLVED_BY_HAND", "GradeSyncFailure", id, { note });
  return prisma.gradeSyncFailure.update({
    where: { id },
    data: { status: "resolved", resolvedAt: new Date(), nextRetryAt: null },
  });
}
export const listGradeSyncFailures = (status?: string) =>
  prisma.gradeSyncFailure.findMany({
    where: status ? { status } : { status: { not: "resolved" } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
