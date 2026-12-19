// A36 IAM037 — password policy the college can configure (minimum length, character classes, maximum age, no reuse of the current password). The setting is held in memory by the existing policy checker so every place that validates passwords obeys it; a maximum age makes the login route ask for a change when the password is older.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  DEFAULT_POLICY,
  mergePolicy,
  passwordExpired,
  policyConfigProblem,
  type PasswordPolicy,
} from "./a36-iam-rules.js";
import { readSetting, writeSetting } from "./iam-signin-core.js";
import { setPolicyOverride } from "./password-policy.js";
export async function currentPolicy(): Promise<PasswordPolicy> {
  return mergePolicy(await readSetting("iam.passwordPolicy", null));
}
export async function loadPolicy() {
  const p = await currentPolicy();
  setPolicyOverride(p);
  return p;
}
export async function savePolicy(
  actor: { id: string; role: string },
  patch: Partial<PasswordPolicy>,
) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role))
    return fail(403, "Only the ICT office can change this.");
  const bad = policyConfigProblem(patch);
  if (bad) return fail(400, bad);
  const next = { ...(await currentPolicy()), ...patch };
  await writeSetting("iam.passwordPolicy", next, actor.id);
  setPolicyOverride(next);
  await audit(actor.id, "IAM_PASSWORD_POLICY", "SystemSetting", "iam.passwordPolicy", next);
  return next;
}
export async function resetPolicy(actor: { id: string; role: string }) {
  return savePolicy(actor, DEFAULT_POLICY);
}
/** Login hook: has this password outlived the college's maximum age? */
export async function mustChangeForAge(userId: string, now = new Date()) {
  const p = await currentPolicy();
  if (!p.maxAgeDays) return false;
  const last = await prisma.auditLog.findFirst({
    where: { userId, action: { in: ["PASSWORD_CHANGED", "PASSWORD_RESET"] } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  const u = last
    ? null
    : await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } });
  return passwordExpired(last?.createdAt ?? u?.createdAt ?? now, p.maxAgeDays, now);
}
export async function checkAgainstPolicy(pw: string, ctx: { email?: string; name?: string } = {}) {
  const { validatePassword } = await import("./password-policy.js");
  return validatePassword(pw, ctx);
}
