// A31 SRCH023 — suggestions, "did you mean", and query analytics.
import { prisma } from "./prisma.js";
import {
  autocomplete,
  didYouMean,
  queryLogEntry,
  summariseQueries,
  type Suggestion,
} from "./search-suggest-rules.js";

async function candidates(prefix: string): Promise<Suggestion[]> {
  const contains = { contains: prefix, mode: "insensitive" as const };
  const [programmes, units, lessons] = await Promise.all([
    prisma.programme.findMany({ where: { name: contains }, select: { name: true }, take: 20 }),
    prisma.unit.findMany({ where: { title: contains }, select: { title: true }, take: 20 }),
    prisma.lesson
      .findMany({
        where: { title: contains, isPublished: true },
        select: { title: true },
        take: 20,
      })
      .catch(() => [] as { title: string }[]),
  ]);
  return [
    ...programmes.map((p) => ({ text: p.name, kind: "Programme" })),
    ...units.map((u) => ({ text: u.title, kind: "Unit" })),
    ...lessons.map((l) => ({ text: l.title, kind: "Lesson" })),
  ];
}

export async function suggest(q: string) {
  const suggestions = autocomplete(q, await candidates(q.trim().slice(0, 60)));
  return { q, suggestions };
}

/** Looks for a corrected spelling only when the plain search found nothing. */
export async function correction(q: string): Promise<string | null> {
  const [p, u] = await Promise.all([
    prisma.programme.findMany({ select: { name: true }, take: 300 }),
    prisma.unit.findMany({ select: { title: true }, take: 600 }),
  ]);
  return didYouMean(q, [...p.map((x) => x.name), ...u.map((x) => x.title)]);
}

export async function logQuery(q: string, resultCount: number, role?: string) {
  const e = queryLogEntry(q, resultCount);
  if (!e) return;
  await prisma.searchQueryLog
    .create({ data: { term: e.term, resultCount: e.resultCount, role: role ?? null } })
    .catch(() => undefined);
}

export async function analytics(days = 30) {
  const since = new Date(Date.now() - Math.max(1, Math.min(days, 365)) * 86_400_000);
  const rows = await prisma.searchQueryLog.findMany({
    where: { createdAt: { gte: since } },
    select: { term: true, resultCount: true },
    take: 20000,
  });
  return { days, ...summariseQueries(rows) };
}
