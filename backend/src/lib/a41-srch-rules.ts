// A41 SRCH — pure rules for search: normalising and tokenising, typo tolerance (Damerau-Levenshtein <= 1), synonyms, scoring, filters, sorting, snippets, autocomplete, privacy of queries and the visibility check that runs BEFORE scoring.
export const KINDS = [
  "course",
  "lesson",
  "assignment",
  "discussion",
  "glossary",
  "library",
  "announcement",
] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<string, string> = {
  course: "Course",
  lesson: "Lesson",
  assignment: "Assignment",
  discussion: "Discussion",
  glossary: "Glossary",
  library: "Library",
  announcement: "Announcement",
};
export type Entry = {
  id?: string;
  kind: string;
  refId: string;
  courseId: string | null;
  title: string;
  body: string;
  keywords: string;
  visibility: string;
  weightHint?: number;
  updatedAt: Date;
};
export const STOP = new Set([
  "the",
  "a",
  "an",
  "of",
  "and",
  "or",
  "to",
  "in",
  "on",
  "for",
  "is",
  "are",
  "my",
  "me",
  "how",
  "do",
  "i",
  "what",
  "with",
  "at",
  "by",
  "from",
]);
export const MAX_QUERY = 120;
/** Lowercase, strip accents and punctuation, collapse spaces. */
export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
export const tokenize = (s: string) =>
  normalize(s)
    .split(" ")
    .filter((t) => t.length >= 2 && !STOP.has(t));
export const stem = (t: string) =>
  t.length > 4 && t.endsWith("ies")
    ? t.slice(0, -3) + "y"
    : t.length > 4 && t.endsWith("es")
      ? t.slice(0, -2)
      : t.length > 3 && t.endsWith("s") && !t.endsWith("ss")
        ? t.slice(0, -1)
        : t;
/** Damerau-Levenshtein distance (adjacent swaps count as one edit), stops early past `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [
    i,
    ...Array(b.length).fill(0),
  ]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}
/** A token may be mistyped only when it is long enough that one edit cannot turn it into another word. */
export const typoAllowed = (t: string) => t.length >= 4;
export const isTypoOf = (typed: string, word: string) =>
  typoAllowed(typed) && typed[0] === word[0] && editDistance(typed, word, 1) <= 1;
/** The nearest vocabulary word for a mistyped token, or null. Ties go to the more frequent word, then alphabetically. */
export function correctToken(token: string, vocab: Map<string, number>): string | null {
  if (vocab.has(token) || !typoAllowed(token)) return null;
  let best: string | null = null,
    bf = -1;
  for (const [w, f] of vocab)
    if (isTypoOf(token, w) && (f > bf || (f === bf && best !== null && w < best))) {
      best = w;
      bf = f;
    }
  return best;
}
export function correctQuery(
  q: string,
  vocab: Map<string, number>,
): { corrected: string; changed: boolean } {
  const out = tokenize(q).map((t) => correctToken(t, vocab) ?? t);
  const corrected = out.join(" ");
  return { corrected, changed: corrected !== tokenize(q).join(" ") };
}
export const vocabFrom = (entries: { title: string; keywords: string }[]) => {
  const m = new Map<string, number>();
  for (const e of entries)
    for (const t of tokenize(`${e.title} ${e.keywords}`)) m.set(t, (m.get(t) ?? 0) + 1);
  return m;
};
/** Built-in synonym groups; the institution can add groups (SearchSynonymGroup) that are merged in. */
export const DEFAULT_SYNONYMS: string[][] = [
  ["assignment", "homework", "coursework", "task"],
  ["exam", "test", "examination", "cat"],
  ["fees", "tuition", "payment"],
  ["timetable", "schedule", "calendar"],
  ["grade", "mark", "score", "result"],
  ["trainer", "instructor", "lecturer", "teacher", "tutor"],
  ["unit", "module", "subject"],
  ["certificate", "certification", "award"],
  ["resit", "retake", "supplementary"],
  ["forum", "discussion", "thread"],
];
export function synonymMap(groups: string[][]): Map<string, string[]> {
  const m = new Map<string, Set<string>>();
  for (const g of groups) {
    const n = g.map((x) => normalize(x)).filter(Boolean);
    for (const t of n) {
      const s = m.get(t) ?? new Set<string>();
      n.forEach((o) => o !== t && s.add(o));
      m.set(t, s);
    }
  }
  return new Map([...m].map(([k, v]) => [k, [...v]]));
}
export function expandTokens(tokens: string[], syn: Map<string, string[]>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const t of tokens) out.set(t, syn.get(t) ?? syn.get(stem(t)) ?? []);
  return out;
}
export const synonymGroupProblem = (terms: string[]): string | null => {
  const n = terms.map(normalize).filter(Boolean);
  if (n.length < 2 || n.length > 12) return "A synonym group has 2 to 12 words.";
  if (new Set(n).size !== n.length) return "A word appears twice in the group.";
  if (n.some((x) => x.includes(" ") || x.length > 30))
    return "Use single words (up to 30 characters).";
  return null;
};
/** Queries that look like personal data are never stored or logged. */
export const PERSONAL_PATTERNS: RegExp[] = [
  /[\w.+-]+@[\w-]+\.[\w.]+/,
  /(?:\+?254|0)[17]\d{8}\b/,
  /\b\d{7,9}\b/,
  /\b(?:password|passcode|pin)\b/i,
];
export const looksPersonal = (q: string) => PERSONAL_PATTERNS.some((p) => p.test(q));
export function cleanQuery(raw: string): { q: string; problem: string | null } {
  const q = raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY);
  return { q, problem: q.length < 2 ? "Type at least 2 characters." : null };
}
export const logSafeTerm = (q: string) =>
  looksPersonal(q) ? null : normalize(q).slice(0, 80) || null;
/** Visibility is decided BEFORE scoring so a hidden row can never influence ranking or counts. */
export function visibleTo(
  e: { visibility: string; courseId: string | null },
  s: { all: boolean; courseIds: string[]; staff: boolean },
) {
  if (e.visibility === "public") return true;
  if (e.visibility === "staff") return s.staff;
  if (s.all) return true;
  return !!e.courseId && s.courseIds.includes(e.courseId);
}
export type Weights = Record<string, { weight: number; titleBoost: number; recencyDays: number }>;
export const DEFAULT_WEIGHT = { weight: 1, titleBoost: 3, recencyDays: 0 };
export type Scored = {
  entry: Entry;
  score: number;
  matched: string[];
  viaTypo: boolean;
  viaSynonym: boolean;
};
export function scoreEntry(
  e: Entry,
  tokens: string[],
  syn: Map<string, string[]>,
  weights: Weights,
  now: Date,
  phrase = "",
): Scored | null {
  if (!tokens.length) return null;
  const w = weights[e.kind] ?? DEFAULT_WEIGHT,
    title = normalize(e.title),
    titleT = tokenize(e.title),
    bodyT = new Set(tokenize(e.body).map(stem)),
    keyT = new Set(tokenize(e.keywords).map(stem));
  let score = 0,
    hits = 0,
    viaTypo = false,
    viaSynonym = false;
  const matched: string[] = [];
  for (const t of tokens) {
    const st = stem(t);
    let s = 0;
    if (titleT.some((x) => stem(x) === st)) s = 5 * w.titleBoost;
    else if (title.includes(t)) s = 3 * w.titleBoost;
    else if (keyT.has(st)) s = 2.5;
    else if (bodyT.has(st)) s = 1;
    if (s === 0)
      for (const alt of syn.get(t) ?? syn.get(st) ?? []) {
        const sa = stem(alt);
        const hit = titleT.some((x) => stem(x) === sa)
          ? 4 * w.titleBoost * 0.8
          : keyT.has(sa)
            ? 2
            : bodyT.has(sa)
              ? 0.8
              : 0;
        if (hit) {
          s = hit;
          viaSynonym = true;
          break;
        }
      }
    if (s === 0 && typoAllowed(t)) {
      const near = [...titleT, ...keyT].find((x) => isTypoOf(t, x));
      if (near) {
        s = 3 * w.titleBoost * 0.6;
        viaTypo = true;
      } else {
        const nb = [...bodyT].find((x) => isTypoOf(t, x));
        if (nb) {
          s = 0.5;
          viaTypo = true;
        }
      }
    }
    if (s > 0) {
      score += s;
      hits++;
      matched.push(t);
    }
  }
  if (!hits) return null;
  if (hits < tokens.length && tokens.length > 1) score *= 0.5 + 0.5 * (hits / tokens.length);
  if (phrase && title.includes(phrase)) score += 8 * w.titleBoost;
  if (title === phrase) score += 10;
  score *= w.weight * (e.weightHint ?? 1);
  if (w.recencyDays > 0) {
    const age = (now.getTime() - e.updatedAt.getTime()) / 86_400_000;
    score *= 1 + Math.max(0, 1 - age / w.recencyDays) * 0.3;
  }
  return { entry: e, score: Math.round(score * 100) / 100, matched, viaTypo, viaSynonym };
}
export const SORTS = ["relevance", "newest", "oldest", "title", "kind"] as const;
export type Sort = (typeof SORTS)[number];
export const sortProblem = (s: string) =>
  (SORTS as readonly string[]).includes(s) ? null : `Sort by one of: ${SORTS.join(", ")}.`;
export function sortResults<T extends { score: number; entry: Entry }>(rows: T[], by: Sort): T[] {
  const tie = (a: T, b: T) =>
    a.entry.title.localeCompare(b.entry.title) || a.entry.refId.localeCompare(b.entry.refId);
  const f: Record<Sort, (a: T, b: T) => number> = {
    relevance: (a, b) => b.score - a.score || tie(a, b),
    newest: (a, b) => b.entry.updatedAt.getTime() - a.entry.updatedAt.getTime() || tie(a, b),
    oldest: (a, b) => a.entry.updatedAt.getTime() - b.entry.updatedAt.getTime() || tie(a, b),
    title: tie,
    kind: (a, b) => a.entry.kind.localeCompare(b.entry.kind) || b.score - a.score || tie(a, b),
  };
  return [...rows].sort(f[by]);
}
export type Filters = { kinds?: string[]; courseId?: string; from?: Date; to?: Date };
export function filterProblem(f: Filters): string | null {
  if (f.kinds?.some((k) => !(KINDS as readonly string[]).includes(k)))
    return `Kinds allowed: ${KINDS.join(", ")}.`;
  if (f.from && f.to && f.from > f.to) return "The start date is after the end date.";
  return null;
}
export const applyFilters = <T extends { entry: Entry }>(rows: T[], f: Filters): T[] =>
  rows.filter(
    ({ entry: e }) =>
      (!f.kinds?.length || f.kinds.includes(e.kind)) &&
      (!f.courseId || e.courseId === f.courseId) &&
      (!f.from || e.updatedAt >= f.from) &&
      (!f.to || e.updatedAt <= f.to),
  );
export function facetCounts(rows: { entry: Entry }[]) {
  const kinds: Record<string, number> = {},
    courses: Record<string, number> = {};
  for (const { entry: e } of rows) {
    kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
    if (e.courseId) courses[e.courseId] = (courses[e.courseId] ?? 0) + 1;
  }
  return { kinds, courses };
}
export function snippet(body: string, tokens: string[], len = 160): string {
  const flat = body.replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const low = normalize(flat);
  let at = -1;
  for (const t of tokens) {
    const i = low.indexOf(t);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  const start = Math.max(0, (at < 0 ? 0 : at) - 40);
  const s = flat.slice(start, start + len);
  return (start > 0 ? "…" : "") + s + (start + len < flat.length ? "…" : "");
}
export function autocomplete(
  prefix: string,
  candidates: { text: string; kind: string }[],
  history: string[],
  limit = 8,
) {
  const p = normalize(prefix);
  if (p.length < 2) return [];
  const seen = new Set<string>(),
    out: { text: string; kind: string; from: "history" | "index" }[] = [];
  for (const h of history) {
    const n = normalize(h);
    if (n.startsWith(p) && !seen.has(n)) {
      seen.add(n);
      out.push({ text: h, kind: "recent", from: "history" });
    }
  }
  for (const c of [...candidates].sort(
    (a, b) => a.text.length - b.text.length || a.text.localeCompare(b.text),
  )) {
    const n = normalize(c.text);
    if ((n.startsWith(p) || n.split(" ").some((w) => w.startsWith(p))) && !seen.has(n)) {
      seen.add(n);
      out.push({ text: c.text, kind: c.kind, from: "index" });
    }
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}
export const WEIGHT_LIMITS = {
  weight: [0.1, 5],
  titleBoost: [1, 8],
  recencyDays: [0, 730],
} as const;
export function weightProblem(w: {
  kind: string;
  weight: number;
  titleBoost: number;
  recencyDays: number;
}): string | null {
  if (!(KINDS as readonly string[]).includes(w.kind)) return "Unknown kind.";
  for (const k of ["weight", "titleBoost", "recencyDays"] as const) {
    const [lo, hi] = WEIGHT_LIMITS[k];
    if (typeof w[k] !== "number" || Number.isNaN(w[k]) || w[k] < lo || w[k] > hi)
      return `${k} must be between ${lo} and ${hi}.`;
  }
  return null;
}
export const HISTORY_MAX = 50;
/** Index text: strips markup and collapses space, bounded so one lesson cannot bloat the index. */
export const indexText = (s: string | null | undefined, max = 4000) =>
  (s ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
export const keywordsOf = (...parts: (string | null | undefined)[]) =>
  uniqTokens(parts.map((p) => p ?? "").join(" "))
    .slice(0, 40)
    .join(" ");
const uniqTokens = (s: string) => [...new Set(tokenize(s))];
/** Staleness: an index entry is stale when it was refreshed longer ago than `hours` while its source changed, or the index is empty. */
export const healthStatus = (o: {
  indexed: number;
  stale: number;
  lastRunAt: Date | null;
  now: Date;
  maxAgeHours: number;
  probeMs: number;
  probeOk: boolean;
}): "ok" | "degraded" | "down" =>
  !o.probeOk
    ? "down"
    : o.indexed === 0 ||
        o.probeMs > 2000 ||
        (o.lastRunAt
          ? (o.now.getTime() - o.lastRunAt.getTime()) / 3_600_000 > o.maxAgeHours
          : true) ||
        o.stale > Math.max(5, o.indexed * 0.1)
      ? "degraded"
      : "ok";
// SRCH024 — attribution: which words of an AI answer a source supports.
export function groundSentences(answer: string, sources: { title: string; text: string }[]) {
  const sentences = answer
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 12);
  const bag = sources.map((s) => new Set(tokenize(`${s.title} ${s.text}`).map(stem)));
  return sentences.map((sentence) => {
    const t = tokenize(sentence).map(stem);
    const cites = bag
      .map((b, i) => ({ i, overlap: t.length ? t.filter((x) => b.has(x)).length / t.length : 0 }))
      .filter((x) => x.overlap >= 0.35)
      .sort((a, b) => b.overlap - a.overlap)
      .slice(0, 2);
    return { sentence, sources: cites.map((c) => c.i), supported: cites.length > 0 };
  });
}
