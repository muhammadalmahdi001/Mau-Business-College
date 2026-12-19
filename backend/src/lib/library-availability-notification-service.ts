// A36 LIB040 — library availability notifications. A learner subscribes to "tell me when this resource is available again" or "tell me about new items in this subject"; alerts go through notify(). The availability checker and the catalogue create hook call the announce functions.
import { prisma } from "./prisma.js";
import { fail, notify } from "./a35-kit.js";
import { MAX_SUBSCRIPTIONS, subscriptionProblem } from "./a36-lib-rules.js";
import { resourceOf } from "./library-policy-core.js";
export async function subscribe(
  userId: string,
  s: { kind: string; resourceId?: string | null; subject?: string | null },
) {
  const bad = subscriptionProblem(s);
  if (bad) return fail(400, bad);
  if ((await prisma.librarySubscription.count({ where: { userId } })) >= MAX_SUBSCRIPTIONS)
    return fail(409, `You can follow at most ${MAX_SUBSCRIPTIONS} things.`);
  if (s.resourceId) await resourceOf(s.resourceId);
  const subject = s.subject?.trim().toLowerCase() ?? null;
  const dup = await prisma.librarySubscription.findFirst({
    where: { userId, kind: s.kind, resourceId: s.resourceId ?? null, subject },
  });
  return (
    dup ??
    prisma.librarySubscription.create({
      data: { userId, kind: s.kind, resourceId: s.resourceId ?? null, subject },
    })
  );
}
export const mySubscriptions = (userId: string) =>
  prisma.librarySubscription.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
export async function unsubscribe(userId: string, id: string) {
  const r = await prisma.librarySubscription.deleteMany({ where: { id, userId } });
  return { removed: r.count };
}
export async function announceAvailable(resourceId: string) {
  const r = await resourceOf(resourceId);
  const subs = await prisma.librarySubscription.findMany({
    where: { kind: "available_again", resourceId },
    take: 500,
  });
  for (const s of subs)
    await notify(s.userId, "Back in the library", `"${r.title}" is available again.`);
  await prisma.librarySubscription.deleteMany({ where: { id: { in: subs.map((s) => s.id) } } });
  return { notified: subs.length };
}
export async function announceNewInSubject(resource: {
  id: string;
  title: string;
  subject: string | null;
}) {
  if (!resource.subject) return { notified: 0 };
  const subs = await prisma.librarySubscription.findMany({
    where: { kind: "new_in_subject", subject: resource.subject.trim().toLowerCase() },
    take: 500,
  });
  for (const s of subs)
    await notify(
      s.userId,
      "New in the library",
      `"${resource.title}" was added under ${resource.subject}.`,
    );
  return { notified: subs.length };
}
