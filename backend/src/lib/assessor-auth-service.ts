// A37 IAM007 — assessor authentication. Examination officers, external examiners and anyone who has marked work can be required to use two-step sign-in, because they
// can change results. Same switch as IAM005 (`iam.staffMfa.assessors`); signInGate calls requirementFor() after the normal MFA gate.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { isAssessor, staffMfaGate } from "./a37-iam-rules.js";
import { policy } from "./course-manager-auth-service.js";
export async function signals(userId: string, role: string) {
  return {
    role,
    gradedSubmissions: await prisma.submission.count({ where: { gradedById: userId } }),
    moderatedAssessments: 0,
  };
}
export async function isAssessorUser(userId: string, role: string) {
  return isAssessor(await signals(userId, role));
}
export async function requirementFor(
  u: { id: string; role: string },
  mfaConfirmed: boolean,
  now = new Date(),
) {
  const p = await policy();
  if (!p.assessors) return "ok" as const;
  return staffMfaGate(
    p,
    { courseManager: false, assessor: await isAssessorUser(u.id, u.role), mfaConfirmed },
    now,
  );
}
export async function assessorsWithoutMfa(actor: { role: string }) {
  if (
    !["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "EXAMINATION_OFFICER"].includes(
      actor.role,
    )
  )
    return fail(403, "Not allowed.");
  const graders = (
    await prisma.submission.groupBy({
      by: ["gradedById"],
      where: { gradedById: { not: null } },
      _count: { _all: true },
      orderBy: { gradedById: "asc" },
      take: 500,
    })
  ).map((g) => g.gradedById!);
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      mfaEnabled: false,
      OR: [{ role: { in: ["EXAMINATION_OFFICER", "EXTERNAL_EXAMINER"] } }, { id: { in: graders } }],
    },
    select: { id: true, email: true, role: true },
    take: 500,
  });
  return { count: users.length, users };
}
