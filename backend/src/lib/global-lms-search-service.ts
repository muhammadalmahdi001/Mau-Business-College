// A41 SRCH001 — global LMS search: one box over courses, lessons, assignments, discussions, glossary, library and announcements. Privacy guard first, then the shared engine with filters, sorting, synonyms and typo tolerance; the query is recorded for analytics (never when it looks personal) and in the caller's own history unless paused.
import * as engine from "./search-engine-kit.js";
import * as privacy from "./search-privacy-protection-service.js";
import * as history from "./search-history-service.js";
import { prisma } from "./prisma.js";
import { logSafeTerm } from "./a41-srch-rules.js";
import type { Actor } from "./a41-kit.js";
export async function search(actor: Actor, params: Omit<engine.SearchParams, "q"> & { q: string }) {
  const g = await privacy.guard(actor, params.q);
  const out = await engine.run(g.scope, actor.role, { ...params, q: g.q });
  const term = logSafeTerm(g.q);
  if (term)
    await prisma.searchQueryLog
      .create({ data: { term, resultCount: out.total, role: actor.role } })
      .catch(() => undefined);
  if (term) await history.record(actor.id, g.q).catch(() => undefined);
  return {
    ...out,
    privacy: g.personal ? "This search looks like personal data, so it was not saved." : undefined,
  };
}
