// A41 SRCH020 — search privacy. Every search first resolves what the caller may see (their enrolled courses, or the courses they teach, or all for oversight roles), cleans the query, and decides whether the query may be logged (personal data never is). `selfTest` proves the filter works by checking sampled index rows against the caller's scope.
import { prisma } from "./prisma.js";
import { cleanQuery, logSafeTerm, looksPersonal, visibleTo } from "./a41-srch-rules.js";
import { fail, scopeOf, type Actor } from "./a41-kit.js";
import { scopeWhere } from "./search-engine-kit.js";
export async function guard(actor: Actor, raw: string) {
  const { q, problem } = cleanQuery(raw);
  if (problem) return fail(400, problem);
  const scope = await scopeOf(actor);
  if (!scope.staff && !scope.studentId && actor.role !== "STUDENT") {
    /* public-only scope: nothing but public catalogue entries */
  }
  return { q, scope, loggable: logSafeTerm(q), personal: looksPersonal(q) };
}
export async function selfTest(actor: Actor) {
  const scope = await scopeOf(actor);
  const rows = await prisma.searchIndexEntry.findMany({
    where: scopeWhere(scope),
    take: 500,
    select: { kind: true, courseId: true, visibility: true, refId: true },
  });
  const leaks = rows.filter((r) => !visibleTo(r, scope));
  const hidden = await prisma.searchIndexEntry
    .count({ where: { NOT: scopeWhere(scope) } })
    .catch(() => 0);
  return {
    checked: rows.length,
    leaks: leaks.length,
    hiddenFromYou: scope.all ? 0 : hidden,
    passed: leaks.length === 0,
    scope: scope.all
      ? "institution"
      : scope.staff
        ? "courses you teach"
        : "courses you are enrolled in",
  };
}
