// A41 SRCH009 — search sorting. Lists the sort orders, validates the choice and runs the search in that order (relevance, newest, oldest, title, kind) with a stable tie-break so pages never repeat a row.
import { SORTS, sortProblem } from "./a41-srch-rules.js";
import * as engine from "./search-engine-kit.js";
import * as privacy from "./search-privacy-protection-service.js";
import { fail, type Actor } from "./a41-kit.js";
export const options = () =>
  [
    { key: "relevance", label: "Best match" },
    { key: "newest", label: "Newest first" },
    { key: "oldest", label: "Oldest first" },
    { key: "title", label: "Title A to Z" },
    { key: "kind", label: "Group by type" },
  ].filter((o) => (SORTS as readonly string[]).includes(o.key));
export async function sorted(actor: Actor, q: string, sort: string, page = 1) {
  const bad = sortProblem(sort);
  if (bad) return fail(400, bad);
  const g = await privacy.guard(actor, q);
  const out = await engine.run(g.scope, actor.role, { q: g.q, sort, page });
  return { sort, ...out };
}
