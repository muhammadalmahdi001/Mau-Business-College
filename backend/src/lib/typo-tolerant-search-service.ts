// A41 SRCH011 — typo-tolerant search. `correct` finds the nearest real word in the caller's visible index for each mistyped word (one edit, same first letter, at least 4 letters) and `search` runs the corrected query while telling the person what it changed ("Showing results for …").
import { prisma } from "./prisma.js";
import { correctQuery, vocabFrom } from "./a41-srch-rules.js";
import * as engine from "./search-engine-kit.js";
import * as privacy from "./search-privacy-protection-service.js";
import { type Actor } from "./a41-kit.js";
export async function correct(actor: Actor, q: string) {
  const g = await privacy.guard(actor, q);
  const pool = await prisma.searchIndexEntry.findMany({
    where: engine.scopeWhere(g.scope),
    take: 3000,
    select: { title: true, keywords: true },
  });
  const c = correctQuery(g.q, vocabFrom(pool));
  return {
    original: g.q,
    corrected: c.changed ? c.corrected : null,
    vocabularySize: vocabFrom(pool).size,
  };
}
export async function search(actor: Actor, q: string) {
  const c = await correct(actor, q);
  const g = await privacy.guard(actor, q);
  const first = await engine.run(g.scope, actor.role, { q: g.q, typo: false });
  if (first.total > 0 || !c.corrected)
    return { ...first, showingFor: null as string | null, original: g.q };
  const second = await engine.run(g.scope, actor.role, { q: c.corrected, typo: false });
  return { ...second, showingFor: c.corrected, original: g.q };
}
