// A45 AI — shared guards and the policy store for the AI gateway services. Each feature still has its own service; this file holds only roles, the month window and policy read/write.
export * from "./a44-kit.js";
import { prisma } from "./prisma.js";
import { fail, mustBeRole, j, type Actor } from "./a44-kit.js";
import { canAccessCourseContent as canOpenCourse } from "./course-access.js";
import { activeUsersWithRole } from "./a35-kit.js";
import { monthStartOf } from "./a45-ai-rules.js";

export const AI_ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"] as const;
export const AI_VIEWERS = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "QA_OFFICER",
  "AUDITOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
] as const;
export const AI_BUDGETERS = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"] as const;
export const mustAdminAi = (a: Actor) =>
  mustBeRole(a, AI_ADMINS, "AI settings are for platform administrators.");
export const mustViewAi = (a: Actor) =>
  mustBeRole(
    a,
    AI_VIEWERS,
    "AI operations reports are for administrators, QA, auditors and senior staff.",
  );
export const mustBudgetAi = (a: Actor) =>
  mustBeRole(a, AI_BUDGETERS, "AI budgets are set by administrators and the principal's office.");
export const monthStart = (now = new Date()) => monthStartOf(now);
export async function aiAdminIds(): Promise<string[]> {
  const [a, b] = await Promise.all([
    activeUsersWithRole("ICT_ADMIN").catch(() => [] as string[]),
    activeUsersWithRole("SUPER_ADMIN").catch(() => [] as string[]),
  ]);
  return [...new Set([...a, ...b])];
}

/** A45AiPolicy — one value per (scope, scopeId, key). Read with a default; write replaces. */
export async function getPolicy<T>(
  key: string,
  def: T,
  scope = "global",
  scopeId = "",
): Promise<T> {
  try {
    const r = await prisma.a45AiPolicy.findUnique({
      where: { scope_scopeId_key: { scope, scopeId, key } },
    });
    return r ? (r.value as T) : def;
  } catch {
    return def;
  }
}
export async function setPolicy(
  actor: Actor,
  key: string,
  value: unknown,
  scope = "global",
  scopeId = "",
) {
  return prisma.a45AiPolicy.upsert({
    where: { scope_scopeId_key: { scope, scopeId, key } },
    create: { scope, scopeId, key, value: j(value), updatedById: actor.id },
    update: { value: j(value), updatedById: actor.id, updatedAt: new Date() },
  });
}
export { fail, j, canOpenCourse };
