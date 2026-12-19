// A42 PATH023 — support referrals from path progress. Finds learners with repeated low scores, a stalled path, a failed prerequisite or low attendance and opens a referral to tutoring, learning support or counselling for staff to handle.
import { prisma } from "./prisma.js";
import { referralTriggers } from "./a42-path-rules.js";
import { unitScores, attendancePct } from "./a42-path-core.js";
import {
  fail,
  audit,
  notify,
  activeUsersWithRole,
  mustViewPath,
  mustBeRole,
  type Actor,
} from "./a42-kit.js";
export async function scanStudent(studentId: string, now = new Date()) {
  const st = await prisma.student.findUnique({
    where: { id: studentId },
    select: { id: true, userId: true, programmeId: true },
  });
  if (!st) return [];
  const [asg, enr, att] = await Promise.all([
    prisma.pathAssignment.findMany({
      where: { studentId, status: "active" },
      select: { pathId: true },
    }),
    prisma.enrollment.findMany({ where: { studentId }, select: { unitId: true, status: true } }),
    attendancePct(studentId),
  ]);
  const units = enr.map((e) => e.unitId);
  const scores = await unitScores(st.userId, units);
  const low = Object.values(scores).filter((s) => s < 50).length;
  const failed = enr.filter((e) => e.status === "failed").length;
  const act = await prisma.lessonProgress.findFirst({
    where: { studentId },
    orderBy: { completedAt: "desc" },
    select: { completedAt: true },
  });
  const days = act ? Math.floor((now.getTime() - act.completedAt.getTime()) / 86_400_000) : null;
  const trig = referralTriggers({
    studentId,
    lowScoreStreak: low,
    daysSinceActivity: asg.length ? days : null,
    failedPrereqAttempts: failed,
    attendancePct: att,
    lockedMandatory: 0,
  });
  const made = [];
  for (const t of trig) {
    if (
      await prisma.pathReferral.findFirst({
        where: { studentId, trigger: t.trigger, status: "open" },
      })
    )
      continue;
    made.push(
      await prisma.pathReferral.create({
        data: {
          studentId,
          pathId: asg[0]?.pathId ?? null,
          trigger: t.trigger,
          supportKind: t.supportKind,
          detail: t.detail,
        },
      }),
    );
  }
  if (made.length)
    for (const u of await activeUsersWithRole("COUNSELLOR", 3))
      await notify(u, "Support referral", `${made.length} new referral(s) from path progress.`);
  return made;
}
export async function sweep(now = new Date()) {
  const studs = await prisma.pathAssignment.findMany({
    where: { status: "active" },
    select: { studentId: true },
    distinct: ["studentId"],
    take: 2000,
  });
  let n = 0;
  for (const s of studs) n += (await scanStudent(s.studentId, now)).length;
  return { referrals: n };
}
export async function list(actor: Actor, status = "open") {
  mustViewPath(actor);
  return prisma.pathReferral.findMany({
    where: { status },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
}
export async function handle(
  actor: Actor,
  id: string,
  status: "handled" | "declined",
  note?: string,
) {
  mustBeRole(
    actor,
    ["COUNSELLOR", "SUPER_ADMIN", "PRINCIPAL", "PROGRAMME_COORDINATOR", "TRAINER"],
    "Not allowed.",
  );
  const r = await prisma.pathReferral.findUnique({ where: { id } });
  if (!r) return fail(404, "Referral not found.");
  const u = await prisma.pathReferral.update({
    where: { id },
    data: {
      status,
      handledById: actor.id,
      handledAt: new Date(),
      detail: note ? `${r.detail} | ${note.slice(0, 200)}` : r.detail,
    },
  });
  await audit(actor.id, `path.referral.${status}`, "PathReferral", id);
  return u;
}
