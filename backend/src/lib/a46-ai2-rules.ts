// A46 AI — pure rules for the AI features that analyse rather than write: adaptive learning, recommendations, question difficulty, evidence organisation, progress summaries, coverage, metadata, tags, duplicates, accessibility and quality review, support replies, question classification, blueprints, analytics explanations, fairness, alternative explanations, approval rules, FAQ search and multilingual support. No Prisma here.
import { readingGrade } from "./a45-aitrust-rules.js";
import {
  BLOOM_ORDER,
  bloomOf,
  bm25Search,
  detectLanguage,
  extractJson,
  isSupportedLang,
  jaccard,
  LANG_NAMES,
  mapToOutcomes,
  numbersIn,
  shingles,
  stems,
  textSimilarity,
  tokens,
  topKeywords,
  wordCount,
  asStr,
  type Doc,
  type Outcome,
} from "./a46-ai-rules.js";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const variance = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
};

/* ---------- AI019 question difficulty adaptation (Elo) ---------- */
export const START_RATING = 1000;
export const DIFFICULTY_RATING: Record<string, number> = { easy: 850, medium: 1000, hard: 1150 };
export const expectedCorrect = (ability: number, difficulty: number) =>
  1 / (1 + 10 ** ((difficulty - ability) / 400));
/** One answer moves the learner's rating; fast new learners move more (K shrinks from 40 to 16 over 30 attempts). */
export function updateRating(
  ability: number,
  attempts: number,
  difficulty: number,
  correct: boolean,
): { rating: number; delta: number } {
  const k = Math.max(16, 40 - attempts * 0.8);
  const d = k * ((correct ? 1 : 0) - expectedCorrect(ability, difficulty));
  return { rating: Math.round((ability + d) * 10) / 10, delta: r1(d) };
}
export type BankQuestion = {
  id: string;
  difficulty: string;
  topic?: string | null;
  seen?: boolean;
};
/** Picks the question whose chance of being answered correctly is closest to `target` (0.7 keeps practice challenging but fair); unseen questions first. */
export function pickNext(
  ability: number,
  bank: BankQuestion[],
  target = 0.7,
): { question: BankQuestion; pCorrect: number } | null {
  const pool = bank.some((q) => !q.seen) ? bank.filter((q) => !q.seen) : bank;
  if (!pool.length) return null;
  const scored = pool
    .map((q) => ({
      question: q,
      pCorrect: r3(expectedCorrect(ability, DIFFICULTY_RATING[q.difficulty] ?? 1000)),
    }))
    .sort(
      (a, b) =>
        Math.abs(a.pCorrect - target) - Math.abs(b.pCorrect - target) ||
        a.question.id.localeCompare(b.question.id),
    );
  return scored[0];
}
export const levelOfRating = (r: number) =>
  r < 920 ? "beginner" : r < 1080 ? "developing" : "confident";
export const streakAdvice = (streak: number): string | null =>
  streak >= 4
    ? "Four right in a row: moving to harder questions."
    : streak <= -3
      ? "Three misses in a row: switching to easier questions and offering the lesson again."
      : null;

/* ---------- AI016 adaptive recommendations ---------- */
export type RecInput = {
  weakTopics: { topic: string; rating: number; attempts: number }[];
  lessons: { id: string; title: string; topic?: string; done: boolean; order: number }[];
  deadlines: { id: string; title: string; dueAt: Date; submitted: boolean }[];
  now: Date;
};
export type Rec = {
  kind: string;
  itemType: string;
  itemRef: string;
  title: string;
  score: number;
  reason: string;
};
export function adaptiveRecommendations(i: RecInput, max = 6): Rec[] {
  const out: Rec[] = [];
  for (const d of i.deadlines) {
    if (d.submitted) continue;
    const days = (d.dueAt.getTime() - i.now.getTime()) / 86_400_000;
    if (days < -7) continue;
    const score = days < 0 ? 100 : days <= 2 ? 90 : days <= 7 ? 70 : 40;
    out.push({
      kind: "deadline",
      itemType: "assessment",
      itemRef: d.id,
      title: d.title,
      score,
      reason:
        days < 0
          ? "This is overdue."
          : `Due in ${Math.max(0, Math.ceil(days))} day(s) and not yet submitted.`,
    });
  }
  const weak = [...i.weakTopics]
    .filter((w) => w.attempts >= 2)
    .sort((a, b) => a.rating - b.rating)
    .slice(0, 3);
  for (const w of weak) {
    const les = i.lessons.find(
      (l) => !l.done && l.topic && stems(l.topic).some((s) => stems(w.topic).includes(s)),
    );
    if (les)
      out.push({
        kind: "weak_topic",
        itemType: "lesson",
        itemRef: les.id,
        title: les.title,
        score: Math.min(95, 60 + Math.round((1000 - w.rating) / 10)),
        reason: `Your practice on "${w.topic}" is below the class level; this lesson covers it.`,
      });
    else
      out.push({
        kind: "practice",
        itemType: "topic",
        itemRef: w.topic,
        title: `Practise ${w.topic}`,
        score: 55,
        reason: `You have answered ${w.attempts} questions on "${w.topic}" and found them hard.`,
      });
  }
  const next = [...i.lessons].filter((l) => !l.done).sort((a, b) => a.order - b.order)[0];
  if (next)
    out.push({
      kind: "next_lesson",
      itemType: "lesson",
      itemRef: next.id,
      title: next.title,
      score: 50,
      reason: "The next lesson in your course.",
    });
  const seen = new Set<string>();
  return out
    .filter((r) => {
      const k = `${r.itemType}:${r.itemRef}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, max);
}

/* ---------- AI018 resource recommendations ---------- */
export type Resource = {
  id: string;
  type: string;
  title: string;
  text: string;
  tags?: string[];
  lang?: string;
};
export function recommendResources(
  weak: string[],
  resources: Resource[],
  seen: Set<string>,
  opts: { max?: number; lang?: string } = {},
): Rec[] {
  if (!weak.length) return [];
  const q = weak.join(" ");
  const docs: Doc[] = resources.map((r) => ({
    id: r.id,
    type: r.type,
    title: `${r.title} ${(r.tags ?? []).join(" ")}`,
    text: r.text,
  }));
  const hits = bm25Search(docs, q, { fuzzy: true, limit: 40 });
  const byId = new Map(resources.map((r) => [r.id, r]));
  const perType = new Map<string, number>();
  const out: Rec[] = [];
  for (const h of hits) {
    const r = byId.get(h.id)!;
    if (seen.has(`${r.type}:${r.id}`)) continue;
    if (opts.lang && r.lang && r.lang !== opts.lang) continue;
    const n = perType.get(r.type) ?? 0;
    if (n >= 3) continue;
    perType.set(r.type, n + 1);
    const matched = weak.filter((w) =>
      stems(w).some((s) => stems(`${r.title} ${r.text}`).includes(s)),
    );
    out.push({
      kind: "resource",
      itemType: r.type,
      itemRef: r.id,
      title: r.title,
      score: Math.min(95, Math.round(h.score * 10) + 20),
      reason: matched.length
        ? `Matches what you are working on: ${matched.slice(0, 3).join(", ")}.`
        : "Related to your recent practice.",
    });
    if (out.length >= (opts.max ?? 6)) break;
  }
  return out;
}

/* ---------- AI033 competency evidence organisation ---------- */
export type Evidence = {
  id: string;
  type: string;
  elementId?: string | null;
  status: string;
  submittedAt: Date;
  description: string;
};
export type EvidenceBundle = {
  elements: {
    elementId: string;
    label: string;
    evidence: string[];
    types: string[];
    accepted: number;
    sufficient: boolean;
    gaps: string[];
  }[];
  unassigned: string[];
  verdict: "ready" | "gaps" | "empty";
  summary: string[];
};
export function organiseEvidence(
  elements: { id: string; label: string }[],
  evidence: Evidence[],
  now: Date,
  opts: { minPieces?: number; minTypes?: number; validMonths?: number } = {},
): EvidenceBundle {
  const minP = opts.minPieces ?? 2,
    minT = opts.minTypes ?? 2,
    cut = now.getTime() - (opts.validMonths ?? 24) * 30 * 86_400_000;
  const live = evidence.filter((e) => e.status !== "rejected");
  const rows = elements.map((el) => {
    const mine = live.filter((e) => e.elementId === el.id);
    const accepted = mine.filter((e) => e.status === "accepted");
    const current = accepted.filter((e) => e.submittedAt.getTime() >= cut);
    const types = [...new Set(current.map((e) => e.type))];
    const gaps: string[] = [];
    if (!mine.length) gaps.push("No evidence yet.");
    else {
      if (accepted.length < mine.length)
        gaps.push(`${mine.length - accepted.length} piece(s) await review.`);
      if (current.length < minP)
        gaps.push(`Needs ${minP - current.length} more accepted, current piece(s).`);
      if (types.length < minT && current.length)
        gaps.push(`Needs a different kind of evidence (have: ${types.join(", ") || "none"}).`);
      if (accepted.length > current.length) gaps.push("Some accepted evidence is out of date.");
    }
    return {
      elementId: el.id,
      label: el.label,
      evidence: mine.map((e) => e.id),
      types,
      accepted: accepted.length,
      sufficient: current.length >= minP && types.length >= minT,
      gaps,
    };
  });
  const known = new Set(elements.map((e) => e.id));
  const unassigned = live.filter((e) => !e.elementId || !known.has(e.elementId)).map((e) => e.id);
  const done = rows.filter((r) => r.sufficient).length;
  const verdict = !live.length
    ? "empty"
    : done === rows.length && rows.length > 0
      ? "ready"
      : "gaps";
  const summary = [
    `${done} of ${rows.length} element(s) have enough evidence.`,
    ...(unassigned.length ? [`${unassigned.length} piece(s) are not linked to an element.`] : []),
    ...rows
      .filter((r) => !r.sufficient)
      .slice(0, 5)
      .map((r) => `${r.label}: ${r.gaps[0] ?? "needs more evidence"}`),
  ];
  return { elements: rows, unassigned, verdict, summary };
}

/* ---------- AI034 progress summaries ---------- */
export type ProgressFacts = {
  name: string;
  courseTitle: string;
  attendancePct: number | null;
  avgScore: number | null;
  classAvg: number | null;
  submitted: number;
  expected: number;
  lessonsDone: number;
  lessonsTotal: number;
  scores: number[];
  atRisk: boolean;
};
export const trendOf = (xs: number[]): "improving" | "steady" | "declining" | "unknown" => {
  if (xs.length < 3) return "unknown";
  const h = Math.floor(xs.length / 2);
  const d = mean(xs.slice(h)) - mean(xs.slice(0, h));
  return d > 5 ? "improving" : d < -5 ? "declining" : "steady";
};
export function progressFacts(f: ProgressFacts): string[] {
  const out = [
    `${f.name} has completed ${f.lessonsDone} of ${f.lessonsTotal} lessons in ${f.courseTitle} (${pct(f.lessonsDone, f.lessonsTotal)}%).`,
    `${f.submitted} of ${f.expected} expected submissions are in.`,
  ];
  if (f.attendancePct != null) out.push(`Attendance is ${f.attendancePct}%.`);
  if (f.avgScore != null)
    out.push(
      `The average score is ${f.avgScore}%${f.classAvg != null ? `, against a class average of ${f.classAvg}%` : ""}.`,
    );
  const t = trendOf(f.scores);
  if (t !== "unknown") out.push(`Recent scores are ${t}.`);
  if (f.atRisk) out.push("This learner is flagged for support.");
  return out;
}
export const progressPrompt = (f: ProgressFacts, facts: string[]) => ({
  system:
    "Write a short, kind, factual progress note for a trainer to send to a learner. Use only the facts given; every number you write must appear in the facts. Do not predict grades, do not compare with named people, and end with one practical next step. Under 120 words.",
  prompt: `Learner: ${f.name}\nFacts:\n${facts.map((x) => `- ${x}`).join("\n")}`,
});
/** A narrative may use only numbers that are in the facts. */
export function checkNarrative(
  narrative: string,
  facts: string[],
): { ok: boolean; problems: string[] } {
  const allowed = new Set(numbersIn(facts.join(" ")));
  const extra = [...new Set(numbersIn(narrative))].filter((n) => !allowed.has(n));
  const problems: string[] = [];
  if (extra.length)
    problems.push(
      `The note uses numbers that are not in the records: ${extra.slice(0, 5).join(", ")}.`,
    );
  if (wordCount(narrative) > 200) problems.push("The note is too long.");
  if (/\b(will|going to)\s+(fail|pass|drop out)\b/i.test(narrative))
    problems.push("The note predicts an outcome.");
  return { ok: !problems.length, problems };
}

/* ---------- AI036 curriculum coverage ---------- */
export type CoverItem = {
  id: string;
  type: "lesson" | "question" | "assessment";
  title: string;
  text: string;
  bloom?: string | null;
};
export type Coverage = {
  coveragePct: number;
  outcomes: {
    outcomeId: string;
    code: string;
    lessons: number;
    questions: number;
    level: string | null;
    status: "covered" | "taught_not_assessed" | "assessed_not_taught" | "uncovered";
    bloomGap: boolean;
  }[];
  unmapped: string[];
  summary: string[];
};
export function coverageAnalysis(outcomes: Outcome[], items: CoverItem[], min = 0.12): Coverage {
  const tally = new Map(outcomes.map((o) => [o.id, { lessons: 0, questions: 0 }]));
  const unmapped: string[] = [];
  for (const it of items) {
    const m = mapToOutcomes(it.text, outcomes, { min, max: 3 });
    if (!m.length) {
      unmapped.push(it.id);
      continue;
    }
    for (const x of m) {
      const t = tally.get(x.outcomeId)!;
      if (it.type === "lesson") t.lessons++;
      else t.questions++;
    }
  }
  const rows = outcomes.map((o) => {
    const t = tally.get(o.id)!;
    const status =
      t.lessons && t.questions
        ? "covered"
        : t.lessons
          ? "taught_not_assessed"
          : t.questions
            ? "assessed_not_taught"
            : "uncovered";
    const want = BLOOM_ORDER.indexOf((o.level ?? "understand") as never);
    const best = items
      .filter(
        (it) => it.type !== "lesson" && it.bloom && mapToOutcomes(it.text, [o], { min }).length,
      )
      .map((it) => BLOOM_ORDER.indexOf(it.bloom as never));
    const bloomGap = t.questions > 0 && want > 0 && best.length > 0 && Math.max(...best) < want;
    return {
      outcomeId: o.id,
      code: o.code,
      lessons: t.lessons,
      questions: t.questions,
      level: o.level ?? null,
      status: status as Coverage["outcomes"][number]["status"],
      bloomGap,
    };
  });
  const covered = rows.filter((r) => r.status === "covered").length;
  const summary = [`${covered} of ${rows.length} outcome(s) are both taught and assessed.`];
  const nt = rows.filter((r) => r.status === "taught_not_assessed");
  const na = rows.filter((r) => r.status === "assessed_not_taught");
  const un = rows.filter((r) => r.status === "uncovered");
  if (un.length) summary.push(`Not covered: ${un.map((r) => r.code).join(", ")}.`);
  if (nt.length) summary.push(`Taught but never assessed: ${nt.map((r) => r.code).join(", ")}.`);
  if (na.length) summary.push(`Assessed but never taught: ${na.map((r) => r.code).join(", ")}.`);
  const bg = rows.filter((r) => r.bloomGap);
  if (bg.length)
    summary.push(
      `Questions test at a lower level than the outcome asks: ${bg.map((r) => r.code).join(", ")}.`,
    );
  return { coveragePct: pct(covered, rows.length), outcomes: rows, unmapped, summary };
}

/* ---------- AI037 resource metadata ---------- */
export type ResourceMetaOut = {
  title: string;
  keywords: string[];
  language: string;
  wordCount: number;
  readingGrade: number;
  readMinutes: number;
  headings: string[];
  identifiers: { doi?: string; isbn?: string };
  year: number | null;
  kind: string;
};
export function extractMetadata(text: string, hintTitle?: string): ResourceMetaOut {
  const clean = text.replace(/\r/g, "");
  const lines = clean
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const md = lines.find((l) => /^#\s+/.test(l))?.replace(/^#\s+/, "");
  const first = lines.find((l) => l.length >= 4 && l.length <= 120 && !/[.!?]$/.test(l));
  const headings = lines
    .filter((l) => /^#{1,4}\s+/.test(l))
    .map((l) => l.replace(/^#+\s+/, ""))
    .slice(0, 20);
  const doi = clean.match(/\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/)?.[0];
  const isbn = clean
    .match(/\b(?:97[89][- ]?)?\d{1,5}[- ]?\d{1,7}[- ]?\d{1,7}[- ]?[\dX]\b/g)
    ?.find((x) => x.replace(/\D/g, "").length >= 10);
  const years = (clean.match(/\b(19[5-9]\d|20[0-4]\d)\b/g) ?? []).map(Number);
  const words = wordCount(clean);
  const kind = /\b(abstract|references|bibliography)\b/i.test(clean)
    ? "article"
    : /\b(step \d|procedure|safety|equipment)\b/i.test(clean)
      ? "procedure"
      : headings.length >= 3
        ? "chapter"
        : "note";
  return {
    title: (hintTitle || md || first || "Untitled").slice(0, 160),
    keywords: topKeywords(clean, 8).map((k) => k.term),
    language: detectLanguage(clean).lang,
    wordCount: words,
    readingGrade: readingGrade(clean.slice(0, 20_000)),
    readMinutes: Math.max(1, Math.round(words / 200)),
    headings,
    identifiers: {
      ...(doi ? { doi: doi.replace(/[.,;)]+$/, "") } : {}),
      ...(isbn ? { isbn: isbn.replace(/[^\dX]/g, "") } : {}),
    },
    year: years.length ? Math.max(...years) : null,
    kind,
  };
}

/* ---------- AI038 tagging ---------- */
export type TagSuggestion = { tag: string; confidence: number; source: "vocabulary" | "keyword" };
export function suggestTags(text: string, vocabulary: string[], max = 6): TagSuggestion[] {
  const st = stems(text);
  const have = new Set(st);
  const out: TagSuggestion[] = [];
  for (const v of vocabulary) {
    const vs = stems(v);
    if (!vs.length) continue;
    const hit = vs.filter((s) => have.has(s)).length / vs.length;
    if (hit >= 0.99) {
      const count = vs.reduce((n, s) => n + st.filter((x) => x === s).length, 0);
      out.push({ tag: v, confidence: Math.min(0.95, 0.6 + count * 0.05), source: "vocabulary" });
    }
  }
  const known = new Set(out.flatMap((o) => stems(o.tag)));
  for (const k of topKeywords(text, 12)) {
    if (out.length >= max) break;
    if (k.count >= 3 && k.term.length >= 5 && !known.has(k.term))
      out.push({
        tag: k.term,
        confidence: Math.min(0.6, 0.25 + k.count * 0.04),
        source: "keyword",
      });
  }
  return out
    .sort((a, b) => b.confidence - a.confidence || a.tag.localeCompare(b.tag))
    .slice(0, max);
}
export const normaliseTag = (t: string): string | null => {
  const s = t
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}-]/gu, "");
  return s.length >= 2 && s.length <= 40 ? s : null;
};

/* ---------- AI039 duplicate detection ---------- */
export type DupItem = { type: string; id: string; text: string };
export type DupPair = {
  a: DupItem;
  b: DupItem;
  similarity: number;
  kind: "exact" | "near" | "contained";
};
export function findDuplicates(
  items: DupItem[],
  opts: { near?: number; contained?: number; minWords?: number } = {},
): DupPair[] {
  const near = opts.near ?? 0.6,
    cont = opts.contained ?? 0.9,
    minW = opts.minWords ?? 6;
  const prepared = items
    .filter((i) => wordCount(i.text) >= minW)
    .map((i) => ({ i, norm: tokens(i.text, true).join(" "), sh: shingles(i.text) }));
  const out: DupPair[] = [];
  for (let x = 0; x < prepared.length; x++)
    for (let y = x + 1; y < prepared.length; y++) {
      const A = prepared[x],
        B = prepared[y];
      if (A.i.type === B.i.type && A.i.id === B.i.id) continue;
      if (A.norm === B.norm) {
        out.push({ a: A.i, b: B.i, similarity: 1, kind: "exact" });
        continue;
      }
      const s = jaccard(A.sh, B.sh);
      if (s >= near) {
        out.push({ a: A.i, b: B.i, similarity: r3(s), kind: "near" });
        continue;
      }
      const small = A.sh.size <= B.sh.size ? A : B,
        big = small === A ? B : A;
      let c = 0;
      for (const g of small.sh) if (big.sh.has(g)) c++;
      const cr = small.sh.size ? c / small.sh.size : 0;
      if (cr >= cont && small.sh.size >= 4)
        out.push({ a: A.i, b: B.i, similarity: r3(cr), kind: "contained" });
    }
  return out.sort((a, b) => b.similarity - a.similarity);
}
export const pairKey = (a: DupItem, b: DupItem) => {
  const [p, q] = [a, b].sort((m, n) => `${m.type}:${m.id}`.localeCompare(`${n.type}:${n.id}`));
  return { aType: p.type, aRef: p.id, bType: q.type, bRef: q.id };
};

/* ---------- AI040 accessibility review ---------- */
export type Finding = { rule: string; severity: "error" | "warning" | "info"; detail: string };
export function accessibilityReview(
  content: string,
  opts: {
    kind?: string;
    hasTranscript?: boolean;
    hasCaptions?: boolean;
    targetGrade?: number;
  } = {},
): Finding[] {
  const f: Finding[] = [];
  const t = content ?? "";
  for (const m of t.matchAll(/!\[([^\]]*)\]\([^)]*\)/g))
    if (!m[1].trim())
      f.push({ rule: "image-alt", severity: "error", detail: "An image has no alternative text." });
  for (const m of t.matchAll(/<img\b[^>]*>/gi))
    if (!/\balt\s*=\s*"[^"]+"/i.test(m[0]))
      f.push({ rule: "image-alt", severity: "error", detail: "An <img> has no alt text." });
  const levels = [...t.matchAll(/^(#{1,6})\s+\S/gm)]
    .map((m) => m[1].length)
    .concat([...t.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1])));
  for (let i = 1; i < levels.length; i++)
    if (levels[i] > levels[i - 1] + 1) {
      f.push({
        rule: "heading-order",
        severity: "warning",
        detail: `Heading level jumps from ${levels[i - 1]} to ${levels[i]}.`,
      });
      break;
    }
  for (const m of t.matchAll(/\[([^\]]+)\]\([^)]+\)/g))
    if (/^(click here|here|read more|link|more|this)$/i.test(m[1].trim()))
      f.push({
        rule: "link-text",
        severity: "warning",
        detail: `The link text "${m[1]}" does not say where it goes.`,
      });
  if (/\b(the (red|green|blue) (button|line|box)|colou?r(?:ed)? (?:alone|only))\b/i.test(t))
    f.push({
      rule: "colour-only",
      severity: "warning",
      detail: "Instructions rely on colour; add a label or shape.",
    });
  const letters = t.replace(/[^A-Za-z]/g, "");
  if (letters.length > 40 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.6)
    f.push({
      rule: "all-caps",
      severity: "warning",
      detail: "Most of the text is in capitals, which is hard to read.",
    });
  for (const p of t.split(/\n{2,}/))
    if (wordCount(p) > 180) {
      f.push({
        rule: "long-paragraph",
        severity: "info",
        detail: "A paragraph is longer than 180 words; break it up.",
      });
      break;
    }
  if (/<table\b/i.test(t) && !/<th\b/i.test(t))
    f.push({ rule: "table-header", severity: "error", detail: "A table has no header cells." });
  const grade = readingGrade(t.slice(0, 20_000));
  if (wordCount(t) > 60 && grade > (opts.targetGrade ?? 12))
    f.push({
      rule: "reading-level",
      severity: "info",
      detail: `Reading grade is ${grade}; the target is ${opts.targetGrade ?? 12}.`,
    });
  if ((opts.kind === "video" || opts.kind === "audio") && !opts.hasTranscript)
    f.push({
      rule: "transcript",
      severity: "error",
      detail: `This ${opts.kind} has no transcript.`,
    });
  if (opts.kind === "video" && !opts.hasCaptions)
    f.push({ rule: "captions", severity: "error", detail: "This video has no captions." });
  return f;
}

/* ---------- AI041 quality checks ---------- */
export type QItem = {
  id?: string;
  type: string;
  prompt: string;
  options?: string[];
  correct?: string | null;
  marks?: number;
  difficulty?: string;
};
export function questionQuality(q: QItem): Finding[] {
  const f: Finding[] = [];
  const p = q.prompt.trim();
  if (wordCount(p) < 4)
    f.push({
      rule: "too-short",
      severity: "error",
      detail: "The question is too short to be clear.",
    });
  if (/\b(not|never|except)\b/i.test(p) && !/\b(NOT|EXCEPT|NEVER)\b/.test(p))
    f.push({
      rule: "negative-wording",
      severity: "warning",
      detail: "A negative in the stem should be in capitals so learners notice it.",
    });
  if (/\b(always|never|all|none)\b/i.test(p) && q.type === "mcq")
    f.push({
      rule: "absolute-words",
      severity: "info",
      detail: "Absolute words make a stem easy to guess.",
    });
  if (/\b(TODO|TBD|lorem ipsum|xxx)\b|\{\{|\}\}/i.test(p))
    f.push({
      rule: "placeholder",
      severity: "error",
      detail: "The text still contains a placeholder.",
    });
  if (q.type === "mcq") {
    const o = (q.options ?? []).map((x) => x.trim());
    if (o.length < 3)
      f.push({
        rule: "options",
        severity: "error",
        detail: "A multiple-choice question needs at least 3 options.",
      });
    if (new Set(o.map((x) => x.toLowerCase())).size !== o.length)
      f.push({ rule: "duplicate-options", severity: "error", detail: "Two options are the same." });
    if (!q.correct || !o.some((x) => x.toLowerCase() === q.correct!.trim().toLowerCase()))
      f.push({
        rule: "answer-missing",
        severity: "error",
        detail: "The correct answer is not one of the options.",
      });
    if (o.some((x) => /\b(all|none) of the (above|these)\b/i.test(x)))
      f.push({ rule: "all-none", severity: "warning", detail: "Avoid 'all/none of the above'." });
    const longest = o.reduce((m, x) => (x.length > m.length ? x : m), "");
    if (
      o.length >= 3 &&
      q.correct &&
      longest.toLowerCase() === q.correct.trim().toLowerCase() &&
      longest.length > 1.8 * mean(o.filter((x) => x !== longest).map((x) => x.length))
    )
      f.push({
        rule: "longest-is-correct",
        severity: "info",
        detail: "The correct answer is much longer than the others.",
      });
  }
  if (q.type !== "mcq" && !q.correct && q.type === "short_answer")
    f.push({
      rule: "no-model-answer",
      severity: "warning",
      detail: "A short-answer question should have a model answer.",
    });
  if ((q.marks ?? 1) <= 0)
    f.push({ rule: "marks", severity: "error", detail: "Marks must be above zero." });
  if (q.difficulty === "hard" && (q.marks ?? 1) <= 1 && q.type !== "mcq")
    f.push({
      rule: "marks-vs-difficulty",
      severity: "info",
      detail: "A hard written question usually carries more than 1 mark.",
    });
  return f;
}
export function lessonQuality(l: {
  title: string;
  body: string;
  minutes?: number | null;
  objectives?: boolean;
}): Finding[] {
  const f: Finding[] = [];
  const w = wordCount(l.body);
  if (w < 30)
    f.push({ rule: "too-short", severity: "warning", detail: `Only ${w} words of content.` });
  if (/\b(TODO|TBD|lorem ipsum|xxx)\b|\{\{|\}\}/i.test(l.body))
    f.push({
      rule: "placeholder",
      severity: "error",
      detail: "The lesson still contains a placeholder.",
    });
  const rep = l.body.match(/\b(\w{3,})\s+\1\b/i);
  if (rep)
    f.push({
      rule: "repeated-word",
      severity: "info",
      detail: `The word "${rep[1]}" is repeated.`,
    });
  if (l.minutes && w > 0 && w / 200 > l.minutes * 2)
    f.push({
      rule: "time-estimate",
      severity: "info",
      detail: `${w} words take about ${Math.round(w / 200)} minutes to read, more than the ${l.minutes} planned.`,
    });
  if (l.objectives === false)
    f.push({
      rule: "no-objectives",
      severity: "warning",
      detail: "The lesson does not state what learners will be able to do.",
    });
  if (l.title.trim().length < 4)
    f.push({ rule: "title", severity: "warning", detail: "The title is too short." });
  return f;
}
export const qualityScore = (f: Finding[]) =>
  Math.max(
    0,
    100 -
      f.reduce((s, x) => s + (x.severity === "error" ? 25 : x.severity === "warning" ? 10 : 3), 0),
  );

/* ---------- AI042 support responses and AI097 FAQ search ---------- */
export const SENSITIVE_SUPPORT =
  /\b(suicid|self[- ]harm|kill myself|abuse|harass|assault|rape|threat|bully|discriminat|pregnan|hiv|refund dispute|lawyer|sue)\w*\b/i;
export type SupportArticleLite = {
  id: string;
  title: string;
  body: string;
  category: string;
  lang?: string;
};
export type SupportAnswer = {
  escalate: boolean;
  reason: string | null;
  confidence: number;
  sources: { id: string; title: string; score: number }[];
  reply: string;
};
const SYN: Record<string, string[]> = {
  fees: ["fee", "payment", "pay", "tuition", "invoice"],
  exam: ["exams", "examination", "test", "assessment"],
  password: ["login", "signin", "reset", "locked"],
  certificate: ["certification", "transcript", "award"],
  timetable: ["schedule", "calendar", "class times"],
  register: ["registration", "enrol", "enroll", "enrolment"],
  result: ["results", "grade", "grades", "marks"],
};
export const expandQuery = (q: string): string => {
  const l = q.toLowerCase();
  const extra = Object.entries(SYN)
    .filter(([k, v]) => l.includes(k) || v.some((x) => l.includes(x)))
    .flatMap(([k, v]) => [k, ...v]);
  return `${q} ${extra.join(" ")}`.trim();
};
export function faqSearch(articles: SupportArticleLite[], query: string, limit = 5) {
  return bm25Search(
    articles.map((a) => ({ id: a.id, type: a.category, title: a.title, text: a.body })),
    expandQuery(query),
    { fuzzy: true, limit },
  );
}
export function supportAnswer(
  articles: SupportArticleLite[],
  question: string,
  opts: { minScore?: number; lang?: string } = {},
): SupportAnswer {
  if (SENSITIVE_SUPPORT.test(question))
    return {
      escalate: true,
      reason: "This needs a person, not an automated answer.",
      confidence: 0,
      sources: [],
      reply:
        "Thank you for telling us. A member of staff will follow up with you directly. If you are in danger now, please contact the emergency services or your counsellor.",
    };
  const hits = faqSearch(
    articles.filter((a) => !opts.lang || !a.lang || a.lang === opts.lang),
    question,
    3,
  );
  const top = hits[0];
  const min = opts.minScore ?? 2.5;
  if (!top || top.score < min)
    return {
      escalate: true,
      reason: "No support article matches closely enough.",
      confidence: top ? Math.min(0.4, top.score / (min * 2)) : 0,
      sources: hits.map((h) => ({ id: h.id, title: h.title, score: h.score })),
      reply:
        "I could not find an answer in our help articles. I have passed your question to the support desk and someone will reply.",
    };
  const conf = Math.min(0.95, 0.4 + top.score / 12);
  return {
    escalate: false,
    reason: null,
    confidence: r3(conf),
    sources: hits.map((h) => ({ id: h.id, title: h.title, score: h.score })),
    reply: `${top.snippet}\n\nFull article: "${top.title}". If this does not answer your question, reply and the support desk will help.`,
  };
}
export const supportPrompt = (question: string, articles: { title: string; body: string }[]) => ({
  system:
    "Answer the student's question using only the help articles. If they do not answer it, say so and offer to pass it to the support desk. Be brief, polite and concrete. Do not invent fees, dates or rules.",
  prompt: `Question: ${question}\n\nArticles:\n${articles.map((a, i) => `[${i + 1}] ${a.title}\n${a.body.slice(0, 1800)}`).join("\n\n")}`,
});
/** An AI reply to a support question may not add numbers or money amounts that the articles do not contain. */
export function checkSupportReply(reply: string, articles: string[]): string | null {
  const allowed = new Set(numbersIn(articles.join(" ")));
  const extra = numbersIn(reply).filter((n) => !allowed.has(n));
  return extra.length
    ? `The reply states figures that are not in the help articles (${extra.slice(0, 4).join(", ")}).`
    : null;
}

/* ---------- AI043 question-bank classification ---------- */
export function classifyQuestion(
  q: QItem & { topic?: string | null },
  vocab: string[] = [],
): { bloom: string; difficulty: string; topic: string | null; confidence: number } {
  const b =
    bloomOf(
      q.prompt.replace(
        /^(?:\w+\s+){0,2}(?=(?:define|list|name|state|explain|describe|calculate|apply|analy[sz]e|evaluate|design|compare|justify)\b)/i,
        "",
      ),
    ) ??
    (/\b(calculate|how many|how much)\b/i.test(q.prompt)
      ? "apply"
      : /\bwhy\b/i.test(q.prompt)
        ? "understand"
        : /\bwhat is\b|\bwhich\b|\bwho\b/i.test(q.prompt)
          ? "remember"
          : "understand");
  const lvl = BLOOM_ORDER.indexOf(b as never);
  const len = wordCount(q.prompt);
  const marks = q.marks ?? 1;
  const score =
    lvl * 1.1 +
    (len > 40 ? 1 : len > 20 ? 0.5 : 0) +
    (marks >= 5 ? 1.5 : marks >= 3 ? 0.8 : 0) +
    (q.type === "essay" ? 1 : 0);
  const difficulty = score >= 4 ? "hard" : score >= 2 ? "medium" : "easy";
  const tag = q.topic || suggestTags(q.prompt, vocab, 1)[0]?.tag || null;
  const sure = (bloomOf(q.prompt) ? 0.5 : 0.2) + (tag ? 0.2 : 0) + (q.marks ? 0.1 : 0) + 0.1;
  return { bloom: b, difficulty, topic: tag, confidence: r3(Math.min(0.95, sure)) };
}

/* ---------- AI044 examination blueprinting ---------- */
export type BankCount = { outcomeId: string; bloom: string; difficulty: string; available: number };
/** Splits `n` over weights by the largest-remainder method so the parts add up exactly. */
export function allocate(n: number, weights: number[]): number[] {
  const tot = weights.reduce((s, w) => s + w, 0);
  if (!tot || n <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (w / tot) * n);
  const base = raw.map(Math.floor);
  let rem = n - base.reduce((s, x) => s + x, 0);
  const order = raw
    .map((x, i) => ({ i, f: x - Math.floor(x) }))
    .sort((a, b) => b.f - a.f || a.i - b.i);
  for (const o of order) {
    if (rem <= 0) break;
    base[o.i]++;
    rem--;
  }
  return base;
}
export type BlueprintIn = {
  totalQuestions: number;
  totalMarks: number;
  outcomes: { outcomeId: string; code: string; weight: number }[];
  bloomMix: Record<string, number>;
  difficultyMix: Record<string, number>;
  bank: BankCount[];
};
export type BlueprintOut = {
  cells: { outcomeId: string; code: string; bloom: string; count: number }[];
  byBloom: Record<string, number>;
  byDifficulty: Record<string, number>;
  marksPerQuestion: number;
  shortages: { outcomeId: string; bloom: string; need: number; have: number }[];
  ok: boolean;
};
export function buildBlueprint(i: BlueprintIn): BlueprintOut {
  const perOutcome = allocate(
    i.totalQuestions,
    i.outcomes.map((o) => o.weight),
  );
  const blooms = Object.keys(i.bloomMix);
  const cells: BlueprintOut["cells"] = [];
  const shortages: BlueprintOut["shortages"] = [];
  i.outcomes.forEach((o, idx) => {
    const parts = allocate(
      perOutcome[idx],
      blooms.map((b) => i.bloomMix[b]),
    );
    blooms.forEach((b, k) => {
      if (!parts[k]) return;
      const have = i.bank
        .filter((x) => x.outcomeId === o.outcomeId && x.bloom === b)
        .reduce((s, x) => s + x.available, 0);
      cells.push({ outcomeId: o.outcomeId, code: o.code, bloom: b, count: parts[k] });
      if (have < parts[k])
        shortages.push({ outcomeId: o.outcomeId, bloom: b, need: parts[k], have });
    });
  });
  const byBloom: Record<string, number> = {};
  for (const c of cells) byBloom[c.bloom] = (byBloom[c.bloom] ?? 0) + c.count;
  const dk = Object.keys(i.difficultyMix);
  const dp = allocate(
    i.totalQuestions,
    dk.map((k) => i.difficultyMix[k]),
  );
  const byDifficulty = Object.fromEntries(dk.map((k, n) => [k, dp[n]]));
  return {
    cells,
    byBloom,
    byDifficulty,
    marksPerQuestion: i.totalQuestions ? r1(i.totalMarks / i.totalQuestions) : 0,
    shortages,
    ok: !shortages.length && cells.reduce((s, c) => s + c.count, 0) === i.totalQuestions,
  };
}
export function blueprintProblem(
  i: Pick<BlueprintIn, "totalQuestions" | "totalMarks" | "outcomes" | "bloomMix" | "difficultyMix">,
): string | null {
  if (!Number.isInteger(i.totalQuestions) || i.totalQuestions < 1 || i.totalQuestions > 200)
    return "Questions must be between 1 and 200.";
  if (!(i.totalMarks > 0)) return "Total marks must be above zero.";
  if (!i.outcomes.length) return "Choose at least one learning outcome.";
  for (const k of Object.keys(i.bloomMix))
    if (!(BLOOM_ORDER as readonly string[]).includes(k)) return `Unknown Bloom level "${k}".`;
  for (const k of Object.keys(i.difficultyMix))
    if (!["easy", "medium", "hard"].includes(k)) return `Unknown difficulty "${k}".`;
  if (!Object.values(i.bloomMix).some((v) => v > 0)) return "Give the Bloom mix some weight.";
  if (!Object.values(i.difficultyMix).some((v) => v > 0))
    return "Give the difficulty mix some weight.";
  return null;
}

/* ---------- AI045 learning-analytics explanations ---------- */
export type MetricPoint = { label: string; value: number };
export type MetricIn = {
  name: string;
  unit: string;
  series: MetricPoint[];
  cohortAvg?: number | null;
  higherIsBetter?: boolean;
};
export function explainMetric(m: MetricIn): {
  sentences: string[];
  trend: string;
  outliers: string[];
  facts: string[];
} {
  const v = m.series.map((p) => p.value);
  const hi = m.higherIsBetter !== false;
  const sentences: string[] = [],
    facts: string[] = [];
  if (!v.length)
    return {
      sentences: [`There is no ${m.name} data yet.`],
      trend: "unknown",
      outliers: [],
      facts,
    };
  const last = m.series[m.series.length - 1];
  const avg = r1(mean(v));
  facts.push(`latest ${m.name}: ${r1(last.value)}${m.unit}`, `average ${m.name}: ${avg}${m.unit}`);
  sentences.push(
    `The latest ${m.name} (${last.label}) is ${r1(last.value)}${m.unit}; the average over ${v.length} period(s) is ${avg}${m.unit}.`,
  );
  const t = trendOf2(v);
  if (t !== "unknown")
    sentences.push(
      `The trend is ${t}${t === "steady" ? "" : hi === (t === "improving") ? ", which is good news" : ", which needs attention"}.`,
    );
  if (m.cohortAvg != null) {
    const d = r1(last.value - m.cohortAvg);
    facts.push(`cohort average: ${r1(m.cohortAvg)}${m.unit}`);
    sentences.push(
      d === 0
        ? "This matches the cohort average."
        : `This is ${Math.abs(d)}${m.unit} ${d > 0 ? "above" : "below"} the cohort average of ${r1(m.cohortAvg)}${m.unit}.`,
    );
  }
  const sd = Math.sqrt(variance(v));
  const outliers =
    sd > 0 && v.length >= 4
      ? m.series
          .filter((p) => Math.abs(p.value - mean(v)) > 2 * sd)
          .map((p) => `${p.label}: ${r1(p.value)}${m.unit}`)
      : [];
  if (outliers.length) sentences.push(`Unusual value(s): ${outliers.join("; ")}.`);
  return { sentences, trend: t, outliers, facts };
}
const trendOf2 = (xs: number[]): "improving" | "steady" | "declining" | "unknown" => {
  if (xs.length < 3) return "unknown";
  const n = xs.length;
  const mx = (n - 1) / 2,
    my = mean(xs);
  let num = 0,
    den = 0;
  xs.forEach((y, i) => {
    num += (i - mx) * (y - my);
    den += (i - mx) ** 2;
  });
  const slope = num / den;
  const rel = Math.abs(my) > 0 ? slope / Math.abs(my) : slope;
  return rel > 0.03 ? "improving" : rel < -0.03 ? "declining" : "steady";
};

/* ---------- AI088 fairness evaluation ---------- */
export type GroupOutcome = { group: string; n: number; passed: number; scores?: number[] };
export type FairnessResult = {
  groups: {
    group: string;
    n: number;
    passRate: number;
    meanScore: number | null;
    ratioToBest: number;
  }[];
  suppressed: string[];
  fourFifths: { ok: boolean; worst: string | null; ratio: number | null };
  chiSquare: { stat: number; df: number; p: number } | null;
  maxGapPoints: number;
  effectSizeH: number | null;
  verdict: "no_concern" | "review" | "concern" | "insufficient_data";
  notes: string[];
};
function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  const gln = lgamma(a);
  if (x < a + 1) {
    let ap = a,
      sum = 1 / a,
      del = sum;
    for (let n = 0; n < 200; n++) {
      ap++;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - gln);
  }
  let b = x + 1 - a,
    c = 1e30,
    d = 1 / b,
    h = d;
  for (let i = 1; i < 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - gln) * h;
}
function lgamma(z: number): number {
  const c = [
    76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155,
    0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let y = z,
    tmp = z + 5.5;
  tmp -= (z + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const cj of c) ser += cj / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / z);
}
export const chiSquareP = (stat: number, df: number) =>
  df < 1 ? 1 : Math.max(0, Math.min(1, 1 - gammaP(df / 2, stat / 2)));
export function fairnessEvaluation(
  rows: GroupOutcome[],
  opts: { minGroup?: number } = {},
): FairnessResult {
  const min = opts.minGroup ?? 10;
  const notes: string[] = [];
  const ok = rows.filter((r) => r.n >= min),
    small = rows.filter((r) => r.n < min).map((r) => r.group);
  if (small.length)
    notes.push(
      `Groups smaller than ${min} are not shown, to protect privacy: ${small.length} group(s).`,
    );
  if (ok.length < 2)
    return {
      groups: [],
      suppressed: small,
      fourFifths: { ok: true, worst: null, ratio: null },
      chiSquare: null,
      maxGapPoints: 0,
      effectSizeH: null,
      verdict: "insufficient_data",
      notes: [...notes, "At least two groups of sufficient size are needed to compare."],
    };
  const rates = ok.map((r) => ({ ...r, rate: r.passed / r.n }));
  const best = Math.max(...rates.map((r) => r.rate));
  const groups = rates
    .map((r) => ({
      group: r.group,
      n: r.n,
      passRate: r1(r.rate * 100),
      meanScore: r.scores?.length ? r1(mean(r.scores)) : null,
      ratioToBest: best ? r3(r.rate / best) : 1,
    }))
    .sort((a, b) => a.ratioToBest - b.ratioToBest);
  const worst = groups[0];
  const fourFifths = { ok: worst.ratioToBest >= 0.8, worst: worst.group, ratio: worst.ratioToBest };
  const totP = rates.reduce((s, r) => s + r.passed, 0),
    totN = rates.reduce((s, r) => s + r.n, 0),
    pAll = totP / totN;
  let chi: FairnessResult["chiSquare"] = null;
  if (pAll > 0 && pAll < 1) {
    let stat = 0;
    for (const r of rates) {
      const ep = r.n * pAll,
        ef = r.n * (1 - pAll);
      stat += (r.passed - ep) ** 2 / ep + (r.n - r.passed - ef) ** 2 / ef;
    }
    const df = rates.length - 1;
    chi = { stat: r3(stat), df, p: r3(chiSquareP(stat, df)) };
  }
  const lo = Math.min(...rates.map((r) => r.rate));
  const gap = r1((best - lo) * 100);
  const h = r3(Math.abs(2 * Math.asin(Math.sqrt(best)) - 2 * Math.asin(Math.sqrt(lo))));
  let verdict: FairnessResult["verdict"] = "no_concern";
  if (!fourFifths.ok && chi && chi.p < 0.05) verdict = "concern";
  else if (!fourFifths.ok || (chi && chi.p < 0.05 && h >= 0.2)) verdict = "review";
  if (verdict !== "no_concern")
    notes.push(
      "A difference in outcomes is a reason to look closer; it does not by itself show unfair treatment.",
    );
  return {
    groups,
    suppressed: small,
    fourFifths,
    chiSquare: chi,
    maxGapPoints: gap,
    effectSizeH: h,
    verdict,
    notes,
  };
}

/* ---------- AI089 alternative explanations ---------- */
export const EXPLAIN_STYLES = [
  "plain_language",
  "analogy",
  "step_by_step",
  "worked_example",
  "visual_description",
  "compare_and_contrast",
  "formal",
] as const;
export const STYLE_INSTRUCTIONS: Record<string, string> = {
  plain_language: "Use short sentences and everyday words, as if to someone new to the subject.",
  analogy:
    "Explain with one everyday analogy from Kenyan daily life, then say where the analogy stops working.",
  step_by_step: "Break it into numbered steps, one idea per step.",
  worked_example: "Show one small worked example with real numbers, then state the rule it shows.",
  visual_description:
    "Describe a simple diagram a learner could draw, part by part, so it works for a screen reader too.",
  compare_and_contrast:
    "Explain by contrasting it with the idea learners most often confuse it with.",
  formal: "Give a precise, textbook-style definition followed by its conditions.",
};
export function nextStyle(used: string[], preferred: string[] = []): string | null {
  const left = EXPLAIN_STYLES.filter((s) => !used.includes(s));
  return left.find((s) => preferred.includes(s)) ?? left[0] ?? null;
}
export const altExplainPrompt = (
  topic: string,
  style: string,
  previous: string[],
  sources: { title: string; text: string }[],
) => ({
  system: `Explain the topic again in a new way for a student who did not understand the first explanation. ${STYLE_INSTRUCTIONS[style] ?? ""} Use only the sources for facts. Under 180 words.`,
  prompt: `Topic: ${topic}\nAlready tried (do not repeat):\n${previous.map((p) => `- ${p.slice(0, 200)}`).join("\n") || "- (nothing yet)"}\nSources:\n${sources.map((s, i) => `[${i + 1}] ${s.title}\n${s.text.slice(0, 2500)}`).join("\n\n")}`,
});
export function checkAlternative(
  text: string,
  previous: string[],
  sourceText: string,
): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  if (wordCount(text) < 25) problems.push("The explanation is too short to help.");
  if (previous.some((p) => textSimilarity(p, text) > 0.5))
    problems.push("This is too close to an earlier explanation.");
  const extra = numbersIn(text).filter(
    (n) => !numbersIn(sourceText).includes(n) && !numbersIn(text.slice(0, 0)).includes(n),
  );
  if (extra.length > 6)
    problems.push("The explanation uses many figures that are not in the course material.");
  return { ok: !problems.length, problems };
}

/* ---------- AI095 / AI096 approval rules ---------- */
export const APPROVAL_STATES = ["draft", "approved", "rejected", "withdrawn"] as const;
export const PLAN_TYPES = [
  "learning_plan",
  "study_plan",
  "adaptive_plan",
  "progress_summary",
  "revision_summary",
  "flashcards",
  "glossary",
  "notes",
  "worked_example",
  "comparison",
  "translation",
  "lesson_draft",
  "outcome_mapping",
] as const;
export const ASSESSMENT_TYPES = [
  "question",
  "question_set",
  "distractors",
  "rubric",
  "blueprint",
  "quiz",
  "classification",
] as const;
export const approvalTransition = (from: string, to: string): string | null =>
  from === "draft" && (to === "approved" || to === "rejected" || to === "withdrawn")
    ? null
    : `A ${from} item cannot become ${to}.`;
export function reviewProblem(i: {
  reviewerId: string;
  requestedById: string;
  to: string;
  note?: string | null;
  fourEyes: boolean;
  contentType: string;
}): string | null {
  if (i.fourEyes && i.reviewerId === i.requestedById && i.to === "approved")
    return "The person who asked for the draft cannot approve it; another reviewer must.";
  if (i.to === "rejected" && (!i.note || i.note.trim().length < 5))
    return "Say why it is rejected (at least 5 characters) so the drafter can fix it.";
  return null;
}
/** Hard checks on a draft before anyone may approve it. Returns the problems that block approval. */
export function approvable(contentType: string, draft: unknown): string[] {
  const d = (draft && typeof draft === "object" ? draft : {}) as Record<string, any>;
  const p: string[] = [];
  const text = JSON.stringify(draft ?? "");
  if (text.length < 10) p.push("The draft is empty.");
  if (/\b(TODO|lorem ipsum|as an ai language model)\b/i.test(text))
    p.push("The draft contains placeholder or model boilerplate text.");
  if (contentType === "question" || contentType === "question_set") {
    const qs: any[] = Array.isArray(d.questions) ? d.questions : [d];
    qs.forEach((q, i) => {
      for (const f of questionQuality({
        type: q.type ?? "mcq",
        prompt: String(q.prompt ?? ""),
        options: q.options,
        correct: q.correctAnswer ?? q.correct,
        marks: q.marks,
      }))
        if (f.severity === "error") p.push(`Question ${i + 1}: ${f.detail}`);
    });
  }
  if (contentType === "rubric") {
    const c = Array.isArray(d.criteria) ? d.criteria : [];
    if (!c.length) p.push("A rubric needs criteria.");
    if (c.some((x: any) => !(Number(x.maxMarks) > 0)))
      p.push("Every criterion needs marks above zero.");
  }
  if (contentType === "blueprint" && d.ok === false)
    p.push("The blueprint has shortages in the question bank.");
  if (contentType === "learning_plan" || contentType === "study_plan") {
    const items = Array.isArray(d.items) ? d.items : [];
    if (!items.length) p.push("A plan needs at least one item.");
  }
  if (contentType === "flashcards" && !(Array.isArray(d.cards) && d.cards.length))
    p.push("There are no cards.");
  if (contentType === "glossary" && !(Array.isArray(d.entries) && d.entries.length))
    p.push("There are no glossary entries.");
  return p;
}
export const isAssessmentType = (t: string) => (ASSESSMENT_TYPES as readonly string[]).includes(t);
export const isPlanType = (t: string) => (PLAN_TYPES as readonly string[]).includes(t);

/* ---------- AI098 multilingual support ---------- */
export function chooseReplyLanguage(i: {
  pref?: string | null;
  detected?: { lang: string; confidence: number } | null;
  supported?: readonly string[];
}): { lang: string; why: string } {
  const sup = i.supported ?? ["en", "sw", "fr", "es", "pt", "de"];
  if (i.pref && sup.includes(i.pref)) return { lang: i.pref, why: "your saved language" };
  if (i.detected && i.detected.confidence >= 0.5 && sup.includes(i.detected.lang))
    return { lang: i.detected.lang, why: "the language you wrote in" };
  return { lang: "en", why: "English is the default" };
}
export const HIGH_STAKES =
  /\b(fee|refund|discipline|expel|appeal|visa|medical|legal|contract|exam result|certificate|deadline)\b/i;
export const multilingualNotice = (lang: string, machine: boolean, highStakes: boolean) =>
  lang === "en"
    ? null
    : `${machine ? `This answer was translated by a machine into ${LANG_NAMES[lang] ?? lang}. ` : ""}${highStakes ? "For fees, appeals, results and other official matters, please confirm with the college office; the English text is the official version." : "The English text is the official version."}`;
export const multilingualProblem = (lang: string): string | null =>
  isSupportedLang(lang)
    ? null
    : `Supported languages: ${Object.entries(LANG_NAMES)
        .map(([k, v]) => `${k} (${v})`)
        .join(", ")}.`;
export { extractJson as parseJsonLoose, asStr as str };
