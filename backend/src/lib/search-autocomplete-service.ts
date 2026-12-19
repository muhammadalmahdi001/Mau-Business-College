// A41 SRCH010 — autocomplete. As the person types (2+ characters) it offers their own recent searches first, then titles and glossary terms from the index they are allowed to see. A "did you mean" is added when nothing starts with the text.
import { prisma } from "./prisma.js";
import { autocomplete, correctQuery, vocabFrom } from "./a41-srch-rules.js";
import { scopeWhere } from "./search-engine-kit.js";
import * as history from "./search-history-service.js";
import { scopeOf, type Actor } from "./a41-kit.js";
export async function suggest(actor: Actor, prefix: string, limit = 8) {
  const p = prefix.trim().slice(0, 60);
  if (p.length < 2) return { prefix: p, suggestions: [], didYouMean: null as string | null };
  const scope = await scopeOf(actor),
    rows = await prisma.searchIndexEntry.findMany({
      where: {
        AND: [scopeWhere(scope)],
        OR: [
          { title: { contains: p, mode: "insensitive" } },
          { keywords: { contains: p, mode: "insensitive" } },
        ],
      },
      take: 150,
      select: { title: true, kind: true, keywords: true },
    });
  const recent = await history.recentTerms(actor.id, 30),
    s = autocomplete(
      p,
      rows.map((r) => ({ text: r.title, kind: r.kind })),
      recent,
      Math.min(limit, 12),
    );
  let dym: string | null = null;
  if (!s.length) {
    const pool = await prisma.searchIndexEntry.findMany({
      where: scopeWhere(scope),
      take: 1500,
      select: { title: true, keywords: true },
    });
    const c = correctQuery(p, vocabFrom(pool));
    dym = c.changed ? c.corrected : null;
  }
  return { prefix: p, suggestions: s, didYouMean: dym };
}
