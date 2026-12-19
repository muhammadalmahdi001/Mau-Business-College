// A42 PATH024 — accessibility options on a path: extra-time multiplier, text-only, captions required, large print, no timed steps, audio descriptions, alternative format. The learner's effective options combine the path's settings with their own profile and approved accommodations.
import { prisma } from "./prisma.js";
import { accessOptionsProblem, effectiveAccess } from "./a42-path-rules.js";
import { fail, audit, mustManagePath, type Actor } from "./a42-kit.js";
import { loadPath } from "./a42-path-core.js";
export async function set(actor: Actor, pathId: string, o: Record<string, unknown>) {
  mustManagePath(actor);
  await loadPath(pathId);
  const bad = accessOptionsProblem(o);
  if (bad) return fail(400, bad);
  const row = await prisma.pathMeta.upsert({
    where: { pathId },
    create: { pathId, accessOptions: o as object, updatedById: actor.id },
    update: { accessOptions: o as object, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "path.access.set", "LearningPath", pathId, o);
  return row.accessOptions;
}
export async function effective(actor: Actor, pathId: string) {
  const [m, prof] = await Promise.all([
    prisma.pathMeta.findUnique({ where: { pathId } }),
    prisma.accessibilityProfile.findUnique({
      where: { userId: actor.id },
      select: { captions: true, fontSize: true, simplifiedUI: true },
    }),
  ]);
  const acc = await prisma.examAccommodation.findFirst({
    where: { studentUserId: actor.id, status: "approved" },
    orderBy: { extraTimeMinutes: "desc" },
    select: { extraTimeMinutes: true },
  });
  const pct = acc?.extraTimeMinutes
    ? Math.min(100, Math.round((acc.extraTimeMinutes / 60) * 25))
    : 0;
  return effectiveAccess(
    (m?.accessOptions as Record<string, unknown>) ?? {},
    {
      captions: prof?.captions,
      fontSize: prof?.fontSize ?? undefined,
      simplifiedUI: prof?.simplifiedUI,
    },
    pct,
  );
}
