// A34 QA020 — reviewer assignment for any kind of review (marking guide, rubric, resource, accessibility, integrity policy): who may review what, workload limits, reassignment, withdrawal.
import { prisma } from "./prisma.js";
import { assignProblem, defaultDue, dueProblem, KINDS } from "./a34-qa-rules.js";
import { audit, fail, notify } from "./a34-kit.js";
import { kindLabel, kindOf, loadSubject, reviewOf } from "./qa-review-core.js";

type Actor = { id: string; role: string };
const MANAGERS = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
];
export async function assignReviewer(
  input: {
    kind: string;
    subjectType: string;
    subjectId: string;
    reviewerId: string;
    dueAt?: Date | null;
  },
  actor: Actor,
) {
  if (!MANAGERS.includes(actor.role)) fail(403, "You can't assign reviewers.");
  const kind = kindOf(input.kind);
  const subject = await loadSubject(input.subjectType, input.subjectId);
  const reviewer = await prisma.user.findUnique({
    where: { id: input.reviewerId },
    select: { id: true, role: true },
  });
  if (!reviewer) return fail(404, "Reviewer not found.");
  const [openForSubject, openForReviewer, already] = await Promise.all([
    prisma.qaReview.count({
      where: { kind, subjectType: subject.type, subjectId: subject.id, status: "assigned" },
    }),
    prisma.qaReview.count({ where: { reviewerId: reviewer.id, status: "assigned" } }),
    prisma.qaReview.findFirst({
      where: {
        kind,
        subjectType: subject.type,
        subjectId: subject.id,
        reviewerId: reviewer.id,
        status: "assigned",
      },
      select: { id: true },
    }),
  ]);
  const bad = assignProblem({
    kind,
    subjectType: subject.type,
    reviewerId: reviewer.id,
    ownerId: subject.ownerId,
    reviewerRole: reviewer.role,
    openForSubject,
    openForReviewer,
    alreadyAssigned: !!already,
  });
  if (bad) fail(409, bad);
  const now = new Date();
  const due = input.dueAt === undefined ? defaultDue(kind, now) : input.dueAt;
  const dp = dueProblem(due, now);
  if (dp) fail(400, dp);
  const row = await prisma.qaReview.create({
    data: {
      kind,
      subjectType: subject.type,
      subjectId: subject.id,
      subjectVersion: subject.version,
      reviewerId: reviewer.id,
      assignedById: actor.id,
      dueAt: due,
    },
  });
  await notify(
    reviewer.id,
    `${kindLabel(kind)} assigned`,
    `${subject.title}${due ? ` — due ${due.toISOString().slice(0, 10)}` : ""}`,
  );
  await audit(actor.id, "QA_REVIEWER_ASSIGNED", "QaReview", row.id, {
    kind,
    subjectType: subject.type,
    subjectId: subject.id,
    reviewerId: reviewer.id,
  });
  return row;
}
export async function reassignReview(reviewId: string, newReviewerId: string, actor: Actor) {
  if (!MANAGERS.includes(actor.role)) fail(403, "You can't reassign reviews.");
  const r = await reviewOf(reviewId);
  if (r.status !== "assigned") fail(409, "Only an open review can be reassigned.");
  const nu = await prisma.user.findUnique({
    where: { id: newReviewerId },
    select: { id: true, role: true },
  });
  if (!nu) return fail(404, "Reviewer not found.");
  const subject = await loadSubject(r.subjectType, r.subjectId);
  const [openSubject, openRev, already] = await Promise.all([
    prisma.qaReview.count({
      where: {
        kind: r.kind,
        subjectType: r.subjectType,
        subjectId: r.subjectId,
        status: "assigned",
        NOT: { id: r.id },
      },
    }),
    prisma.qaReview.count({ where: { reviewerId: nu.id, status: "assigned" } }),
    prisma.qaReview.findFirst({
      where: {
        kind: r.kind,
        subjectType: r.subjectType,
        subjectId: r.subjectId,
        reviewerId: nu.id,
        status: "assigned",
      },
      select: { id: true },
    }),
  ]);
  const bad = assignProblem({
    kind: r.kind,
    subjectType: r.subjectType,
    reviewerId: nu.id,
    ownerId: subject.ownerId,
    reviewerRole: nu.role,
    openForSubject: openSubject,
    openForReviewer: openRev,
    alreadyAssigned: !!already,
  });
  if (bad) fail(409, bad);
  const row = await prisma.qaReview.update({
    where: { id: r.id },
    data: { reviewerId: nu.id, remindedAt: null, escalatedAt: null },
  });
  await notify(nu.id, `${kindLabel(r.kind)} assigned`, subject.title);
  await notify(
    r.reviewerId,
    `${kindLabel(r.kind)} reassigned`,
    `${subject.title} was given to someone else.`,
  );
  await audit(actor.id, "QA_REVIEW_REASSIGNED", "QaReview", r.id, {
    from: r.reviewerId,
    to: nu.id,
  });
  return row;
}
export async function withdrawReview(reviewId: string, reason: string, actor: Actor) {
  if (!MANAGERS.includes(actor.role)) fail(403, "You can't withdraw reviews.");
  if (reason.trim().length < 5) fail(400, "Say why the review is withdrawn.");
  const r = await reviewOf(reviewId);
  if (r.status !== "assigned") fail(409, "Only an open review can be withdrawn.");
  const row = await prisma.qaReview.update({
    where: { id: r.id },
    data: { status: "withdrawn", note: reason.trim(), decidedAt: new Date() },
  });
  await audit(actor.id, "QA_REVIEW_WITHDRAWN", "QaReview", r.id, { reason });
  await notify(r.reviewerId, "Review withdrawn", reason.trim());
  return row;
}
export const myReviewQueue = (userId: string) =>
  prisma.qaReview.findMany({
    where: { reviewerId: userId, status: "assigned" },
    orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
    take: 100,
  });
/** Who could take a review: eligible roles and their current load (so a manager picks someone with room). */
export async function eligibleReviewers(kind: string, subjectType: string, subjectId: string) {
  const k = KINDS[kindOf(kind)];
  const subject = await loadSubject(subjectType, subjectId);
  const users = await prisma.user.findMany({
    where: { role: { in: k.roles as never[] }, NOT: { id: subject.ownerId ?? "-" } },
    select: { id: true, email: true, role: true },
    take: 200,
  });
  const load = await prisma.qaReview.groupBy({
    by: ["reviewerId"],
    where: { status: "assigned", reviewerId: { in: users.map((u) => u.id) } },
    _count: { _all: true },
  });
  const by = new Map(load.map((l) => [l.reviewerId, l._count._all]));
  return users
    .map((u) => ({ ...u, openReviews: by.get(u.id) ?? 0 }))
    .sort((a, b) => a.openReviews - b.openReviews)
    .slice(0, 50);
}
export const reviewsForSubject = (subjectType: string, subjectId: string) =>
  prisma.qaReview.findMany({
    where: { subjectType, subjectId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
