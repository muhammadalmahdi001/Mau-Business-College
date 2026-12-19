// A38 PRV027 — external examiner access restrictions. An examiner with an active assignment gets a restriction record: which categories (scripts, marks, moderation reports, syllabus, student names) for
// how long, and whether candidates are anonymised ("Candidate 001"). `check()` is the one gate; `present()` masks names; denials are written to the examiner access log. Maximum 90 days per grant.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { DAY, examinerMay, examinerProblem, maskName } from "./a38-prv-rules.js";
const SET = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "EXAMINATION_OFFICER", "QA_OFFICER"];
export async function set(
  actor: { id: string; role: string },
  o: {
    examinerUserId: string;
    courseId?: string;
    categories: string[];
    anonymise: boolean;
    days: number;
  },
  now = new Date(),
) {
  if (!SET.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = examinerProblem(o.categories, o.days);
  if (bad) return fail(400, bad);
  const u = await prisma.user.findUnique({
    where: { id: o.examinerUserId },
    select: { role: true },
  });
  if (!u || u.role !== "EXTERNAL_EXAMINER")
    return fail(400, "That account is not an external examiner.");
  const a = await prisma.examinerAssignment.findFirst({
    where: {
      examinerUserId: o.examinerUserId,
      status: "active",
      validTo: { gt: now },
      ...(o.courseId ? { courseId: o.courseId } : {}),
    },
  });
  if (!a) return fail(409, "The examiner has no active assignment for that course.");
  if (
    !o.anonymise &&
    o.categories.includes("student_names") === false &&
    o.categories.includes("scripts")
  )
    o.anonymise = true;
  await prisma.examinerAccessRestriction.updateMany({
    where: { examinerUserId: o.examinerUserId, courseId: o.courseId ?? null, revokedAt: null },
    data: { revokedAt: now },
  });
  const row = await prisma.examinerAccessRestriction.create({
    data: {
      examinerUserId: o.examinerUserId,
      courseId: o.courseId ?? null,
      categories: o.categories as never,
      anonymise: o.anonymise,
      expiresAt: new Date(Math.min(now.getTime() + o.days * DAY, a.validTo.getTime())),
      setById: actor.id,
    },
  });
  await audit(actor.id, "PRIVACY_EXAMINER_RESTRICTION_SET", "ExaminerAccessRestriction", row.id, {
    categories: o.categories,
  });
  return row;
}
export async function check(
  examinerUserId: string,
  courseId: string | null,
  category: string,
  now = new Date(),
) {
  const rows = await prisma.examinerAccessRestriction.findMany({
    where: { examinerUserId, revokedAt: null, OR: [{ courseId }, { courseId: null }] },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  const r = rows.find((x) =>
    examinerMay(
      { categories: x.categories as string[], expiresAt: x.expiresAt, revokedAt: x.revokedAt },
      category,
      now,
    ),
  );
  if (!r) {
    await prisma.examinerAccessLog
      .create({
        data: {
          examinerUserId,
          scope: category,
          action: "restricted_denied",
          allowed: false,
          courseId,
          detail: { rule: "PRV027" } as object,
        },
      })
      .catch(() => null);
    return { allowed: false as const, anonymise: true };
  }
  return { allowed: true as const, anonymise: r.anonymise };
}
/** Old behaviour stays the default: an examiner with no restriction record is not limited here. Once any record exists, only what it lists is allowed. */
export async function enforceIfRestricted(
  examinerUserId: string,
  courseId: string | null,
  category: string,
  now = new Date(),
) {
  if (
    !(await prisma.examinerAccessRestriction.count({ where: { examinerUserId, revokedAt: null } }))
  )
    return { allowed: true as const, anonymise: false };
  return check(examinerUserId, courseId, category, now);
}
export const present = (names: string[], anonymise: boolean) =>
  names.map((n, i) => maskName(n, anonymise, i));
export async function revoke(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!SET.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.examinerAccessRestriction.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: now },
  });
  if (!r.count) return fail(404, "No active restriction.");
  await audit(actor.id, "PRIVACY_EXAMINER_RESTRICTION_REVOKED", "ExaminerAccessRestriction", id);
  return { revoked: id };
}
export const list = async (actor: { role: string }, examinerUserId?: string) =>
  SET.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.examinerAccessRestriction.findMany({
        where: examinerUserId ? { examinerUserId } : {},
        orderBy: { createdAt: "desc" },
        take: 200,
      })
    : fail(403, "Not allowed.");
