// A40 UX018 — in-product guidance. Short tips for the page and role, shown once each: `next` returns the unseen tips (at most two), `seen` records that a tip was shown or dismissed so it never nags.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { TIPS, tipsFor } from "./a40-ux-rules.js";
type Actor = { id: string; role: string };
export async function next(user: Actor, route: string) {
  if (!route.startsWith("/")) return [];
  const seen = new Set(
    (
      await prisma.productTipSeen.findMany({
        where: { userId: user.id },
        select: { tipKey: true },
        take: 200,
      })
    ).map((s) => s.tipKey),
  );
  return tipsFor(route, user.role, seen);
}
export async function seen(user: Actor, tipKey: string, dismissed = false, now = new Date()) {
  if (!TIPS.some((t) => t.key === tipKey)) return fail(404, "Unknown tip.");
  await prisma.productTipSeen.upsert({
    where: { userId_tipKey: { userId: user.id, tipKey } },
    create: { userId: user.id, tipKey, dismissed, seenAt: now },
    update: { dismissed, seenAt: now },
  });
  return { tipKey, dismissed };
}
export const reset = async (user: Actor) => ({
  cleared: (await prisma.productTipSeen.deleteMany({ where: { userId: user.id } })).count,
});
