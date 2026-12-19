// A41 SRCH019 — search history controls. A person's own recent searches (max 50, personal-looking queries never kept), delete one, clear all, pause and resume recording. Nobody else can read them, including staff.
import { prisma } from "./prisma.js";
import { HISTORY_MAX, logSafeTerm } from "./a41-srch-rules.js";
import { fail, type Actor } from "./a41-kit.js";
export const isPaused = async (userId: string) =>
  !!(await prisma.searchHistoryPref.findUnique({ where: { userId }, select: { paused: true } }))
    ?.paused;
export async function record(userId: string, q: string) {
  const term = logSafeTerm(q);
  if (!term || (await isPaused(userId))) return { recorded: false };
  const last = await prisma.searchHistoryEntry.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  if (last?.term === term) return { recorded: false };
  await prisma.searchHistoryEntry.create({ data: { userId, term } });
  const extra = await prisma.searchHistoryEntry.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    skip: HISTORY_MAX,
    select: { id: true },
  });
  if (extra.length)
    await prisma.searchHistoryEntry.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
  return { recorded: true };
}
export const recentTerms = async (userId: string, n = 20) =>
  (
    await prisma.searchHistoryEntry.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: n,
      select: { term: true },
    })
  ).map((r) => r.term);
export async function mine(actor: Actor) {
  const [items, paused] = await Promise.all([
    prisma.searchHistoryEntry.findMany({
      where: { userId: actor.id },
      orderBy: { createdAt: "desc" },
      take: HISTORY_MAX,
    }),
    isPaused(actor.id),
  ]);
  return { paused, items: items.map((i) => ({ id: i.id, term: i.term, at: i.createdAt })) };
}
export async function remove(actor: Actor, id: string) {
  const r = await prisma.searchHistoryEntry.deleteMany({ where: { id, userId: actor.id } });
  return r.count ? { removed: true } : fail(404, "Not in your history.");
}
export async function clear(actor: Actor) {
  const r = await prisma.searchHistoryEntry.deleteMany({ where: { userId: actor.id } });
  return { cleared: r.count };
}
export async function pause(actor: Actor, paused: boolean) {
  await prisma.searchHistoryPref.upsert({
    where: { userId: actor.id },
    create: { userId: actor.id, paused },
    update: { paused, updatedAt: new Date() },
  });
  if (paused) await prisma.searchHistoryEntry.deleteMany({ where: { userId: actor.id } });
  return { paused };
}
