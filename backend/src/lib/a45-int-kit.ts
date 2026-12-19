// A45 INT — shared guards for the integrity services: roles, loading a case with its parties, and one place that decides (and logs) who may see a confidential case.
export * from "./a44-kit.js";
import { prisma } from "./prisma.js";
import { fail, mustBeRole, type Actor } from "./a44-kit.js";
import { activeUsersWithRole } from "./a35-kit.js";
import { accessLevel, redactCase, type AccessLevel } from "./a45-int-rules.js";

export const CASE_STAFF = ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER"] as const;
export const INT_VIEWERS = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
  "AUDITOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGULATORY_INSPECTOR",
] as const;
export const INT_TEACH = [
  "TRAINER",
  "SUPER_ADMIN",
  "EXAMINATION_OFFICER",
  "REGISTRAR",
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
] as const;
export const mustCaseStaff = (a: Actor) =>
  mustBeRole(
    a,
    CASE_STAFF,
    "Only the registrar, examination office and administrators handle integrity cases.",
  );
export const mustViewInt = (a: Actor) =>
  mustBeRole(
    a,
    INT_VIEWERS,
    "Integrity reports are for the registry, examinations, QA, auditors and senior staff.",
  );
export const idsWithRoles = async (roles: string[]) => [
  ...new Set(
    (
      await Promise.all(roles.map((r) => activeUsersWithRole(r).catch(() => [] as string[])))
    ).flat(),
  ),
];

export type CaseCtx = {
  id: string;
  status: string;
  raisedBy: string;
  description: string;
  sanction: string | null;
  decisionNote: string | null;
  studentId: string;
  studentUserId: string | null;
  studentName: string;
  assignedToId: string | null;
  submissionId: string | null;
  createdAt: Date;
  decidedById: string | null;
  openedById: string | null;
  grantedUserIds: string[];
};
export async function caseCtx(caseId: string): Promise<CaseCtx> {
  const c = await prisma.integrityCase.findUnique({
    where: { id: caseId },
    include: { student: { select: { userId: true, fullName: true } } },
  });
  if (!c) return fail(404, "Case not found.");
  const [opened, grants] = await Promise.all([
    prisma.integrityCaseEvent.findFirst({
      where: { caseId, action: "opened" },
      orderBy: { createdAt: "asc" },
      select: { actorId: true },
    }),
    prisma.a45IntCaseAccess.findMany({
      where: { caseId, revokedAt: null },
      select: { userId: true },
    }),
  ]);
  return {
    id: c.id,
    status: c.status,
    raisedBy: c.raisedBy,
    description: c.description,
    sanction: c.sanction,
    decisionNote: c.decisionNote,
    studentId: c.studentId,
    studentUserId: c.student.userId ?? null,
    studentName: c.student.fullName,
    assignedToId: c.assignedToId,
    submissionId: c.submissionId,
    createdAt: c.createdAt,
    decidedById: c.decidedById,
    openedById: opened?.actorId ?? null,
    grantedUserIds: grants.map((g) => g.userId),
  };
}
export const levelOf = (actor: Actor, c: CaseCtx): AccessLevel =>
  accessLevel({
    role: actor.role,
    userId: actor.id,
    studentUserId: c.studentUserId,
    assignedToId: c.assignedToId,
    grantedUserIds: c.grantedUserIds,
    openedById: c.openedById,
  });
export async function logAccess(
  userId: string,
  caseId: string | null,
  action: string,
  allowed: boolean,
) {
  try {
    await prisma.a45IntAccessLog.create({ data: { caseId, userId, action, allowed } });
  } catch {
    /* the log must not block */
  }
}
/** Loads a case and enforces need-to-know. `need` is the lowest level the caller needs. Every attempt is logged. */
export async function openCase(
  actor: Actor,
  caseId: string,
  need: "full" | "own" | "summary",
  action: string,
): Promise<{ c: CaseCtx; level: AccessLevel }> {
  const c = await caseCtx(caseId);
  const level = levelOf(actor, c);
  const rank: Record<string, number> = { none: 0, summary: 1, own: 2, full: 3 };
  const ok =
    need === "full"
      ? level === "full"
      : need === "own"
        ? level === "full" || level === "own"
        : level !== "none";
  await logAccess(actor.id, caseId, action, ok);
  if (!ok) return fail(404, "Case not found.");
  void rank;
  return { c, level };
}
export { redactCase };
export async function assessmentCtx(assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { id: true, courseId: true, title: true, type: true, durationMinutes: true },
  });
  return a ?? fail(404, "Assessment not found.");
}
