// B6 employer portal: EMP-010 organisation users and supervisor assignments, EMP-012 assigned-trainee-only view (gated by the data-sharing authorisation),
// EMP-008 placement completion confirmation (reviewed by the attachment officer, ATT-013), EMP-006 supervisor feedback (with the staff list).
import { prisma } from "./prisma.js";
import bcrypt from "bcryptjs";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import {
  canActAsManager,
  canManageOrg,
  mayUsePlacement,
  placementIdsFor,
  seatOf,
  ORG_ROLES,
} from "./b6-org.js";
import { allowedCategories } from "./b6-pref-service.js";
import * as R from "./b6-emp-rules.js";

export const DESK = ["ATTACHMENT_OFFICER", "SUPER_ADMIN"] as const;
export const DESK_VIEW = [
  ...DESK,
  "REGISTRAR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "QA_OFFICER",
  "AUDITOR",
] as const;
const isIn = (l: readonly string[], r: string) => l.includes(r);

// ---- organisation users (EMP-010)
export async function team(actor: Actor) {
  const seat = await seatOf(actor);
  const [seats, legacy, invites] = await Promise.all([
    prisma.b6EmployerOrgUser.findMany({
      where: { employerId: seat.employerId, status: { not: "removed" } },
      orderBy: { addedAt: "asc" },
    }),
    prisma.employerProfile.findUnique({
      where: { employerId: seat.employerId },
      select: { userId: true },
    }),
    prisma.b6EmployerInvite.findMany({
      where: {
        employerId: seat.employerId,
        acceptedAt: null,
        cancelledAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const ids = [...seats.map((s) => s.userId), legacy?.userId].filter((x): x is string => !!x);
  const who = await people(ids);
  const rows = [
    ...(legacy && !seats.some((s) => s.userId === legacy.userId)
      ? [
          {
            id: `legacy-${legacy.userId}`,
            userId: legacy.userId,
            orgRole: "owner",
            status: "active",
            addedAt: null as Date | null,
          },
        ]
      : []),
    ...seats.map((s) => ({
      id: s.id,
      userId: s.userId,
      orgRole: s.orgRole,
      status: s.status,
      addedAt: s.addedAt as Date | null,
    })),
  ];
  const assigns = await prisma.b6SupervisorAssignment.groupBy({
    by: ["userId"],
    where: { endedAt: null },
    _count: { _all: true },
  });
  const am = new Map(assigns.map((a) => [a.userId, a._count._all]));
  return {
    employer: seat.employerName,
    me: { orgRole: seat.orgRole, canManage: canManageOrg(seat) },
    roles: ORG_ROLES,
    members: rows.map((m) => ({
      id: m.id,
      name: nameOf(who, m.userId),
      email: who.get(m.userId)?.email ?? "",
      orgRole: m.orgRole,
      status: m.status,
      addedAt: m.addedAt,
      trainees: am.get(m.userId) ?? 0,
      isMe: m.userId === actor.id,
      legacy: m.id.startsWith("legacy-"),
    })),
    invites: invites.map((i) => ({
      id: i.id,
      email: i.email,
      orgRole: i.orgRole,
      expiresAt: i.expiresAt,
    })),
  };
}
/** Adds a person. If the email already has an employer account they get a seat at once; otherwise an account is created with a one-time temporary password, shown to the owner once. */
export async function addMember(
  actor: Actor,
  i: { email: string; orgRole: string; name?: string },
) {
  const seat = await seatOf(actor);
  if (!canManageOrg(seat)) fail(403, "Only an owner can add people.");
  const bad = R.memberProblem(i);
  if (bad) fail(400, bad);
  const email = i.email.trim().toLowerCase();
  let user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
  let temp: string | null = null;
  if (user && user.role !== "EMPLOYER")
    fail(409, "That email belongs to someone who is not an employer user.");
  if (!user) {
    temp = R.tempPassword();
    user = await prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(temp, 10),
        role: "EMPLOYER",
        isActive: true,
        mustChangePassword: true,
      },
      select: { id: true, role: true },
    });
  }
  const other = await prisma.b6EmployerOrgUser.findFirst({
    where: { userId: user.id, status: { not: "removed" }, employerId: { not: seat.employerId } },
  });
  const prof = await prisma.employerProfile.findUnique({ where: { userId: user.id } });
  if (other || (prof && prof.employerId !== seat.employerId))
    fail(409, "That person already belongs to another organisation.");
  const had = await prisma.b6EmployerOrgUser.findUnique({
    where: { employerId_userId: { employerId: seat.employerId, userId: user.id } },
  });
  if (had && had.status !== "removed") fail(409, "That person is already in your team.");
  if (had)
    await prisma.b6EmployerOrgUser.update({
      where: { id: had.id },
      data: { status: "active", orgRole: i.orgRole, removedAt: null, addedById: actor.id },
    });
  else
    await prisma.b6EmployerOrgUser.create({
      data: {
        employerId: seat.employerId,
        userId: user.id,
        orgRole: i.orgRole,
        addedById: actor.id,
      },
    });
  await prisma.b6EmployerInvite.create({
    data: {
      employerId: seat.employerId,
      email,
      orgRole: i.orgRole,
      tokenHash: R.hashToken(R.newToken()),
      invitedById: actor.id,
      expiresAt: new Date(Date.now() + R.INVITE_DAYS * R.DAY),
      acceptedAt: new Date(),
      acceptedById: user.id,
    },
  });
  await audit(actor, "EMPLOYER_MEMBER_ADDED", "B6EmployerOrgUser", user.id, {
    employerId: seat.employerId,
    orgRole: i.orgRole,
    newAccount: !!temp,
  });
  return {
    userId: user.id,
    newAccount: !!temp,
    temporaryPassword: temp,
    note: temp
      ? "Give this password to the person in person or by phone. It is shown once and they must change it at first sign-in."
      : null,
  };
}
async function memberRow(seat: { employerId: string }, id: string) {
  const m = await prisma.b6EmployerOrgUser.findUnique({ where: { id } });
  if (!m || m.employerId !== seat.employerId) fail(404, "That team member does not exist.");
  return m;
}
const ownersOf = (employerId: string) =>
  prisma.b6EmployerOrgUser.count({ where: { employerId, orgRole: "owner", status: "active" } });
export async function changeRole(actor: Actor, id: string, orgRole: string) {
  const seat = await seatOf(actor);
  if (!canManageOrg(seat)) fail(403, "Only an owner can change roles.");
  const m = await memberRow(seat, id);
  const bad = R.roleChangeProblem(m.orgRole, orgRole, await ownersOf(seat.employerId));
  if (bad) fail(409, bad);
  await prisma.b6EmployerOrgUser.update({ where: { id }, data: { orgRole } });
  if (orgRole === "manager" || orgRole === "owner")
    await prisma.b6SupervisorAssignment.updateMany({
      where: { userId: m.userId, endedAt: null },
      data: { endedAt: new Date() },
    });
  await audit(actor, "EMPLOYER_MEMBER_ROLE", "B6EmployerOrgUser", id, {
    from: m.orgRole,
    to: orgRole,
  });
  return { ok: true };
}
export async function removeMember(actor: Actor, id: string) {
  const seat = await seatOf(actor);
  if (!canManageOrg(seat)) fail(403, "Only an owner can remove people.");
  const m = await memberRow(seat, id);
  const bad = R.removalProblem(m.orgRole, await ownersOf(seat.employerId), m.userId === actor.id);
  if (bad) fail(409, bad);
  await prisma.$transaction([
    prisma.b6EmployerOrgUser.update({
      where: { id },
      data: { status: "removed", removedAt: new Date() },
    }),
    prisma.b6SupervisorAssignment.updateMany({
      where: { userId: m.userId, endedAt: null },
      data: { endedAt: new Date() },
    }),
  ]);
  await audit(actor, "EMPLOYER_MEMBER_REMOVED", "B6EmployerOrgUser", id, {});
  return { ok: true };
}
export async function assignments(actor: Actor) {
  const seat = await seatOf(actor);
  if (!canActAsManager(seat)) fail(403, "Only an owner or manager assigns supervisors.");
  const pls = await prisma.attachmentPlacement.findMany({
    where: { employerId: seat.employerId, status: { in: ["pending", "active"] } },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      status: true,
      supervisorName: true,
      student: { select: { fullName: true } },
    },
  });
  const [as, mem] = await Promise.all([
    prisma.b6SupervisorAssignment.findMany({
      where: { placementId: { in: pls.map((p) => p.id) }, endedAt: null },
    }),
    prisma.b6EmployerOrgUser.findMany({
      where: {
        employerId: seat.employerId,
        status: "active",
        orgRole: { in: ["supervisor", "viewer"] },
      },
    }),
  ]);
  const who = await people([...as.map((a) => a.userId), ...mem.map((m) => m.userId)]);
  return {
    supervisors: mem.map((m) => ({
      userId: m.userId,
      name: nameOf(who, m.userId),
      orgRole: m.orgRole,
    })),
    items: pls.map((p) => ({
      id: p.id,
      trainee: p.student.fullName,
      startDate: p.startDate,
      endDate: p.endDate,
      status: p.status,
      legacySupervisor: p.supervisorName,
      assigned: as
        .filter((a) => a.placementId === p.id)
        .map((a) => ({ id: a.id, userId: a.userId, name: nameOf(who, a.userId) })),
    })),
  };
}
export async function assign(actor: Actor, placementId: string, userId: string) {
  const seat = await seatOf(actor);
  if (!canActAsManager(seat)) fail(403, "Only an owner or manager assigns supervisors.");
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    select: { employerId: true },
  });
  if (!p || p.employerId !== seat.employerId) fail(404, "That placement is not yours.");
  const m = await prisma.b6EmployerOrgUser.findUnique({
    where: { employerId_userId: { employerId: seat.employerId, userId } },
  });
  if (!m || m.status !== "active" || !["supervisor", "viewer"].includes(m.orgRole))
    fail(400, "Choose a supervisor or viewer from your team.");
  if (
    await prisma.b6SupervisorAssignment.findFirst({ where: { placementId, userId, endedAt: null } })
  )
    fail(409, "Already assigned.");
  const mine = await prisma.b6SupervisorAssignment.count({ where: { userId, endedAt: null } });
  if (mine >= 8) fail(409, "A supervisor can look after at most 8 trainees at once.");
  await prisma.b6SupervisorAssignment.create({
    data: { placementId, userId, assignedById: actor.id },
  });
  await audit(actor, "SUPERVISOR_ASSIGNED", "AttachmentPlacement", placementId, { userId });
  return { ok: true };
}
export async function unassign(actor: Actor, assignmentId: string) {
  const seat = await seatOf(actor);
  if (!canActAsManager(seat)) fail(403, "Only an owner or manager assigns supervisors.");
  const a = await prisma.b6SupervisorAssignment.findUnique({ where: { id: assignmentId } });
  if (!a || a.endedAt) fail(404, "That assignment does not exist.");
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: a.placementId },
    select: { employerId: true },
  });
  if (!p || p.employerId !== seat.employerId) fail(404, "That assignment does not exist.");
  await prisma.b6SupervisorAssignment.update({
    where: { id: assignmentId },
    data: { endedAt: new Date() },
  });
  return { ok: true };
}

// ---- assigned trainees (EMP-012): name and placement dates always; everything else only if the college has authorised that category
export async function trainees(actor: Actor) {
  const seat = await seatOf(actor);
  const ids = await placementIdsFor(actor, seat);
  const pls = await prisma.attachmentPlacement.findMany({
    where: { id: { in: ids } },
    orderBy: { startDate: "desc" },
    select: {
      id: true,
      status: true,
      startDate: true,
      endDate: true,
      supervisorName: true,
      student: {
        select: {
          fullName: true,
          studentNumber: true,
          userId: true,
          programme: { select: { name: true } },
        },
      },
    },
  });
  const out = [];
  for (const p of pls) {
    const cats = await allowedCategories(seat.employerId, p.id);
    const u = cats.includes("contact")
      ? await prisma.user.findUnique({
          where: { id: p.student.userId },
          select: { email: true, phone: true },
        })
      : null;
    const logbook = cats.includes("logbook")
      ? await prisma.logbookEntry.findMany({
          where: { placementId: p.id },
          orderBy: { weekNumber: "asc" },
          select: { weekNumber: true, summary: true, supervisorSignOff: true },
        })
      : null;
    const incidents = cats.includes("conduct")
      ? await prisma.attachmentIncident.count({ where: { placementId: p.id } })
      : null;
    out.push({
      id: p.id,
      name: p.student.fullName,
      status: p.status,
      startDate: p.startDate,
      endDate: p.endDate,
      shared: cats,
      programme: cats.includes("programme") ? p.student.programme.name : null,
      contact: u ? { email: u.email, phone: u.phone } : null,
      logbook,
      incidents,
    });
  }
  return {
    employer: seat.employerName,
    orgRole: seat.orgRole,
    scope: canActAsManager(seat)
      ? "all trainees placed with your organisation"
      : "only the trainees assigned to you",
    items: out,
  };
}
export async function signOffLogbook(actor: Actor, placementId: string, weekNumber: number) {
  const seat = await seatOf(actor);
  await mayUsePlacement(actor, seat, placementId);
  if (seat.orgRole === "viewer") fail(403, "A viewer cannot sign off.");
  if (!(await allowedCategories(seat.employerId, placementId)).includes("logbook"))
    fail(403, "The college has not shared this trainee's logbook with you.");
  const e = await prisma.logbookEntry.findFirst({ where: { placementId, weekNumber } });
  if (!e) fail(404, "That week has no entry.");
  if (e.supervisorSignOff) fail(409, "Already signed off.");
  await prisma.logbookEntry.update({ where: { id: e.id }, data: { supervisorSignOff: true } });
  await audit(actor, "LOGBOOK_SIGNED_OFF", "LogbookEntry", e.id, { placementId, weekNumber });
  return { ok: true };
}

// ---- completion confirmation (EMP-008) and its review (ATT-013)
export async function completionList(actor: Actor) {
  const seat = await seatOf(actor);
  const ids = await placementIdsFor(actor, seat);
  const pls = await prisma.attachmentPlacement.findMany({
    where: { id: { in: ids }, status: { in: ["active", "completed"] } },
    orderBy: { endDate: "asc" },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      status: true,
      student: { select: { fullName: true } },
    },
  });
  const cs = await prisma.b6CompletionConfirmation.findMany({
    where: { placementId: { in: pls.map((p) => p.id) } },
  });
  const now = new Date();
  return {
    canConfirm: canActAsManager(seat),
    levels: R.LEVELS,
    outcomes: R.OUTCOMES,
    items: pls.map((p) => {
      const c = cs.find((x) => x.placementId === p.id);
      const canNow = now.getTime() >= p.endDate.getTime() - 14 * R.DAY;
      return {
        id: p.id,
        trainee: p.student.fullName,
        startDate: p.startDate,
        endDate: p.endDate,
        status: p.status,
        canConfirmNow: canNow && !c,
        opensOn: new Date(p.endDate.getTime() - 14 * R.DAY),
        confirmation: c
          ? {
              outcome: c.outcome,
              hours: c.hoursCompleted,
              daysAbsent: c.daysAbsent,
              status: c.status,
              reviewNote: c.reviewNote,
              competencies: c.competencies as R.Comp[],
              comment: c.comment,
              submittedAt: c.submittedAt,
            }
          : null,
      };
    }),
  };
}
export async function confirmCompletion(
  actor: Actor,
  placementId: string,
  i: {
    hoursCompleted: number;
    daysAbsent: number;
    outcome: string;
    comment: string;
    competencies: R.Comp[];
  },
) {
  const seat = await seatOf(actor);
  if (!canActAsManager(seat)) fail(403, "Only an owner or manager confirms completion.");
  await mayUsePlacement(actor, seat, placementId);
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    select: {
      startDate: true,
      endDate: true,
      status: true,
      student: { select: { userId: true, fullName: true } },
    },
  });
  if (!p) fail(404, "That placement does not exist.");
  const ex = await prisma.b6CompletionConfirmation.findUnique({ where: { placementId } });
  if (ex && ex.status !== "queried") fail(409, "Completion was already confirmed.");
  const bad = R.completionProblem(i, p, new Date());
  if (bad) fail(400, bad);
  const data = {
    confirmedById: actor.id,
    hoursCompleted: i.hoursCompleted,
    daysAbsent: i.daysAbsent,
    competencies: i.competencies as never,
    outcome: i.outcome,
    comment: i.comment.trim(),
    status: "submitted",
    reviewedById: null,
    reviewedAt: null,
    reviewNote: null,
    submittedAt: new Date(),
  };
  if (ex) await prisma.b6CompletionConfirmation.update({ where: { placementId }, data });
  else await prisma.b6CompletionConfirmation.create({ data: { placementId, ...data } });
  await audit(actor, "COMPLETION_CONFIRMED", "AttachmentPlacement", placementId, {
    outcome: i.outcome,
    resubmitted: !!ex,
  });
  const desk = await prisma.user.findMany({
    where: { role: "ATTACHMENT_OFFICER", isActive: true },
    select: { id: true },
  });
  await notify(
    desk.map((d) => d.id),
    "Employer completion confirmation",
    `${seat.employerName} confirmed a placement outcome for review.`,
  );
  return { ok: true };
}
export async function completionReviewQueue(actor: Actor) {
  if (!isIn(DESK_VIEW, actor.role)) fail(403, "Not available for your role.");
  const rows = await prisma.b6CompletionConfirmation.findMany({
    orderBy: [{ status: "asc" }, { submittedAt: "desc" }],
    take: 200,
  });
  const pls = await prisma.attachmentPlacement.findMany({
    where: { id: { in: rows.map((r) => r.placementId) } },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      status: true,
      student: { select: { fullName: true, studentNumber: true } },
      employer: { select: { name: true } },
      _count: { select: { logbookEntries: true } },
    },
  });
  const pm = new Map(pls.map((p) => [p.id, p]));
  const who = await people(rows.flatMap((r) => [r.confirmedById, r.reviewedById]));
  const items = rows.map((r) => {
    const p = pm.get(r.placementId);
    return {
      id: r.id,
      placementId: r.placementId,
      trainee: p?.student.fullName ?? "",
      studentNumber: p?.student.studentNumber ?? "",
      employer: p?.employer.name ?? "",
      startDate: p?.startDate,
      endDate: p?.endDate,
      placementStatus: p?.status,
      logbookWeeks: p?._count.logbookEntries ?? 0,
      outcome: r.outcome,
      hours: r.hoursCompleted,
      daysAbsent: r.daysAbsent,
      competencies: r.competencies as R.Comp[],
      comment: r.comment,
      status: r.status,
      confirmedBy: nameOf(who, r.confirmedById),
      submittedAt: r.submittedAt,
      reviewedBy: nameOf(who, r.reviewedById),
      reviewNote: r.reviewNote,
    };
  });
  return {
    canReview: isIn(DESK, actor.role),
    items,
    tally: {
      toReview: items.filter((i) => i.status === "submitted").length,
      queried: items.filter((i) => i.status === "queried").length,
      accepted: items.filter((i) => i.status === "accepted").length,
    },
  };
}
export async function reviewCompletion(actor: Actor, id: string, accept: boolean, note: string) {
  if (!isIn(DESK, actor.role))
    fail(403, "Only the attachment officer reviews completion confirmations.");
  const c = await prisma.b6CompletionConfirmation.findUnique({ where: { id } });
  if (!c) fail(404, "That confirmation does not exist.");
  const bad = R.reviewProblem(c.status, accept, note);
  if (bad) fail(409, bad);
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: c.placementId },
    select: {
      endDate: true,
      status: true,
      employerId: true,
      student: { select: { userId: true } },
      _count: { select: { logbookEntries: true } },
    },
  });
  if (accept && p && p._count.logbookEntries === 0 && c.outcome === "completed")
    fail(
      409,
      "The trainee has no logbook entries. Ask the employer or student to explain before accepting a completed placement.",
    );
  await prisma.b6CompletionConfirmation.update({
    where: { id },
    data: {
      status: accept ? "accepted" : "queried",
      reviewedById: actor.id,
      reviewedAt: new Date(),
      reviewNote: note.trim() || null,
    },
  });
  if (
    accept &&
    p &&
    p.status === "active" &&
    R.shouldMarkCompleted(c.outcome, p.endDate, new Date())
  )
    await prisma.attachmentPlacement.update({
      where: { id: c.placementId },
      data: { status: "completed" },
    });
  await audit(
    actor,
    accept ? "COMPLETION_ACCEPTED" : "COMPLETION_QUERIED",
    "B6CompletionConfirmation",
    id,
    { outcome: c.outcome },
  );
  if (accept && p)
    await notify(
      [p.student.userId],
      "Your attachment is confirmed",
      c.outcome === "not_completed"
        ? "The college has recorded the employer's report. Contact the attachment office."
        : "The employer's completion report was accepted.",
    );
  if (!accept) {
    const emp = await prisma.employerProfile.findUnique({
      where: { employerId: p!.employerId },
      select: { userId: true },
    });
    await notify([emp?.userId, c.confirmedById], "Completion report queried", note.trim());
  }
  return { ok: true };
}

// ---- supervisor feedback (EMP-006)
export async function feedbackMine(actor: Actor) {
  const seat = await seatOf(actor);
  const ids = await placementIdsFor(actor, seat);
  const pls = await prisma.attachmentPlacement.findMany({
    where: { id: { in: ids }, status: { in: ["active", "completed"] } },
    select: { id: true, startDate: true, endDate: true, student: { select: { fullName: true } } },
  });
  const fs = await prisma.b6SupervisorFeedback.findMany({
    where: { placementId: { in: pls.map((p) => p.id) } },
    orderBy: { periodEnd: "desc" },
  });
  return {
    canGive: seat.orgRole !== "viewer",
    dimensions: R.DIMENSIONS,
    placements: pls.map((p) => ({
      id: p.id,
      trainee: p.student.fullName,
      startDate: p.startDate,
      endDate: p.endDate,
    })),
    items: fs.map((f) => ({
      id: f.id,
      placementId: f.placementId,
      trainee: pls.find((p) => p.id === f.placementId)?.student.fullName ?? "",
      periodEnd: f.periodEnd,
      ratings: f.ratings as Record<string, number>,
      mean: R.meanRating(f.ratings as Record<string, number>),
      strengths: f.strengths,
      improvements: f.improvements,
      acknowledged: !!f.acknowledgedAt,
    })),
  };
}
export async function giveFeedback(
  actor: Actor,
  placementId: string,
  i: { periodEnd: Date; ratings: Record<string, number>; strengths: string; improvements: string },
) {
  const seat = await seatOf(actor);
  if (seat.orgRole === "viewer") fail(403, "A viewer cannot give feedback.");
  await mayUsePlacement(actor, seat, placementId);
  const p = await prisma.attachmentPlacement.findUnique({
    where: { id: placementId },
    select: {
      startDate: true,
      endDate: true,
      status: true,
      student: { select: { userId: true, fullName: true } },
    },
  });
  if (!p) fail(404, "That placement does not exist.");
  const ex = await prisma.b6SupervisorFeedback.findMany({
    where: { placementId },
    select: { periodEnd: true },
  });
  const bad = R.feedbackProblem(
    i,
    p,
    ex.map((e) => e.periodEnd),
    new Date(),
  );
  if (bad) fail(400, bad);
  const row = await prisma.b6SupervisorFeedback.create({
    data: {
      placementId,
      authorId: actor.id,
      periodEnd: i.periodEnd,
      ratings: i.ratings as never,
      strengths: i.strengths.trim(),
      improvements: i.improvements.trim(),
    },
  });
  const flags = R.feedbackFlags(i.ratings);
  await audit(actor, "SUPERVISOR_FEEDBACK_GIVEN", "B6SupervisorFeedback", row.id, {
    placementId,
    flags,
  });
  if (flags.length) {
    const desk = await prisma.user.findMany({
      where: { role: "ATTACHMENT_OFFICER", isActive: true },
      select: { id: true },
    });
    await notify(
      desk.map((d) => d.id),
      "Low supervisor feedback",
      `A supervisor rated a trainee low on: ${flags.join(", ")}. See Employer feedback.`,
    );
  }
  return { id: row.id, flags };
}
export async function feedbackStaffList(actor: Actor, onlyFlagged: boolean) {
  if (!isIn(DESK_VIEW, actor.role)) fail(403, "Not available for your role.");
  const rows = await prisma.b6SupervisorFeedback.findMany({
    orderBy: { submittedAt: "desc" },
    take: 300,
  });
  const pls = await prisma.attachmentPlacement.findMany({
    where: { id: { in: rows.map((r) => r.placementId) } },
    select: {
      id: true,
      student: { select: { fullName: true } },
      employer: { select: { name: true } },
    },
  });
  const pm = new Map(pls.map((p) => [p.id, p]));
  const who = await people(rows.map((r) => r.authorId));
  const items = rows
    .map((r) => ({
      id: r.id,
      trainee: pm.get(r.placementId)?.student.fullName ?? "",
      employer: pm.get(r.placementId)?.employer.name ?? "",
      author: nameOf(who, r.authorId),
      periodEnd: r.periodEnd,
      ratings: r.ratings as Record<string, number>,
      mean: R.meanRating(r.ratings as Record<string, number>),
      flags: R.feedbackFlags(r.ratings as Record<string, number>),
      strengths: r.strengths,
      improvements: r.improvements,
      acknowledged: !!r.acknowledgedAt,
    }))
    .filter((x) => !onlyFlagged || x.flags.length);
  return {
    dimensions: R.DIMENSIONS,
    items,
    tally: {
      total: rows.length,
      flagged: items.filter((i) => i.flags.length).length,
      unacknowledged: items.filter((i) => i.flags.length && !i.acknowledged).length,
    },
  };
}
export async function acknowledgeFeedback(actor: Actor, id: string) {
  if (!isIn(DESK, actor.role)) fail(403, "Only the attachment officer acknowledges feedback.");
  const f = await prisma.b6SupervisorFeedback.findUnique({ where: { id } });
  if (!f) fail(404, "That feedback does not exist.");
  if (f.acknowledgedAt) fail(409, "Already acknowledged.");
  await prisma.b6SupervisorFeedback.update({
    where: { id },
    data: { acknowledgedAt: new Date(), acknowledgedById: actor.id },
  });
  return { ok: true };
}
