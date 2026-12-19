// A41 SRCH017 — search analytics: volume per day, distinct terms, top terms, share of searches that found nothing, and average result count, split by role. Built from the privacy-safe query log (personal-looking queries are never stored).
import { prisma } from "./prisma.js";
import { addDays, avg, dayKey, mustBeRole, pct, type Actor } from "./a41-kit.js";
const VIEW = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "LIBRARIAN",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "PRINCIPAL",
  "AUDITOR",
];
export async function report(actor: Actor, days = 30, now = new Date()) {
  mustBeRole(actor, VIEW);
  const d = Math.min(Math.max(Math.trunc(days) || 30, 1), 365),
    since = addDays(now, -d),
    rows = await prisma.searchQueryLog.findMany({
      where: { createdAt: { gte: since } },
      select: { term: true, resultCount: true, role: true, createdAt: true },
      take: 50000,
    });
  const byTerm = new Map<string, { n: number; zero: number; results: number[] }>(),
    byDay: Record<string, number> = {},
    byRole: Record<string, number> = {};
  for (const r of rows) {
    const t = byTerm.get(r.term) ?? { n: 0, zero: 0, results: [] };
    t.n++;
    if (r.resultCount === 0) t.zero++;
    t.results.push(r.resultCount);
    byTerm.set(r.term, t);
    byDay[dayKey(r.createdAt)] = (byDay[dayKey(r.createdAt)] ?? 0) + 1;
    byRole[r.role ?? "unknown"] = (byRole[r.role ?? "unknown"] ?? 0) + 1;
  }
  const zero = rows.filter((r) => r.resultCount === 0).length;
  return {
    days: d,
    searches: rows.length,
    distinctTerms: byTerm.size,
    zeroResultPct: pct(zero, rows.length),
    avgResults: avg(rows.map((r) => r.resultCount)),
    topTerms: [...byTerm]
      .sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))
      .slice(0, 20)
      .map(([term, v]) => ({
        term,
        searches: v.n,
        zeroPct: pct(v.zero, v.n),
        avgResults: avg(v.results),
      })),
    perDay: Object.entries(byDay)
      .sort()
      .map(([day, searches]) => ({ day, searches })),
    byRole,
  };
}
