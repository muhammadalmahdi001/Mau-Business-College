// A41 SRCH018 — zero-result reporting. Groups searches that found nothing, with count, last seen and a suggested fix: a near-miss word from the index (typo) or "add a synonym / add content". Editors can export it as CSV.
import { prisma } from "./prisma.js";
import { correctToken, tokenize, vocabFrom } from "./a41-srch-rules.js";
import { addDays, mustBeRole, type Actor } from "./a41-kit.js";
const VIEW = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "LIBRARIAN",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "AUDITOR",
];
export async function report(actor: Actor, days = 30, now = new Date()) {
  mustBeRole(actor, VIEW);
  const d = Math.min(Math.max(Math.trunc(days) || 30, 1), 365),
    rows = await prisma.searchQueryLog.findMany({
      where: { createdAt: { gte: addDays(now, -d) }, resultCount: 0 },
      select: { term: true, createdAt: true },
      take: 20000,
    });
  const g = new Map<string, { n: number; last: Date }>();
  for (const r of rows) {
    const e = g.get(r.term) ?? { n: 0, last: r.createdAt };
    e.n++;
    if (r.createdAt > e.last) e.last = r.createdAt;
    g.set(r.term, e);
  }
  const vocab = vocabFrom(
    await prisma.searchIndexEntry.findMany({ take: 5000, select: { title: true, keywords: true } }),
  );
  const out = [...g]
    .sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))
    .slice(0, 100)
    .map(([term, v]) => {
      const near = tokenize(term)
        .map((t) => correctToken(t, vocab))
        .filter((x): x is string => !!x);
      return {
        term,
        searches: v.n,
        lastSeen: v.last,
        suggestion: near.length
          ? { kind: "typo", text: `Likely a typo of "${near.join(" ")}"` }
          : {
              kind: "gap",
              text: "No close match in the index: add a synonym or add content on this topic.",
            },
      };
    });
  return { days: d, groups: out.length, totalSearches: rows.length, rows: out };
}
export const toCsv = (r: Awaited<ReturnType<typeof report>>) =>
  [
    "term,searches,last_seen,suggestion",
    ...r.rows.map((x) =>
      [
        `"${x.term.replace(/"/g, '""')}"`,
        x.searches,
        x.lastSeen.toISOString(),
        `"${x.suggestion.text}"`,
      ].join(","),
    ),
  ].join("\n");
