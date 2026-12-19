// A39 ADM029 — feature-flag management. The flag administration page: every flag with its rollout (percent, roles, named users), when it last changed and who changed it (from the setting history), a dry-run "what would this flag do for these users" (explainMany), and a staged-rollout step that moves a flag up in safe increments (10 → 25 → 50 → 100). Saving and deleting stay in feature-flag-service.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { flagDecision } from "./a38-lms-rules.js";
import { mayAct } from "./area-delegation-service.js";
import * as flags from "./feature-flag-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  STEPS = [0, 10, 25, 50, 100];
const gate = async (actor: { id: string; role: string }) => {
  if (!(await mayAct(actor, "flags_manage", ADMINS))) fail(403, "Not allowed.");
};
export const nextStep = (percent: number) => STEPS.find((s) => s > percent) ?? 100;
export async function overview(actor: { id: string; role: string }) {
  if (!ADMINS.includes(actor.role) && !["AUDITOR", "PRINCIPAL"].includes(actor.role))
    await gate(actor);
  const rows = await prisma.featureFlag.findMany({ orderBy: { key: "asc" }, take: 300 });
  const changes = await prisma.settingChange.findMany({
    where: { key: { in: rows.map((r) => `flag.${r.key}`) } },
    orderBy: { createdAt: "desc" },
    take: 600,
  });
  return rows.map((f) => {
    const c = changes.find((x) => x.key === `flag.${f.key}`);
    return {
      key: f.key,
      description: f.description,
      enabled: f.enabled,
      percent: f.percent,
      roles: f.roles,
      namedUsers: (f.userIds as string[]).length,
      stage: f.enabled
        ? f.percent >= 100
          ? "everyone"
          : f.percent > 0 || (f.roles as string[]).length || (f.userIds as string[]).length
            ? "partial"
            : "on but nobody"
        : "off",
      lastChangedAt: c?.createdAt ?? f.updatedAt,
      lastChangedBy: c?.changedById ?? f.updatedById,
    };
  });
}
export async function explainMany(
  actor: { id: string; role: string },
  key: string,
  userIds: string[],
) {
  await gate(actor);
  if (!userIds.length || userIds.length > 50) return fail(400, "Give 1 to 50 users.");
  const f = await prisma.featureFlag.findUnique({ where: { key } });
  if (!f) return fail(404, "No such flag.");
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, role: true },
  });
  return users.map((u) => ({
    userId: u.id,
    role: u.role,
    on: flagDecision(
      {
        enabled: f.enabled,
        percent: f.percent,
        roles: f.roles as string[],
        userIds: f.userIds as string[],
      },
      key,
      u,
    ),
  }));
}
export async function advance(actor: { id: string; role: string }, key: string) {
  await gate(actor);
  const f = await prisma.featureFlag.findUnique({ where: { key } });
  if (!f) return fail(404, "No such flag.");
  if (f.enabled && f.percent >= 100) return fail(409, "Already on for everyone.");
  const percent = nextStep(f.percent);
  const out = await flags.save(
    { id: actor.id, role: ADMINS.includes(actor.role) ? actor.role : "ICT_ADMIN" },
    {
      key,
      description: f.description,
      enabled: true,
      percent,
      roles: f.roles as string[],
      userIds: f.userIds as string[],
    },
  );
  await audit(actor.id, "FEATURE_FLAG_ADVANCED", "FeatureFlag", key, {
    from: f.percent,
    to: percent,
  });
  return { key, percent, result: out };
}
export async function pause(actor: { id: string; role: string }, key: string) {
  await gate(actor);
  const f = await prisma.featureFlag.findUnique({ where: { key } });
  if (!f) return fail(404, "No such flag.");
  const out = await flags.save(
    { id: actor.id, role: ADMINS.includes(actor.role) ? actor.role : "ICT_ADMIN" },
    {
      key,
      description: f.description,
      enabled: false,
      percent: f.percent,
      roles: f.roles as string[],
      userIds: f.userIds as string[],
    },
  );
  await audit(actor.id, "FEATURE_FLAG_PAUSED", "FeatureFlag", key);
  return { key, enabled: false, result: out };
}
