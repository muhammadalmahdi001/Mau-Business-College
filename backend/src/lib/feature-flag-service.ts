// A38 LMS026 — feature flags and controlled rollout. A flag is off, on for named roles or people, or on for a percentage of users (stable per user, so nobody flips back and forth).
// `flagOn(key, user)` is the one check; the public config endpoint tells the frontend which flags are on for the signed-in user. The old `settingOn(key)` helper treats a fully rolled-out flag
// of the same name as that switch being on, so existing switches can be driven from here.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { cached, invalidateTag } from "./response-cache-service.js";
import { flagDecision, flagProblem, type Flag } from "./a38-lms-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
const load = (key: string) =>
  cached(
    `flag:${key}`,
    15_000,
    async () => {
      const f = await prisma.featureFlag.findUnique({ where: { key } }).catch(() => null);
      return f
        ? ({
            enabled: f.enabled,
            percent: f.percent,
            roles: f.roles as string[],
            userIds: f.userIds as string[],
          } as Flag)
        : null;
    },
    ["flags"],
  );
export async function flagOn(key: string, user: { id: string; role: string } | null) {
  return flagDecision(await load(key), key, user);
}
export async function flagFullyOn(key: string) {
  const f = await load(key);
  return !!f && f.enabled && f.percent >= 100;
}
export async function save(
  actor: { id: string; role: string },
  f: {
    key: string;
    description: string;
    enabled: boolean;
    percent: number;
    roles?: string[];
    userIds?: string[];
  },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = flagProblem(f.key, f.percent);
  if (bad) return fail(400, bad);
  if (f.description.trim().length < 5) return fail(400, "Say what the flag controls.");
  if (f.userIds?.length) {
    const n = await prisma.user.count({ where: { id: { in: f.userIds } } });
    if (n !== f.userIds.length) return fail(400, "One of the named users does not exist.");
  }
  const data = {
    description: f.description.trim(),
    enabled: f.enabled,
    percent: f.percent,
    roles: (f.roles ?? []) as never,
    userIds: (f.userIds ?? []) as never,
    updatedById: actor.id,
    updatedAt: new Date(),
  };
  const row = await prisma.featureFlag.upsert({
    where: { key: f.key },
    create: { key: f.key, ...data },
    update: data,
  });
  invalidateTag("flags");
  await audit(actor.id, "FEATURE_FLAG_SAVED", "FeatureFlag", row.id, {
    key: f.key,
    enabled: f.enabled,
    percent: f.percent,
  });
  return row;
}
export async function remove(actor: { id: string; role: string }, key: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.featureFlag.deleteMany({ where: { key } });
  if (!r.count) return fail(404, "No such flag.");
  invalidateTag("flags");
  await audit(actor.id, "FEATURE_FLAG_REMOVED", "FeatureFlag", key);
  return { removed: key };
}
export const list = async (actor: { role: string }) =>
  ADMINS.includes(actor.role) || ["AUDITOR", "PRINCIPAL"].includes(actor.role)
    ? prisma.featureFlag.findMany({ orderBy: { key: "asc" }, take: 300 })
    : fail(403, "Not allowed.");
export async function mine(user: { id: string; role: string }) {
  const rows = await prisma.featureFlag.findMany({ where: { enabled: true }, take: 300 });
  return rows
    .filter((r) =>
      flagDecision(
        {
          enabled: r.enabled,
          percent: r.percent,
          roles: r.roles as string[],
          userIds: r.userIds as string[],
        },
        r.key,
        user,
      ),
    )
    .map((r) => r.key);
}
export async function explain(actor: { role: string }, key: string, userId: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!u) return fail(404, "User not found.");
  const f = await load(key);
  return { key, on: flagDecision(f, key, u), flag: f };
}
