// A18 — database side of the quality-review workflow. Rules (states, who may do what, dashboard, CSV) are in
// quality-review-rules.ts and are unit-tested without a database.
import { prisma } from "./prisma.js";
import { namesForUsers } from "./user-names.js";
import {
  ACTION_OPEN,
  MAX_EVIDENCE_PER_REVIEW,
  actionProblem,
  actionStatusProblem,
  assigneeProblem,
  dashboard,
  eventCsvRows,
  eventName,
  evidenceUrlProblem,
  isManager,
  isOverdue,
  isReviewAction,
  isTerminal,
  kindDef,
  mayRequest,
  mayView,
  nextStatus,
  parseDue,
  reviewCsvRows,
  type ExportEvent,
  type ExportReview,
  type ReviewAction,
  type SubjectType,
  type Who,
} from "./quality-review-rules.js";

export class QualityError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}

const audit = (
  userId: string,
  action: string,
  entityId: string,
  metadata: Record<string, unknown> = {},
) =>
  prisma.auditLog
    .create({
      data: { userId, action, entityType: "QualityReview", entityId, metadata: metadata as object },
    })
    .catch(() => undefined);

async function tell(userId: string | null | undefined, title: string, body: string) {
  if (!userId) return;
  await prisma.notification
    .create({
      data: { userId, channel: "in_app", title, body: body.slice(0, 500), sentAt: new Date() },
    })
    .catch(() => undefined);
}

/** Display names; staff without a profile (external examiners, for one) fall back to their sign-in email. */
export async function displayNames(
  ids: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const clean = [...new Set(ids.filter((x): x is string => !!x))];
  const out = new Map<string, string>();
  if (!clean.length) return out;
  const names = await namesForUsers(clean);
  for (const [id, n] of names) out.set(id, n.name);
  const missing = clean.filter((id) => !out.has(id));
  if (missing.length)
    for (const u of await prisma.user.findMany({
      where: { id: { in: missing } },
      select: { id: true, email: true },
    }))
      out.set(u.id, u.email);
  return out;
}

/** Resolves the thing under review and a readable label for it, or throws 404. */
export async function resolveSubject(subjectType: SubjectType, subjectId: string): Promise<string> {
  const missing = () => new QualityError("That item was not found.", 404, "SUBJECT_NOT_FOUND");
  if (subjectType === "course") {
    const c = await prisma.course.findUnique({
      where: { id: subjectId },
      select: { title: true, unit: { select: { code: true } } },
    });
    if (!c) throw missing();
    return `${c.unit?.code ?? "Course"} — ${c.title}`;
  }
  if (subjectType === "programme") {
    const p = await prisma.programme.findUnique({
      where: { id: subjectId },
      select: { name: true },
    });
    if (!p) throw missing();
    return p.name;
  }
  if (subjectType === "assessment") {
    const a = await prisma.assessment.findUnique({
      where: { id: subjectId },
      select: { title: true, course: { select: { title: true } } },
    });
    if (!a) throw missing();
    return `${a.title} (${a.course?.title ?? "course"})`;
  }
  const r = await prisma.complianceRequirement.findUnique({
    where: { id: subjectId },
    select: { regulator: true, requirement: true },
  });
  if (!r) throw missing();
  return `${r.regulator}: ${r.requirement.slice(0, 90)}`;
}

export type CreateInput = {
  kind: string;
  subjectId: string;
  title: string;
  scope?: string;
  dueDate?: string | null;
  assigneeId?: string | null;
  nextReviewDue?: string | null;
};

export async function createReview(actor: Who, input: CreateInput) {
  if (!mayRequest(actor.role))
    throw new QualityError("Your role cannot open quality reviews.", 403, "FORBIDDEN");
  const kind = kindDef(input.kind);
  if (!kind) throw new QualityError("Choose one of the listed review types.", 400, "BAD_KIND");
  const title = input.title.trim();
  if (title.length < 3) throw new QualityError("Give the review a title.", 400, "BAD_TITLE");
  const due = parseDue(input.dueDate, new Date());
  if (!due.ok) throw new QualityError(due.message, 400, "BAD_DATE");
  const next = parseDue(input.nextReviewDue, new Date());
  if (!next.ok) throw new QualityError(next.message, 400, "BAD_DATE");
  const label = await resolveSubject(kind.subjectType, input.subjectId);
  const dup = await prisma.qualityReview.count({
    where: {
      kind: kind.key,
      subjectType: kind.subjectType,
      subjectId: input.subjectId,
      status: { in: ["requested", "in_review", "changes_requested"] },
    },
  });
  if (dup > 0)
    throw new QualityError(
      "A review of this kind is already open for this item.",
      409,
      "DUPLICATE_OPEN",
    );
  let assigneeId: string | null = null;
  if (input.assigneeId) {
    if (!isManager(actor.role))
      throw new QualityError(
        "Only a quality manager can name the reviewer. Ask for the review and a manager will assign it.",
        403,
        "FORBIDDEN",
      );
    const a = await prisma.user.findUnique({
      where: { id: input.assigneeId },
      select: { id: true, role: true, isActive: true },
    });
    const problem = assigneeProblem(
      kind.key,
      a ? { id: a.id, role: a.role, active: a.isActive } : null,
      actor.id,
    );
    if (problem) throw new QualityError(problem, 400, "BAD_ASSIGNEE");
    assigneeId = a!.id;
  }
  const review = await prisma.qualityReview.create({
    data: {
      kind: kind.key,
      subjectType: kind.subjectType,
      subjectId: input.subjectId,
      subjectLabel: label,
      title,
      scope: input.scope?.trim() || null,
      requestedById: actor.id,
      assigneeId,
      dueDate: due.value,
      nextReviewDue: next.value,
      events: {
        create: [
          {
            actorId: actor.id,
            action: "created",
            toStatus: "requested",
            note: input.scope?.trim() || null,
          },
          ...(assigneeId ? [{ actorId: actor.id, action: "assigned", note: assigneeId }] : []),
        ],
      },
    },
  });
  await audit(actor.id, "quality.review.create", review.id, {
    kind: kind.key,
    subjectId: input.subjectId,
  });
  await tell(assigneeId, "A quality review is waiting for you", `${kind.label}: ${label}`);
  return review;
}

export type ListFilter = {
  status?: string;
  kind?: string;
  assigneeId?: string;
  requestedById?: string;
  subjectType?: string;
  subjectId?: string;
  overdue?: boolean;
  open?: boolean;
  take?: number;
};

export async function listReviews(actor: Who, f: ListFilter) {
  if (!mayView(actor.role))
    throw new QualityError("Your role cannot see quality reviews.", 403, "FORBIDDEN");
  const now = new Date();
  const rows = await prisma.qualityReview.findMany({
    where: {
      ...(f.status ? { status: f.status } : {}),
      ...(f.kind ? { kind: f.kind } : {}),
      ...(f.assigneeId ? { assigneeId: f.assigneeId } : {}),
      ...(f.requestedById ? { requestedById: f.requestedById } : {}),
      ...(f.subjectType ? { subjectType: f.subjectType } : {}),
      ...(f.subjectId ? { subjectId: f.subjectId } : {}),
      ...(f.open ? { status: { in: ["requested", "in_review", "changes_requested"] } } : {}),
    },
    orderBy: [{ createdAt: "desc" }],
    take: Math.min(Math.max(f.take ?? 200, 1), 500),
    include: { _count: { select: { evidence: true } } },
  });
  const names = await displayNames(
    rows.flatMap((r) => [r.requestedById, r.assigneeId, r.decidedById]),
  );
  const out = rows.map((r) => ({
    ...r,
    overdue: isOverdue(r, now),
    requestedByName: names.get(r.requestedById) ?? "Unknown",
    assigneeName: r.assigneeId ? (names.get(r.assigneeId) ?? "Unknown") : null,
    decidedByName: r.decidedById ? (names.get(r.decidedById) ?? "Unknown") : null,
    evidenceCount: r._count.evidence,
  }));
  return f.overdue ? out.filter((r) => r.overdue) : out;
}

async function openActionCount(reviewId: string): Promise<number> {
  return prisma.correctiveAction.count({
    where: { qualityReviewId: reviewId, status: { in: [...ACTION_OPEN] } },
  });
}

function allowedFor(
  actor: Who,
  r: { status: string; requestedById: string; assigneeId: string | null },
  openActions: number,
): ReviewAction[] {
  const probe = { status: r.status, requestedById: r.requestedById, assigneeId: r.assigneeId };
  const note = "x".repeat(20);
  return (
    [
      "start",
      "request_changes",
      "resubmit",
      "approve",
      "reject",
      "withdraw",
      "reopen",
    ] as ReviewAction[]
  ).filter((a) => actionProblem(a, probe, actor, { note, openActions }) === null);
}

export async function getReview(actor: Who, id: string) {
  if (!mayView(actor.role))
    throw new QualityError("Your role cannot see quality reviews.", 403, "FORBIDDEN");
  const r = await prisma.qualityReview.findUnique({
    where: { id },
    include: {
      events: { orderBy: { createdAt: "asc" } },
      evidence: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!r) throw new QualityError("Review not found.", 404, "NOT_FOUND");
  const actions = await prisma.correctiveAction.findMany({
    where: { qualityReviewId: id },
    orderBy: { createdAt: "asc" },
  });
  const names = await displayNames([
    r.requestedById,
    r.assigneeId,
    r.decidedById,
    ...r.events.map((e) => e.actorId),
    ...r.evidence.map((e) => e.addedById),
    ...actions.map((a) => a.assignedToId),
  ]);
  const n = (x: string | null) => (x ? (names.get(x) ?? "Unknown") : null);
  const openActions = actions.filter((a) =>
    (ACTION_OPEN as readonly string[]).includes(a.status),
  ).length;
  return {
    ...r,
    overdue: isOverdue(r, new Date()),
    requestedByName: n(r.requestedById),
    assigneeName: n(r.assigneeId),
    decidedByName: n(r.decidedById),
    events: r.events.map((e) => ({ ...e, actorName: n(e.actorId) })),
    evidence: r.evidence.map((e) => ({ ...e, addedByName: n(e.addedById) })),
    actions: actions.map((a) => ({ ...a, assignedToName: n(a.assignedToId) })),
    openActions,
    allowedActions: allowedFor(actor, r, openActions),
    canAssign: isManager(actor.role) && !isTerminal(r.status),
  };
}

export async function assignReview(actor: Who, id: string, assigneeId: string) {
  if (!isManager(actor.role))
    throw new QualityError("Only a quality manager can name the reviewer.", 403, "FORBIDDEN");
  const r = await prisma.qualityReview.findUnique({ where: { id } });
  if (!r) throw new QualityError("Review not found.", 404, "NOT_FOUND");
  if (isTerminal(r.status))
    throw new QualityError(
      "This review is finished. Reopen it to change the reviewer.",
      409,
      "TERMINAL",
    );
  if (r.assigneeId === assigneeId)
    throw new QualityError("That person is already the reviewer.", 409, "NO_CHANGE");
  const a = await prisma.user.findUnique({
    where: { id: assigneeId },
    select: { id: true, role: true, isActive: true },
  });
  const problem = assigneeProblem(
    r.kind,
    a ? { id: a.id, role: a.role, active: a.isActive } : null,
    r.requestedById,
  );
  if (problem) throw new QualityError(problem, 400, "BAD_ASSIGNEE");
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.qualityReview.update({ where: { id }, data: { assigneeId } });
    await tx.qualityReviewEvent.create({
      data: { reviewId: id, actorId: actor.id, action: "assigned", note: assigneeId },
    });
    return u;
  });
  await audit(actor.id, "quality.review.assign", id, { assigneeId, previous: r.assigneeId });
  await tell(
    assigneeId,
    "A quality review is waiting for you",
    `${kindDef(r.kind)?.label ?? "Review"}: ${r.subjectLabel}`,
  );
  return updated;
}

export async function takeAction(actor: Who, id: string, actionRaw: string, note?: string) {
  if (!isReviewAction(actionRaw))
    throw new QualityError("That is not a review action.", 400, "BAD_ACTION");
  const action: ReviewAction = actionRaw;
  const r = await prisma.qualityReview.findUnique({ where: { id } });
  if (!r) throw new QualityError("Review not found.", 404, "NOT_FOUND");
  if (!mayView(actor.role) && r.assigneeId !== actor.id)
    throw new QualityError("Your role cannot work on quality reviews.", 403, "FORBIDDEN"); // B10: a named reviewer may always act on their own review
  if (actor.role === "TRAINER" && r.subjectType === "course") {
    // B10: peer moderation needs independence
    const { canTeachCourse } = await import("./course-access.js");
    if (await canTeachCourse(actor as never, r.subjectId))
      throw new QualityError(
        "You teach this course, so someone else must review it.",
        403,
        "CONFLICT_OF_INTEREST",
      );
  }
  const openActions = action === "approve" ? await openActionCount(id) : 0;
  const problem = actionProblem(action, r, actor, { note, openActions });
  if (problem)
    throw new QualityError(
      problem,
      problem.startsWith("Only") || problem.startsWith("You asked") ? 403 : 409,
      "NOT_ALLOWED",
    );
  const to = nextStatus(action);
  const decided = action === "approve" || action === "reject";
  const clean = note?.trim() || null;
  const updated = await prisma.$transaction(async (tx) => {
    // The status in the filter makes two people deciding at once safe: only one update matches.
    const res = await tx.qualityReview.updateMany({
      where: { id, status: r.status },
      data: {
        status: to,
        ...(decided ? { decisionNote: clean, decidedById: actor.id, decidedAt: new Date() } : {}),
        ...(action === "reopen" ? { decisionNote: null, decidedById: null, decidedAt: null } : {}),
      },
    });
    if (res.count === 0)
      throw new QualityError(
        "Someone else just changed this review. Reload and try again.",
        409,
        "CONFLICT",
      );
    await tx.qualityReviewEvent.create({
      data: {
        reviewId: id,
        actorId: actor.id,
        action: eventName(action),
        fromStatus: r.status,
        toStatus: to,
        note: clean,
      },
    });
    // CMP034 — an approved programme review lands in the programme's review log, with the date the next one is due.
    if (action === "approve" && r.kind === "programme_review") {
      await tx.programmeReview.create({
        data: {
          programmeId: r.subjectId,
          reviewedById: actor.id,
          findings: clean ?? r.title,
          recommendedActions: r.scope,
          nextReviewDue: r.nextReviewDue,
        },
      });
    }
    return tx.qualityReview.findUnique({ where: { id } });
  });
  await audit(actor.id, `quality.review.${eventName(action)}`, id, { from: r.status, to });
  const subjectLine = `${kindDef(r.kind)?.label ?? "Review"}: ${r.subjectLabel}`;
  if (decided || action === "request_changes")
    await tell(
      r.requestedById,
      `Your quality review was ${action === "approve" ? "approved" : action === "reject" ? "rejected" : "sent back for changes"}`,
      `${subjectLine}. ${clean ?? ""}`,
    );
  if (action === "resubmit" || action === "reopen")
    await tell(r.assigneeId, "A quality review is back with you", subjectLine);
  return updated;
}

export async function addEvidence(
  actor: Who,
  id: string,
  input: { title: string; url: string; description?: string },
) {
  const r = await prisma.qualityReview.findUnique({
    where: { id },
    select: { id: true, status: true, requestedById: true, assigneeId: true },
  });
  if (!r) throw new QualityError("Review not found.", 404, "NOT_FOUND");
  if (!isManager(actor.role) && r.requestedById !== actor.id && r.assigneeId !== actor.id)
    throw new QualityError("Only the people on this review can attach evidence.", 403, "FORBIDDEN");
  if (r.status === "withdrawn")
    throw new QualityError("This review was withdrawn.", 409, "TERMINAL");
  const title = input.title.trim();
  if (title.length < 2) throw new QualityError("Give the evidence a title.", 400, "BAD_TITLE");
  const bad = evidenceUrlProblem(input.url);
  if (bad) throw new QualityError(bad, 400, "BAD_URL");
  const count = await prisma.qualityReviewEvidence.count({ where: { reviewId: id } });
  if (count >= MAX_EVIDENCE_PER_REVIEW)
    throw new QualityError(
      `A review can hold ${MAX_EVIDENCE_PER_REVIEW} evidence items.`,
      409,
      "LIMIT",
    );
  const row = await prisma.$transaction(async (tx) => {
    const e = await tx.qualityReviewEvidence.create({
      data: {
        reviewId: id,
        title,
        url: input.url.trim(),
        description: input.description?.trim() || null,
        addedById: actor.id,
      },
    });
    await tx.qualityReviewEvent.create({
      data: { reviewId: id, actorId: actor.id, action: "evidence_added", note: title },
    });
    return e;
  });
  await audit(actor.id, "quality.review.evidence", id, { evidenceId: row.id });
  return row;
}

/** QA019 — one place to search every piece of review evidence. */
export async function searchEvidence(actor: Who, q: string, kind?: string) {
  if (!mayView(actor.role))
    throw new QualityError("Your role cannot see quality reviews.", 403, "FORBIDDEN");
  const term = q.trim();
  const rows = await prisma.qualityReviewEvidence.findMany({
    where: {
      ...(term
        ? {
            OR: [
              { title: { contains: term, mode: "insensitive" } },
              { description: { contains: term, mode: "insensitive" } },
              { review: { subjectLabel: { contains: term, mode: "insensitive" } } },
            ],
          }
        : {}),
      ...(kind ? { review: { kind } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      review: { select: { id: true, kind: true, title: true, subjectLabel: true, status: true } },
    },
  });
  const names = await displayNames(rows.map((r) => r.addedById));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    url: r.url,
    description: r.description,
    createdAt: r.createdAt,
    addedByName: names.get(r.addedById) ?? "Unknown",
    review: r.review,
  }));
}

export async function addCorrectiveAction(
  actor: Who,
  id: string,
  input: { description: string; assignedToId: string; dueDate?: string | null },
) {
  const r = await prisma.qualityReview.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      assigneeId: true,
      requestedById: true,
      subjectLabel: true,
      kind: true,
    },
  });
  if (!r) throw new QualityError("Review not found.", 404, "NOT_FOUND");
  if (!isManager(actor.role) && r.assigneeId !== actor.id)
    throw new QualityError(
      "Only the reviewer or a quality manager can raise actions.",
      403,
      "FORBIDDEN",
    );
  if (isTerminal(r.status))
    throw new QualityError("This review is finished. Reopen it to add actions.", 409, "TERMINAL");
  const description = input.description.trim();
  if (description.length < 5)
    throw new QualityError("Describe what has to be done.", 400, "BAD_DESCRIPTION");
  const due = parseDue(input.dueDate, new Date());
  if (!due.ok) throw new QualityError(due.message, 400, "BAD_DATE");
  const owner = await prisma.user.findUnique({
    where: { id: input.assignedToId },
    select: { id: true, isActive: true, role: true },
  });
  if (!owner || !owner.isActive)
    throw new QualityError("Pick an active staff member to own the action.", 400, "BAD_OWNER");
  if (["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"].includes(owner.role))
    throw new QualityError("Actions are owned by staff.", 400, "BAD_OWNER");
  const action = await prisma.$transaction(async (tx) => {
    const a = await tx.correctiveAction.create({
      data: {
        description,
        assignedToId: owner.id,
        dueDate: due.value,
        createdById: actor.id,
        qualityReviewId: id,
      },
    });
    await tx.qualityReviewEvent.create({
      data: {
        reviewId: id,
        actorId: actor.id,
        action: "action_added",
        note: description.slice(0, 200),
      },
    });
    return a;
  });
  await audit(actor.id, "quality.review.action", id, { actionId: action.id });
  await tell(
    owner.id,
    "A corrective action was assigned to you",
    `${r.subjectLabel}: ${description}`,
  );
  return action;
}

/**
 * Moves a corrective action along (QA018). Used by the compliance route too, so every action — whether it came from a
 * requirement, a committee agenda item or a quality review — follows the same states and keeps a close date.
 */
export async function updateCorrectiveAction(
  actor: Who,
  actionId: string,
  input: { status: string; evidenceUrl?: string },
) {
  const a = await prisma.correctiveAction.findUnique({ where: { id: actionId } });
  if (!a) throw new QualityError("Corrective action not found.", 404, "NOT_FOUND");
  const owner = a.assignedToId === actor.id;
  if (!owner && !["QA_OFFICER", "SUPER_ADMIN"].includes(actor.role))
    throw new QualityError(
      "Only the owner or a quality officer can update this action.",
      403,
      "FORBIDDEN",
    );
  const problem = actionStatusProblem(a.status, input.status);
  if (problem) throw new QualityError(problem, 409, "BAD_TRANSITION");
  if (
    (input.status === "verified" || input.status === "closed") &&
    owner &&
    !["QA_OFFICER", "SUPER_ADMIN"].includes(actor.role)
  ) {
    throw new QualityError(
      "The owner can start an action; a quality officer verifies and closes it.",
      403,
      "FORBIDDEN",
    );
  }
  if (input.evidenceUrl) {
    const bad = evidenceUrlProblem(input.evidenceUrl);
    if (bad) throw new QualityError(bad, 400, "BAD_URL");
  }
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.correctiveAction.update({
      where: { id: actionId },
      data: {
        status: input.status,
        ...(input.evidenceUrl ? { evidenceUrl: input.evidenceUrl } : {}),
        closedAt: input.status === "closed" ? new Date() : null,
      },
    });
    if (a.qualityReviewId)
      await tx.qualityReviewEvent.create({
        data: {
          reviewId: a.qualityReviewId,
          actorId: actor.id,
          action: "action_updated",
          fromStatus: a.status,
          toStatus: input.status,
          note: a.description.slice(0, 200),
        },
      });
    return u;
  });
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: "CORRECTIVE_ACTION_UPDATED",
        entityType: "CorrectiveAction",
        entityId: actionId,
        metadata: { from: a.status, to: input.status },
      },
    })
    .catch(() => undefined);
  return updated;
}

/** QA026, DASH010 — what the quality office needs at a glance. */
export async function qualityDashboard(actor: Who) {
  if (!mayView(actor.role))
    throw new QualityError("Your role cannot see the quality dashboard.", 403, "FORBIDDEN");
  const now = new Date();
  const [rows, openActions, overdueActions, unmetMandatory, reviewOverdue, recent] =
    await Promise.all([
      prisma.qualityReview.findMany({
        select: {
          kind: true,
          status: true,
          dueDate: true,
          createdAt: true,
          decidedAt: true,
          assigneeId: true,
        },
        take: 5000,
      }),
      prisma.correctiveAction.count({ where: { status: { in: [...ACTION_OPEN] } } }),
      prisma.correctiveAction.count({
        where: { status: { in: [...ACTION_OPEN] }, dueDate: { lt: now } },
      }),
      prisma.complianceRequirement.count({ where: { mandatory: true, status: { not: "met" } } }),
      prisma.complianceRequirement.count({ where: { nextReviewDue: { lt: now } } }),
      prisma.qualityReview.findMany({
        orderBy: { updatedAt: "desc" },
        take: 8,
        select: {
          id: true,
          kind: true,
          title: true,
          subjectLabel: true,
          status: true,
          updatedAt: true,
        },
      }),
    ]);
  return {
    ...dashboard(rows, now),
    correctiveActions: { open: openActions, overdue: overdueActions },
    requirements: { unmetMandatory, reviewOverdue },
    recent,
  };
}

/** QA023 — every decision taken about one thing, newest first. */
export async function decisionHistory(actor: Who, subjectType: string, subjectId: string) {
  if (!mayView(actor.role))
    throw new QualityError("Your role cannot see quality reviews.", 403, "FORBIDDEN");
  const rows = await prisma.qualityReview.findMany({
    where: { subjectType, subjectId, status: { in: ["approved", "rejected"] } },
    orderBy: { decidedAt: "desc" },
    take: 100,
  });
  const names = await displayNames(rows.map((r) => r.decidedById));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    kindLabel: kindDef(r.kind)?.label ?? r.kind,
    title: r.title,
    status: r.status,
    decisionNote: r.decisionNote,
    decidedAt: r.decidedAt,
    decidedByName: r.decidedById ? (names.get(r.decidedById) ?? "Unknown") : null,
  }));
}

/** QA025, QA030 — review register and its full event trail as rows ready for CSV. */
export async function exportRows(actor: Who, f: ListFilter) {
  if (!mayView(actor.role))
    throw new QualityError("Your role cannot export quality reviews.", 403, "FORBIDDEN");
  const rows = await prisma.qualityReview.findMany({
    where: { ...(f.status ? { status: f.status } : {}), ...(f.kind ? { kind: f.kind } : {}) },
    orderBy: { createdAt: "asc" },
    take: 5000,
    include: { events: { orderBy: { createdAt: "asc" } }, _count: { select: { evidence: true } } },
  });
  const ids = rows.map((r) => r.id);
  const actions = ids.length
    ? await prisma.correctiveAction.findMany({
        where: { qualityReviewId: { in: ids } },
        select: { qualityReviewId: true, status: true },
      })
    : [];
  const names = await displayNames(
    rows.flatMap((r) => [r.requestedById, r.assigneeId, ...r.events.map((e) => e.actorId)]),
  );
  const nm = (x: string | null) => (x ? (names.get(x) ?? "Unknown") : "");
  const reviews: ExportReview[] = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    subjectLabel: r.subjectLabel,
    title: r.title,
    status: r.status,
    requestedBy: nm(r.requestedById),
    assignee: nm(r.assigneeId),
    dueDate: r.dueDate,
    createdAt: r.createdAt,
    decidedAt: r.decidedAt,
    decisionNote: r.decisionNote,
    evidenceCount: r._count.evidence,
    openActions: actions.filter(
      (a) => a.qualityReviewId === r.id && (ACTION_OPEN as readonly string[]).includes(a.status),
    ).length,
    closedActions: actions.filter(
      (a) => a.qualityReviewId === r.id && !(ACTION_OPEN as readonly string[]).includes(a.status),
    ).length,
  }));
  const events: ExportEvent[] = rows.flatMap((r) =>
    r.events.map((e) => ({
      reviewId: r.id,
      createdAt: e.createdAt,
      actor: nm(e.actorId),
      action: e.action,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      note: e.note,
    })),
  );
  await audit(actor.id, "quality.review.export", "register", {
    rows: reviews.length,
    filter: { status: f.status ?? null, kind: f.kind ?? null },
  });
  return { reviews: reviewCsvRows(reviews), events: eventCsvRows(events) };
}

/** Staff a reviewer, action owner or examiner can be picked from. Learners and employers are never listed. */
export async function listStaffPeople(actor: Who, opts: { role?: string; q?: string } = {}) {
  if (
    !mayView(actor.role) &&
    !["HR_OFFICER", "ICT_ADMIN", "EXAMINATION_OFFICER"].includes(actor.role)
  )
    throw new QualityError("Your role cannot list staff.", 403, "FORBIDDEN");
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      role: opts.role
        ? (opts.role as never)
        : { notIn: ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER"] as never[] },
    },
    select: { id: true, email: true, role: true },
    orderBy: { email: "asc" },
    take: 500,
  });
  const names = await displayNames(users.map((u) => u.id));
  const term = (opts.q ?? "").trim().toLowerCase();
  return users
    .map((u) => ({ id: u.id, name: names.get(u.id) ?? u.email, role: u.role, email: u.email }))
    .filter(
      (u) => !term || u.name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term),
    )
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 200);
}

/** Pickers for screens: find a course, programme, unit, assessment or requirement by words instead of by id. */
export async function searchSubjects(actor: Who, type: string, q: string) {
  const ok = mayView(actor.role) || ["HR_OFFICER", "ICT_ADMIN"].includes(actor.role);
  if (!ok) throw new QualityError("Your role cannot search this list.", 403, "FORBIDDEN");
  const term = q.trim();
  const like = term ? { contains: term, mode: "insensitive" as const } : undefined;
  if (type === "programme")
    return (
      await prisma.programme.findMany({
        where: like ? { name: like } : {},
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 30,
      })
    ).map((p) => ({ id: p.id, label: p.name }));
  if (type === "unit")
    return (
      await prisma.unit.findMany({
        where: like ? { OR: [{ code: like }, { title: like }] } : {},
        select: { id: true, code: true, title: true },
        orderBy: { code: "asc" },
        take: 30,
      })
    ).map((u) => ({ id: u.id, label: `${u.code} ${u.title}` }));
  if (type === "course")
    return (
      await prisma.course.findMany({
        where: { archivedAt: null, isTemplate: false, ...(like ? { title: like } : {}) },
        select: { id: true, title: true, unit: { select: { code: true } } },
        orderBy: { title: "asc" },
        take: 30,
      })
    ).map((c) => ({ id: c.id, label: `${c.unit?.code ?? ""} ${c.title}`.trim() }));
  if (type === "assessment")
    return (
      await prisma.assessment.findMany({
        where: like ? { title: like } : {},
        select: { id: true, title: true, course: { select: { title: true } } },
        orderBy: { id: "desc" },
        take: 30,
      })
    ).map((a) => ({ id: a.id, label: `${a.title} (${a.course?.title ?? "course"})` }));
  if (type === "requirement")
    return (
      await prisma.complianceRequirement.findMany({
        where: like ? { requirement: like } : {},
        select: { id: true, regulator: true, requirement: true },
        orderBy: { createdAt: "desc" },
        take: 30,
      })
    ).map((r) => ({ id: r.id, label: `${r.regulator}: ${r.requirement.slice(0, 80)}` }));
  throw new QualityError(
    "Search programmes, units, courses, assessments or requirements.",
    400,
    "BAD_TYPE",
  );
}
