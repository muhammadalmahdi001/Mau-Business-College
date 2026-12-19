// A41 SRCH — the shared engine under every search service: loads synonyms and weights, pulls candidates the caller may see (visibility is filtered in the database query AND again in code), scores, filters, sorts and pages.
import { prisma } from "./prisma.js";
import {
  applyFilters,
  DEFAULT_SYNONYMS,
  expandTokens,
  facetCounts,
  filterProblem,
  scoreEntry,
  snippet,
  sortProblem,
  sortResults,
  synonymMap,
  tokenize,
  visibleTo,
  normalize,
  vocabFrom,
  correctQuery,
  type Entry,
  type Scored,
  type Filters,
  type Sort,
  type Weights,
} from "./a41-srch-rules.js";
import { fail, pageOf, type Scope } from "./a41-kit.js";
export async function loadSynonyms() {
  const rows = await prisma.searchSynonymGroup
    .findMany({ where: { active: true }, take: 500, select: { terms: true } })
    .catch(() => []);
  return synonymMap([...DEFAULT_SYNONYMS, ...rows.map((r) => (r.terms as string[]) ?? [])]);
}
export async function loadWeights(): Promise<Weights> {
  const rows = await prisma.searchRelevanceSetting.findMany({ take: 20 }).catch(() => []);
  return Object.fromEntries(
    rows.map((r) => [
      r.kind,
      { weight: r.weight, titleBoost: r.titleBoost, recencyDays: r.recencyDays },
    ]),
  );
}
export const scopeWhere = (s: Scope) =>
  s.all
    ? {}
    : {
        OR: [
          { visibility: "public" },
          ...(s.staff ? [{ visibility: "staff" }] : []),
          ...(s.courseIds.length ? [{ courseId: { in: s.courseIds } }] : []),
        ],
      };
const toEntry = (r: {
  id: string;
  kind: string;
  refId: string;
  courseId: string | null;
  title: string;
  body: string;
  keywords: string;
  visibility: string;
  weightHint: number;
  updatedAt: Date;
}): Entry => ({
  id: r.id,
  kind: r.kind,
  refId: r.refId,
  courseId: r.courseId,
  title: r.title,
  body: r.body,
  keywords: r.keywords,
  visibility: r.visibility,
  weightHint: r.weightHint,
  updatedAt: r.updatedAt,
});
export type SearchParams = {
  q: string;
  kinds?: string[];
  courseId?: string;
  sort?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
  typo?: boolean;
  synonyms?: boolean;
};
export function urlFor(kind: string, refId: string, courseId: string | null, role: string) {
  const student = role === "STUDENT";
  const base = student ? "/student" : role === "TRAINER" ? "/trainer" : "/admin";
  switch (kind) {
    case "course":
      return student ? `/student/courses?course=${refId}` : `${base}/courses?course=${refId}`;
    case "lesson":
      return `${base}/courses?course=${courseId ?? ""}&lesson=${refId}`;
    case "assignment":
      return student
        ? `/student/assignments?assignment=${refId}`
        : `${base}/assignments?assignment=${refId}`;
    case "discussion":
      return student ? `/student/forums?post=${refId}` : `${base}/forums?post=${refId}`;
    case "glossary":
      return `${base}/courses?course=${courseId ?? ""}&glossary=${refId}`;
    case "library":
      return student ? `/student/library?resource=${refId}` : `/admin/library?resource=${refId}`;
    default:
      return `${base}/dashboard`;
  }
}
/** Runs a scoped search. `scope` has already been resolved by the privacy service; nothing here widens it. */
export async function run(scope: Scope, role: string, p: SearchParams, now = new Date()) {
  const bad =
    filterProblem({ kinds: p.kinds, from: p.from, to: p.to }) ?? sortProblem(p.sort ?? "relevance");
  if (bad) return fail(400, bad);
  const tokens = tokenize(p.q);
  if (!tokens.length)
    return {
      q: p.q,
      total: 0,
      page: 1,
      results: [],
      facets: { kinds: {}, courses: {} },
      corrected: null as string | null,
      usedSynonyms: false,
      usedTypoTolerance: false,
    };
  const [syn, weights] = await Promise.all([
    p.synonyms === false ? Promise.resolve(new Map<string, string[]>()) : loadSynonyms(),
    loadWeights(),
  ]);
  const ex = expandTokens(tokens, syn);
  const words = [...new Set([...tokens, ...[...ex.values()].flat()])].slice(0, 20);
  const base = {
    ...(p.kinds?.length ? { kind: { in: p.kinds } } : {}),
    ...(p.courseId ? { courseId: p.courseId } : {}),
    AND: [scopeWhere(scope)],
  };
  const where = {
    ...base,
    OR: words.flatMap((w) => [
      { title: { contains: w, mode: "insensitive" as const } },
      { keywords: { contains: w, mode: "insensitive" as const } },
      { body: { contains: w, mode: "insensitive" as const } },
    ]),
  };
  let rows = (await prisma.searchIndexEntry.findMany({ where, take: 1000 }))
    .map(toEntry)
    .filter((e) => visibleTo(e, scope));
  const filters: Filters = { kinds: p.kinds, courseId: p.courseId, from: p.from, to: p.to };
  const phrase = normalize(p.q);
  let scored = applyFilters(
    rows
      .map((e) => scoreEntry(e, tokens, syn, weights, now, phrase))
      .filter((x): x is Scored => !!x),
    filters,
  );
  let corrected: string | null = null,
    usedTypo = false;
  if (p.typo !== false && scored.length < 3) {
    // typo fallback: scan the visible rows (bounded) and let the scorer accept one-edit matches
    const pool = (
      await prisma.searchIndexEntry.findMany({
        where: base,
        take: 3000,
        select: {
          id: true,
          kind: true,
          refId: true,
          courseId: true,
          title: true,
          body: true,
          keywords: true,
          visibility: true,
          weightHint: true,
          updatedAt: true,
        },
      })
    )
      .map(toEntry)
      .filter((e) => visibleTo(e, scope));
    const c = correctQuery(p.q, vocabFrom(pool));
    if (c.changed) corrected = c.corrected;
    const have = new Set(scored.map((s) => s.entry.refId + s.entry.kind));
    const extra = applyFilters(
      pool
        .map((e) =>
          scoreEntry(e, tokenize(corrected ?? p.q), syn, weights, now, normalize(corrected ?? p.q)),
        )
        .filter((x): x is Scored => !!x && !have.has(x.entry.refId + x.entry.kind)),
      filters,
    );
    if (extra.length) usedTypo = true;
    scored = [...scored, ...extra];
  }
  const sorted = sortResults(scored, (p.sort ?? "relevance") as Sort),
    pg = pageOf(p.page, p.pageSize);
  return {
    q: p.q,
    corrected,
    total: sorted.length,
    page: pg.page,
    pageSize: pg.size,
    usedSynonyms: sorted.some((s) => s.viaSynonym),
    usedTypoTolerance: usedTypo || sorted.some((s) => s.viaTypo),
    facets: facetCounts(sorted),
    results: sorted
      .slice(pg.skip, pg.skip + pg.take)
      .map((s) => ({
        kind: s.entry.kind,
        refId: s.entry.refId,
        courseId: s.entry.courseId,
        title: s.entry.title,
        snippet: snippet(s.entry.body, s.matched.length ? s.matched : tokens),
        score: s.score,
        matched: s.matched,
        viaSynonym: s.viaSynonym,
        viaTypo: s.viaTypo,
        updatedAt: s.entry.updatedAt,
        url: urlFor(s.entry.kind, s.entry.refId, s.entry.courseId, role),
      })),
  };
}
