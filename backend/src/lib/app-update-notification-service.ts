// A43 MOB024 — app update notifications: admins publish a version with notes and a minimum supported version; each phone reports its version and is told whether to update softly, must update, or is current. A waiting service worker is the client's trigger to show "Reload".
import { prisma } from "./prisma.js";
import { updateDecision, compareVersions } from "./a43-mob-rules.js";
import { fail, mustBeRole, audit, notify, type Actor } from "./a43-kit.js";
export async function publish(
  actor: Actor,
  r: { version: string; minSupported?: string; notes: string; forced?: boolean },
) {
  mustBeRole(actor, ["SUPER_ADMIN", "ICT_ADMIN"], "Only ICT can publish app versions.");
  if (!/^\d+\.\d+\.\d+$/.test(r.version)) fail(400, "Version looks like 1.4.2.");
  const latest = await prisma.a43AppRelease.findFirst({ orderBy: { publishedAt: "desc" } });
  if (latest && compareVersions(r.version, latest.version) <= 0)
    fail(409, `Version must be higher than ${latest.version}.`);
  const min = r.minSupported ?? latest?.minSupported ?? r.version;
  if (compareVersions(min, r.version) > 0)
    fail(400, "Minimum supported cannot be above the new version.");
  if (r.notes.trim().length < 5) fail(400, "Write what changed.");
  const row = await prisma.a43AppRelease.create({
    data: {
      version: r.version,
      minSupported: min,
      notes: r.notes.trim().slice(0, 1000),
      forced: !!r.forced,
      publishedById: actor.id,
    },
  });
  await audit(actor.id, "app.release", "A43AppRelease", row.id, {
    version: r.version,
    forced: !!r.forced,
  });
  return row;
}
export async function check(installed: string) {
  const latest = await prisma.a43AppRelease.findFirst({ orderBy: { publishedAt: "desc" } });
  if (!latest)
    return {
      updateAvailable: false,
      mustUpdate: false,
      latest: installed,
      notes: null,
      message: "No release is published.",
    };
  return updateDecision(installed, latest);
}
export async function history() {
  return prisma.a43AppRelease.findMany({ orderBy: { publishedAt: "desc" }, take: 20 });
}
export async function announce(actor: Actor, version: string) {
  mustBeRole(actor, ["SUPER_ADMIN", "ICT_ADMIN"], "Only ICT can announce.");
  const r = await prisma.a43AppRelease.findUnique({ where: { version } });
  if (!r) return fail(404, "Version not found.");
  const subs = await prisma.a43PushSubscription.findMany({
    select: { userId: true },
    distinct: ["userId"],
    take: 5000,
  });
  for (const s of subs)
    await notify(s.userId, `Update ${r.version} is ready`, r.notes.slice(0, 200));
  return { notified: subs.length };
}
