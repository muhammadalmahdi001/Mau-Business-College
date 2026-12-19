// A37 IAM044 — automated onboarding and offboarding. Onboarding: a role-specific checklist is created for a new account; items complete automatically when the platform can see
// the fact (verified e-mail, MFA enrolled, trainer licence recorded) and otherwise by a person. Offboarding: ends sessions, archives the account (composing the A36 archive and
// revocation services), reassigns the leaver's active courses and open tickets to a named successor, and leaves manual items (assets, access review) open until signed off.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import {
  checklistComplete,
  offboardingBlockers,
  offboardingChecklist,
  offboardingStartProblem,
  onboardingChecklist,
} from "./a37-iam-rules.js";
import { archiveAccount } from "./account-archive-service.js";
import { adminEndAll } from "./session-revocation-service.js";
const MANAGERS = ["SUPER_ADMIN", "HR_OFFICER", "ICT_ADMIN", "REGISTRAR"];
const upsertTasks = async (
  userId: string,
  kind: string,
  tasks: { key: string; label: string }[],
) => {
  for (const t of tasks)
    await prisma.onboardingTask.upsert({
      where: { userId_kind_key: { userId, kind, key: t.key } },
      create: { userId, kind, key: t.key, label: t.label },
      update: {},
    });
};
export async function startOnboarding(actor: { id: string; role: string }, userId: string) {
  if (!MANAGERS.includes(actor.role)) return fail(403, "Not allowed.");
  const u =
    (await prisma.user.findUnique({ where: { id: userId }, select: { role: true } })) ??
    fail(404, "Account not found.");
  await upsertTasks(userId, "onboarding", onboardingChecklist(u.role));
  await autoComplete(userId);
  await audit(actor.id, "ONBOARDING_STARTED", "User", userId);
  return board(actor, userId, "onboarding");
}
/** Tick the items the platform can verify for itself. */
export async function autoComplete(userId: string, now = new Date()) {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      mustChangePassword: true,
      trainer: {
        select: {
          licenceExpiry: true,
          tvetaLicenceNumber: true,
          inductionCompletedAt: true,
          backgroundCheckClearedAt: true,
          codeOfConductSignedAt: true,
        },
      },
      student: { select: { emergencyContactName: true, emergencyContactPhone: true } },
    },
  });
  const facts: Record<string, boolean> = {
    verify_email: !!(await prisma.emailVerification.findFirst({
      where: { userId, usedAt: { not: null } },
      select: { id: true },
    })),
    set_password: !!u && !u.mustChangePassword,
    enrol_mfa: !!(await prisma.userMfa.findFirst({
      where: { userId, confirmedAt: { not: null } },
      select: { id: true },
    })),
    licence: !!u?.trainer?.tvetaLicenceNumber && !!u.trainer.licenceExpiry,
    induction: !!u?.trainer?.inductionCompletedAt,
    background_check: !!u?.trainer?.backgroundCheckClearedAt,
    accept_conduct: !!u?.trainer?.codeOfConductSignedAt,
    profile: !!u?.student?.emergencyContactName && !!u.student.emergencyContactPhone,
  };
  for (const [key, ok] of Object.entries(facts))
    if (ok)
      await prisma.onboardingTask.updateMany({
        where: { userId, kind: "onboarding", key, status: "open" },
        data: { status: "done", doneAt: now },
      });
}
export async function board(
  actor: { id: string; role: string },
  userId: string,
  kind: "onboarding" | "offboarding",
) {
  if (!MANAGERS.includes(actor.role) && actor.id !== userId) return fail(403, "Not allowed.");
  if (kind === "onboarding") await autoComplete(userId);
  const tasks = await prisma.onboardingTask.findMany({
    where: { userId, kind },
    orderBy: { createdAt: "asc" },
  });
  return {
    kind,
    complete: checklistComplete(tasks),
    blockers: kind === "offboarding" ? offboardingBlockers(tasks) : [],
    tasks,
  };
}
export async function completeTask(
  actor: { id: string; role: string },
  userId: string,
  kind: string,
  key: string,
  skip: boolean,
  now = new Date(),
) {
  if (
    !MANAGERS.includes(actor.role) &&
    !(kind === "onboarding" && actor.id === userId && ["accept_conduct", "profile"].includes(key))
  )
    return fail(403, "Not allowed.");
  const r = await prisma.onboardingTask.updateMany({
    where: { userId, kind, key, status: "open" },
    data: { status: skip ? "skipped" : "done", doneById: actor.id, doneAt: now },
  });
  if (!r.count) return fail(404, "No open task with that key.");
  await audit(actor.id, "ONBOARDING_TASK_DONE", "User", userId, { kind, key, skip });
  return board(actor, userId, kind as never);
}
export async function startOffboarding(
  actor: { id: string; role: string },
  userId: string,
  successorId: string | null,
  reason: string,
  now = new Date(),
) {
  if (!MANAGERS.includes(actor.role)) return fail(403, "Not allowed.");
  const u =
    (await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, trainer: { select: { id: true } } },
    })) ?? fail(404, "Account not found.");
  const bad = offboardingStartProblem({
    actorId: actor.id,
    targetId: userId,
    targetRole: u.role,
    activeSuperAdmins: await prisma.user.count({ where: { role: "SUPER_ADMIN", isActive: true } }),
  });
  if (bad) return fail(400, bad);
  const trainerId = u.trainer?.id,
    courses = trainerId
      ? await prisma.course.findMany({
          where: { trainerId, archivedAt: null },
          select: { id: true },
        })
      : [];
  const tickets = await prisma.helpdeskTicket.findMany({
    where: { assignedToId: userId, status: { in: ["open", "in_progress"] } },
    select: { id: true },
  });
  if ((courses.length || tickets.length) && !successorId)
    return fail(
      400,
      `Name a successor: ${courses.length} active course(s) and ${tickets.length} open ticket(s) must be reassigned.`,
    );
  await upsertTasks(
    userId,
    "offboarding",
    offboardingChecklist(u.role, { activeCourses: courses.length, openTickets: tickets.length }),
  );
  const done = async (key: string) =>
    prisma.onboardingTask.updateMany({
      where: { userId, kind: "offboarding", key, status: "open" },
      data: { status: "done", doneById: actor.id, doneAt: now },
    });
  if (successorId && courses.length) {
    const st = await prisma.trainer.findUnique({
      where: { userId: successorId },
      select: { id: true },
    });
    if (!st) return fail(400, "The successor must be a trainer to take over courses.");
    await prisma.course.updateMany({
      where: { id: { in: courses.map((c) => c.id) } },
      data: { trainerId: st.id },
    });
    await done("reassign_courses");
  }
  if (successorId && tickets.length) {
    await prisma.helpdeskTicket.updateMany({
      where: { id: { in: tickets.map((t) => t.id) } },
      data: { assignedToId: successorId },
    });
    await done("reassign_tickets");
  }
  await adminEndAll(actor, userId, now);
  await done("end_sessions");
  await archiveAccount(actor, userId, reason.trim() || "Offboarding", now);
  await done("archive_account");
  if (successorId)
    await notify(
      successorId,
      "Work reassigned to you",
      `${courses.length} course(s) and ${tickets.length} ticket(s) were reassigned to you.`,
    );
  await audit(actor.id, "OFFBOARDING_STARTED", "User", userId, {
    courses: courses.length,
    tickets: tickets.length,
  });
  return board(actor, userId, "offboarding");
}
