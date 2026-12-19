// A41 SRCH008 — search filters. Parses and validates the filter query (kinds, course, date window), and reports the facet counts a query would show so the screen can offer only filters that have results.
import { KINDS, KIND_LABEL, filterProblem, type Filters } from "./a41-srch-rules.js";
import * as engine from "./search-engine-kit.js";
import * as privacy from "./search-privacy-protection-service.js";
import { fail, type Actor } from "./a41-kit.js";
export function parse(o: {
  kinds?: string;
  courseId?: string;
  from?: string;
  to?: string;
}): Filters {
  const f: Filters = {
    kinds: o.kinds
      ? o.kinds
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean)
      : undefined,
    courseId: o.courseId || undefined,
    from: o.from ? new Date(o.from) : undefined,
    to: o.to ? new Date(o.to) : undefined,
  };
  if ((f.from && Number.isNaN(f.from.getTime())) || (f.to && Number.isNaN(f.to.getTime())))
    fail(400, "Use valid dates.");
  const bad = filterProblem(f);
  if (bad) fail(400, bad);
  return f;
}
export const available = () => KINDS.map((k) => ({ kind: k, label: KIND_LABEL[k] }));
export async function facets(actor: Actor, q: string, f: Filters) {
  const g = await privacy.guard(actor, q);
  const out = await engine.run(g.scope, actor.role, { q: g.q, ...f, pageSize: 1 });
  return {
    q: g.q,
    total: out.total,
    kinds: Object.entries(out.facets.kinds)
      .map(([kind, count]) => ({ kind, label: KIND_LABEL[kind] ?? kind, count }))
      .sort((a, b) => b.count - a.count),
    courses: Object.entries(out.facets.courses)
      .map(([courseId, count]) => ({ courseId, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15),
  };
}
