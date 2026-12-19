// A37 SIM002 — simulation launch from a course lesson. A lesson of type "lab" carries the lab code and activity reference; when a learner presses Launch, the portal checks the lesson is published,
// the learner is enrolled in its unit, the lab is on and configured, the deadline allows it (SIM013) and fewer than three visits are open; then records a LabLaunch with a one-time state and a
// safe return path (SIM029), issues the signed single-use assertion and returns the lab URL with the activity to open. The visit is written to the access trail (SIM020).
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { issueSsoAssertion } from "../integration/signing.js";
import {
  activityRefProblem,
  launchProblem,
  LAUNCH_TTL_MIN,
  newState,
  returnPathProblem,
} from "./a37-sim-rules.js";
import { resolve } from "./ict-lab-integration-service.js";
import { record } from "./lab-access-audit-service.js";
import { stateFor } from "./lab-deadline-service.js";
import { alertOnLaunchFailure } from "./lab-integration-alert-service.js";
const lessonUnit = async (lessonId: string) => {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      title: true,
      contentType: true,
      contentUrl: true,
      isPublished: true,
      module: { select: { course: { select: { id: true, unitId: true } } } },
    },
  });
  return l ? { ...l, unitId: l.module.course.unitId } : null;
};
/** The lab code is the first path segment of contentUrl: "ict-lab:activity/ref" → code ict-lab; no prefix means the business lab. */
export const parseRef = (contentUrl: string | null) => {
  const m = /^([a-z][a-z0-9-]{2,20}):(.+)$/.exec(contentUrl ?? "");
  return m
    ? { labCode: m[1], activityRef: m[2] }
    : { labCode: "vbl", activityRef: contentUrl ?? "" };
};
export async function launch(
  actor: { id: string; role: string },
  lessonId: string,
  returnPath: string,
  ip?: string | null,
  now = new Date(),
) {
  const l = (await lessonUnit(lessonId)) ?? fail(404, "Lesson not found.");
  const student = await prisma.student.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });
  if (!student)
    return fail(403, "Only learners launch labs from lessons. Trainers use the lab directly.");
  const bad0 = returnPathProblem(returnPath);
  if (bad0) return fail(400, bad0);
  const { labCode, activityRef } = parseRef(l.contentUrl),
    bad1 = activityRefProblem(activityRef);
  if (bad1) return fail(400, bad1);
  const lab = await resolve(labCode);
  const enrolled = !!(await prisma.enrollment.findFirst({
    where: {
      studentId: student.id,
      unitId: l.unitId,
      status: { in: ["in_progress", "completed"] },
    },
    select: { id: true },
  }));
  const problem = launchProblem({
    contentType: l.contentType,
    lessonPublished: l.isPublished,
    enrolled,
    labEnabled: !!lab?.enabled,
    labConfigured: !!lab,
    deadline: await stateFor(lessonId, student.id, now),
    openLaunches: await prisma.labLaunch.count({
      where: { userId: actor.id, status: { in: ["issued", "opened"] }, expiresAt: { gt: now } },
    }),
  });
  if (problem) {
    await record({
      userId: actor.id,
      role: actor.role,
      action: "launch_refused",
      labCode,
      unitId: l.unitId,
      studentId: student.id,
      ref: problem.slice(0, 100),
      ip,
    });
    return fail(problem.includes("not set up") ? 503 : 409, problem);
  }
  const state = newState(),
    row = await prisma.labLaunch.create({
      data: {
        userId: actor.id,
        studentId: student.id,
        labCode,
        unitId: l.unitId,
        lessonId,
        activityRef,
        state,
        returnPath,
        expiresAt: new Date(now.getTime() + LAUNCH_TTL_MIN * 60_000),
      },
    });
  let assertion: string;
  try {
    assertion = issueSsoAssertion(lab!.secret, {
      sub: actor.id,
      portalUserId: actor.id,
      portalStudentId: student.id,
      roles: [actor.role],
    }).assertion;
  } catch (e) {
    await prisma.labLaunch.update({
      where: { id: row.id },
      data: { status: "failed", failureCode: "assertion_error" },
    });
    void alertOnLaunchFailure(labCode);
    return fail(502, "Could not prepare the lab sign-in. Try again, or report the problem.");
  }
  await record({
    userId: actor.id,
    role: actor.role,
    action: "launch",
    labCode,
    unitId: l.unitId,
    studentId: student.id,
    ref: activityRef,
    ip,
  });
  return {
    launchId: row.id,
    url: `${lab!.url.replace(/\/$/, "")}/launch?activity=${encodeURIComponent(activityRef)}&state=${encodeURIComponent(state)}`,
    assertion,
    expiresInSeconds: 60,
    lab: lab!.name,
  };
}
export async function markOpened(actor: { id: string }, launchId: string, now = new Date()) {
  const r = await prisma.labLaunch.updateMany({
    where: { id: launchId, userId: actor.id, status: "issued" },
    data: { status: "opened", openedAt: now, lastActivityAt: now },
  });
  return { opened: r.count > 0 };
}
export async function myLabLessons(actor: { id: string }, now = new Date()) {
  const st = await prisma.student.findUnique({ where: { userId: actor.id }, select: { id: true } });
  if (!st) return [];
  const ens = await prisma.enrollment.findMany({
    where: { studentId: st.id, status: { in: ["in_progress", "completed"] } },
    select: { unitId: true },
    take: 100,
  });
  const ls = await prisma.lesson.findMany({
    where: {
      contentType: "lab",
      isPublished: true,
      module: { course: { unitId: { in: ens.map((e) => e.unitId) } } },
    },
    select: {
      id: true,
      title: true,
      contentUrl: true,
      module: { select: { course: { select: { title: true, unitId: true } } } },
    },
    take: 200,
  });
  return Promise.all(
    ls.map(async (l) => ({
      lessonId: l.id,
      title: l.title,
      course: l.module.course.title,
      unitId: l.module.course.unitId,
      labCode: parseRef(l.contentUrl).labCode,
      deadline: await stateFor(l.id, st.id, now),
    })),
  );
}
