// A37 IAM005 — course-manager authentication. Anyone who manages a course (Course.managerUserId) or holds a coordinator / department-head role can be required to use
// two-step sign-in. Switch: setting `iam.staffMfa` {courseManagers, assessors, graceDays, startedAt}. Off by default; signInGate calls requirementFor() after the normal MFA gate.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { readSetting, writeSetting } from "./iam-signin-core.js";
import {
  isCourseManager,
  staffMfaGate,
  staffMfaPolicyProblem,
  type StaffMfaPolicy,
} from "./a37-iam-rules.js";
export async function policy(): Promise<StaffMfaPolicy> {
  const s = await readSetting<{
    courseManagers?: boolean;
    assessors?: boolean;
    graceDays?: number;
    startedAt?: string;
  } | null>("iam.staffMfa", null);
  return {
    courseManagers: !!s?.courseManagers,
    assessors: !!s?.assessors,
    graceDays: s?.graceDays ?? 14,
    startedAt: s?.startedAt ? new Date(s.startedAt) : null,
  };
}
export async function setPolicy(
  actor: { id: string; role: string },
  p: { courseManagers: boolean; assessors: boolean; graceDays: number },
  now = new Date(),
) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role))
    return fail(403, "Only a super administrator or ICT administrator can change this.");
  const bad = staffMfaPolicyProblem(p);
  if (bad) return fail(400, bad);
  const prev = await policy();
  const started =
    p.courseManagers || p.assessors
      ? prev.startedAt && (prev.courseManagers || prev.assessors)
        ? prev.startedAt
        : now
      : null;
  await writeSetting("iam.staffMfa", { ...p, startedAt: started?.toISOString() ?? null }, actor.id);
  await audit(actor.id, "STAFF_MFA_POLICY_SET", "SystemSetting", "iam.staffMfa", p);
  return { ...p, startedAt: started };
}
export const managedCourseCount = (userId: string) =>
  prisma.course.count({ where: { managerUserId: userId, archivedAt: null } });
export async function isManager(userId: string, role: string) {
  return isCourseManager({ role, managedCourses: await managedCourseCount(userId) });
}
/** What sign-in must do for a course manager: ok, grace, or setup_required (MFA enrolment). */
export async function requirementFor(
  u: { id: string; role: string },
  mfaConfirmed: boolean,
  now = new Date(),
) {
  const p = await policy();
  if (!p.courseManagers) return "ok" as const;
  return staffMfaGate(
    p,
    { courseManager: await isManager(u.id, u.role), assessor: false, mfaConfirmed },
    now,
  );
}
export async function whoIsAffected(actor: { role: string }) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"].includes(actor.role))
    return fail(403, "Not allowed.");
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      OR: [
        { role: { in: ["PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"] } },
        {
          id: {
            in: (
              await prisma.course.findMany({
                where: { managerUserId: { not: null }, archivedAt: null },
                select: { managerUserId: true },
                take: 2000,
              })
            ).map((c) => c.managerUserId!),
          },
        },
      ],
    },
    select: { id: true, email: true, role: true, mfaEnabled: true },
    take: 500,
  });
  return { count: users.length, withoutMfa: users.filter((u) => !u.mfaEnabled).length, users };
}
