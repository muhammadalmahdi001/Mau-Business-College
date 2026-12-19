// A32 EXM025 — who may open the paper, and not before its release time. Enforced when a student opens an attempt.
import { prisma } from "./prisma.js";
import { contentAccess, restrictionProblem } from "./exam-ops-rules.js";
import { logExamAccess } from "./exam-access-log-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function setRestriction(
  assessmentId: string,
  level: string,
  releaseAt: Date | null,
  actorId: string,
) {
  const bad = restrictionProblem(level);
  if (bad) fail(400, bad);
  if (!(await prisma.assessment.findUnique({ where: { id: assessmentId }, select: { id: true } })))
    fail(404, "Assessment not found.");
  const row = await prisma.examContentRestriction.upsert({
    where: { assessmentId },
    create: { assessmentId, level, releaseAt, setById: actorId },
    update: { level, releaseAt, setById: actorId, updatedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "EXAM_CONTENT_RESTRICTION_SET",
      entityType: "Assessment",
      entityId: assessmentId,
      metadata: { level, releaseAt },
    },
  });
  return row;
}
export const getRestriction = (assessmentId: string) =>
  prisma.examContentRestriction.findUnique({ where: { assessmentId } });

/** Returns a message when the user may not open this paper (and logs the refusal); null when allowed. */
export async function paperAccessProblem(
  user: { id: string; role: string },
  assessmentId: string,
  opts: { candidate: boolean; ip?: string | null },
): Promise<string | null> {
  const r = await getRestriction(assessmentId);
  if (!r) return null;
  const d = contentAccess({
    level: r.level,
    releaseAt: r.releaseAt,
    role: user.role,
    isCandidate: opts.candidate,
    now: new Date(),
  });
  if (!d.allowed)
    await logExamAccess({
      assessmentId,
      userId: user.id,
      kind: "paper_denied",
      detail: r.level,
      allowed: false,
      ip: opts.ip,
    });
  return d.allowed ? null : d.message;
}
