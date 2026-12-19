// A46 AI — pure rules shared by every AI generator: reading model output as JSON, text tools (tokens, BM25, similarity, language), and the prompts, parsers and validators for flashcards, summaries, glossary, comparisons, worked examples, simplification, translation, transcripts, captions, notes, lesson drafts, outcome mapping, distractors and rubrics. No Prisma here so tests can import it.
import { readingGrade, splitLongSentences } from "./a45-aitrust-rules.js";

export type Parsed<T> =
  | { ok: true; value: T; warnings: string[] }
  | { ok: false; problems: string[] };
const good = <T>(value: T, warnings: string[] = []): Parsed<T> => ({ ok: true, value, warnings });
const bad = <T>(...problems: string[]): Parsed<T> => ({ ok: false, problems });

/* ---------- reading model output ---------- */
/** Finds the first JSON value in a model answer: plain, fenced in ``` or surrounded by chatter. Returns null if none parses. */
export function extractJson(text: string): unknown | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  const tries: string[] = [t];
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) tries.unshift(fence[1].trim());
  for (const open of ["[", "{"]) {
    const s = t.indexOf(open);
    const e = t.lastIndexOf(open === "[" ? "]" : "}");
    if (s >= 0 && e > s) tries.push(t.slice(s, e + 1));
  }
  for (const c of tries) {
    try {
      return JSON.parse(c);
    } catch {
      /* next */
    }
  }
  return null;
}
export const asStr = (v: unknown, max = 2000): string =>
  typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "";
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
export const wordCount = (s: string) => (s.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length;

/* ---------- text tools ---------- */
export const STOP = new Set(
  "a an the and or but if then of to in on at by for from with as is are was were be been being it its this that these those he she they we you i not no do does did can could should would will may might must have has had than so such into over under about between within without per via also very more most less each any all some one two three".split(
    " ",
  ),
);
export const STOP_SW = new Set(
  "na ya wa kwa ni za la katika kuwa hii huu hizi hao yake wake yao kama au lakini pia sana kila hapo huko ndani juu chini kwamba ili baada kabla".split(
    " ",
  ),
);
export const tokens = (s: string, keepStop = false): string[] =>
  (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .match(/[a-z0-9]+/g) ?? []
  ).filter((w) => w.length > 1 && (keepStop || (!STOP.has(w) && !STOP_SW.has(w))));
export const stem = (w: string): string =>
  w.length > 4 ? w.replace(/(ing|edly|ed|ies|es|s|ly)$/, (m) => (m === "ies" ? "y" : "")) : w;
export const stems = (s: string) => tokens(s).map(stem);
export function termFreq(words: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const w of words) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
}
export function topKeywords(text: string, n = 8): { term: string; count: number }[] {
  const tf = termFreq(stems(text));
  return [...tf.entries()]
    .filter(([w]) => w.length > 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([term, count]) => ({ term, count }));
}
export const jaccard = (a: Set<string>, b: Set<string>): number => {
  if (!a.size && !b.size) return 1;
  let i = 0;
  for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i);
};
export const shingles = (s: string, k = 3): Set<string> => {
  const w = tokens(s, true);
  if (w.length < k) return new Set(w.length ? [w.join(" ")] : []);
  const out = new Set<string>();
  for (let i = 0; i <= w.length - k; i++) out.add(w.slice(i, i + k).join(" "));
  return out;
};
export const containment = (a: Set<string>, b: Set<string>): number => {
  if (!a.size) return 0;
  let i = 0;
  for (const x of a) if (b.has(x)) i++;
  return i / a.size;
};
export const textSimilarity = (a: string, b: string): number => jaccard(shingles(a), shingles(b));
export function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0,
    na = 0,
    nb = 0;
  for (const [k, v] of a) {
    na += v * v;
    const w = b.get(k);
    if (w) dot += v * w;
  }
  for (const v of b.values()) nb += v * v;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
export const levenshtein = (a: string, b: string): number => {
  if (a === b) return 0;
  const m = a.length,
    n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
};

export type Doc = { id: string; type: string; title: string; text: string };
export type Hit = { id: string; type: string; title: string; score: number; snippet: string };
/** BM25 over a small corpus (a course's lessons and notes). Title words count triple. Typo-tolerant for words of 5+ letters when `fuzzy`. */
export function bm25Search(
  docs: Doc[],
  query: string,
  opts: { limit?: number; fuzzy?: boolean; k1?: number; b?: number } = {},
): Hit[] {
  const q = stems(query);
  if (!q.length || !docs.length) return [];
  const k1 = opts.k1 ?? 1.4,
    b = opts.b ?? 0.75;
  const tfs = docs.map((d) =>
    termFreq([...stems(d.title), ...stems(d.title), ...stems(d.title), ...stems(d.text)]),
  );
  const lens = tfs.map((m) => [...m.values()].reduce((s, v) => s + v, 0));
  const avg = lens.reduce((s, v) => s + v, 0) / docs.length || 1;
  const vocab = new Set(tfs.flatMap((m) => [...m.keys()]));
  const expand = (w: string): string[] => {
    if (vocab.has(w)) return [w];
    if (!opts.fuzzy || w.length < 5) return [];
    return [...vocab].filter((v) => Math.abs(v.length - w.length) <= 1 && levenshtein(v, w) <= 1);
  };
  const terms = q.map((w) => ({ w, alts: expand(w) }));
  const N = docs.length;
  const df = (t: string) => tfs.reduce((n, m) => n + (m.has(t) ? 1 : 0), 0);
  const out: Hit[] = docs
    .map((d, i) => {
      let s = 0;
      for (const t of terms)
        for (const a of t.alts) {
          const f = tfs[i].get(a) ?? 0;
          if (!f) continue;
          const n = df(a);
          const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
          s +=
            ((idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * lens[i]) / avg))) *
            (a === t.w ? 1 : 0.7);
        }
      return {
        id: d.id,
        type: d.type,
        title: d.title,
        score: Math.round(s * 1000) / 1000,
        snippet: snippetFor(d.text, q),
      };
    })
    .filter((h) => h.score > 0)
    .sort((x, y) => y.score - x.score || x.title.localeCompare(y.title));
  return out.slice(0, opts.limit ?? 10);
}
export function snippetFor(text: string, qStems: string[], width = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const lower = clean.toLowerCase();
  let at = -1;
  for (const w of qStems) {
    const i = lower.indexOf(w);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  const s = Math.max(0, (at < 0 ? 0 : at) - 40);
  const e = Math.min(clean.length, s + width);
  return (s > 0 ? "…" : "") + clean.slice(s, e) + (e < clean.length ? "…" : "");
}

/* ---------- language ---------- */
export const LANGS = ["en", "sw", "fr", "es", "pt", "de"] as const;
export const LANG_NAMES: Record<string, string> = {
  en: "English",
  sw: "Kiswahili",
  fr: "French",
  es: "Spanish",
  pt: "Portuguese",
  de: "German",
};
const LANG_WORDS: Record<string, string[]> = {
  en: "the and of to in is that for with as are this on be by it from at or an not have can will your you".split(
    " ",
  ),
  sw: "na ya wa kwa ni za katika kuwa hii huu hizi yake wake kama au lakini pia sana kila ndani juu kwamba ili baada kabla mimi wewe sisi nini gani wapi lini".split(
    " ",
  ),
  fr: "le la les des est une un et en du de que pour dans qui sur pas avec vous nous sont ce cette au aux par plus".split(
    " ",
  ),
  es: "el la los las es una un y en de que para con por del se no su al lo como más pero sus este esta son".split(
    " ",
  ),
  pt: "o a os as é uma um e em de que para com por do da dos das não se seu sua ao como mais mas este esta são".split(
    " ",
  ),
  de: "der die das und ist ein eine in zu den von mit nicht für auf dem sich des auch es sind wird wir sie".split(
    " ",
  ),
};
export function detectLanguage(text: string): { lang: string; confidence: number } {
  const w = text.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  if (w.length < 3) return { lang: "en", confidence: 0 };
  const scores = Object.entries(LANG_WORDS)
    .map(([lang, list]) => {
      const set = new Set(list);
      return { lang, hits: w.filter((x) => set.has(x)).length };
    })
    .sort((a, b) => b.hits - a.hits);
  const total = scores.reduce((s, x) => s + x.hits, 0);
  if (!total) return { lang: "en", confidence: 0 };
  return { lang: scores[0].lang, confidence: Math.round((scores[0].hits / total) * 100) / 100 };
}
export const isSupportedLang = (l: string) => (LANGS as readonly string[]).includes(l);
export const numbersIn = (s: string): string[] =>
  (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", ".")).sort();
export const sameNumbers = (a: string, b: string) =>
  JSON.stringify(numbersIn(a)) === JSON.stringify(numbersIn(b));

/* ---------- common wrapper for a generator's prompt ---------- */
export type SourceText = { n: number; title: string; text: string };
export const sourceBlock = (sources: SourceText[], maxChars = 12_000): string => {
  let used = 0;
  const out: string[] = [];
  for (const s of sources) {
    const room = maxChars - used;
    if (room < 200) break;
    const t = s.text.slice(0, room);
    used += t.length;
    out.push(`[${s.n}] ${s.title}\n${t}`);
  }
  return out.join("\n\n");
};
export const JSON_ONLY = " Answer with one JSON value only, no commentary.";
/** The share of a text's content words that also appear in the sources: a cheap grounding score between 0 and 1. */
export function groundedRatio(text: string, sources: string): number {
  const have = new Set(stems(sources));
  const w = stems(text);
  if (!w.length) return 0;
  return w.filter((x) => have.has(x)).length / w.length;
}

/* ---------- AI008 flashcards ---------- */
export type Flashcard = { front: string; back: string; topic?: string };
export const flashcardPrompt = (sources: SourceText[], count: number, topic?: string) => ({
  system: `You write study flashcards for a vocational college. Use only the numbered sources. Each card tests one fact or idea. Return [{"front":"question or term","back":"answer","topic":"short topic"}] with ${count} cards.${JSON_ONLY}`,
  prompt: `${topic ? `Topic: ${topic}\n` : ""}Sources:\n${sourceBlock(sources)}`,
});
export function parseFlashcards(text: string, max = 30, sources = ""): Parsed<Flashcard[]> {
  const j = extractJson(text);
  const raw = asList(Array.isArray(j) ? j : (obj(j).cards ?? obj(j).flashcards));
  if (!raw.length) return bad("The answer did not contain a list of flashcards.");
  const problems: string[] = [],
    warnings: string[] = [],
    seen = new Set<string>(),
    out: Flashcard[] = [];
  raw.slice(0, max).forEach((c, i) => {
    const o = obj(c);
    const front = asStr(o.front ?? o.question ?? o.term, 300),
      back = asStr(o.back ?? o.answer ?? o.definition, 600),
      topic = asStr(o.topic, 60);
    if (front.length < 3 || !back) {
      problems.push(`Card ${i + 1} is missing its front or back.`);
      return;
    }
    if (front.toLowerCase() === back.toLowerCase()) {
      problems.push(`Card ${i + 1} has the same text on both sides.`);
      return;
    }
    const key = front.toLowerCase().replace(/\W+/g, " ").trim();
    if (seen.has(key)) {
      warnings.push(`Card ${i + 1} repeats an earlier front; dropped.`);
      return;
    }
    seen.add(key);
    if (sources && groundedRatio(back, sources) < 0.3)
      warnings.push(`Card ${i + 1} answer is poorly supported by the sources.`);
    out.push({ front, back, ...(topic ? { topic } : {}) });
  });
  if (!out.length)
    return { ok: false, problems: problems.length ? problems : ["No usable flashcards."] };
  return good(out, [...warnings, ...problems]);
}

/* ---------- AI009 revision summaries ---------- */
export type RevisionSummary = {
  title: string;
  bullets: string[];
  keyTerms: string[];
  readMinutes: number;
};
export const summaryPrompt = (sources: SourceText[], bullets: number) => ({
  system: `You write revision summaries for students. Use only the numbered sources; never add facts. Return {"title":"...","bullets":["..."],"keyTerms":["..."]} with about ${bullets} bullets, each under 35 words.${JSON_ONLY}`,
  prompt: `Sources:\n${sourceBlock(sources)}`,
});
export function parseSummary(text: string, sources = ""): Parsed<RevisionSummary> {
  const o = obj(extractJson(text));
  const bullets = asList(o.bullets ?? o.points)
    .map((b) => asStr(b, 400))
    .filter(Boolean);
  if (bullets.length < 3) return bad("A revision summary needs at least 3 points.");
  const long = bullets.filter((b) => wordCount(b) > 45).length;
  const warnings: string[] = [];
  if (long) warnings.push(`${long} point(s) are longer than 45 words.`);
  if (sources) {
    const weak = bullets.filter((b) => groundedRatio(b, sources) < 0.35).length;
    if (weak)
      warnings.push(`${weak} point(s) are poorly supported by the sources and need a check.`);
  }
  const keyTerms = asList(o.keyTerms ?? o.terms)
    .map((t) => asStr(t, 60))
    .filter(Boolean)
    .slice(0, 15);
  const words = bullets.reduce((s, b) => s + wordCount(b), 0);
  return good(
    {
      title: asStr(o.title, 140) || "Revision summary",
      bullets: bullets.slice(0, 15),
      keyTerms,
      readMinutes: Math.max(1, Math.round(words / 200)),
    },
    warnings,
  );
}

/* ---------- AI011 glossary ---------- */
export type GlossaryEntry = { term: string; definition: string; example?: string };
export const glossaryPrompt = (terms: string[], sources: SourceText[]) => ({
  system: `You explain course terms for students in plain language. Use only the sources. Return [{"term":"...","definition":"one or two sentences","example":"short example"}] for exactly these terms: ${terms.join(", ")}.${JSON_ONLY}`,
  prompt: `Sources:\n${sourceBlock(sources, 9000)}`,
});
export function parseGlossary(text: string, wanted: string[] = []): Parsed<GlossaryEntry[]> {
  const j = extractJson(text);
  const raw = asList(Array.isArray(j) ? j : (obj(j).terms ?? obj(j).glossary));
  if (!raw.length) return bad("The answer did not contain glossary entries.");
  const out: GlossaryEntry[] = [],
    problems: string[] = [],
    warnings: string[] = [],
    seen = new Set<string>();
  for (const r of raw) {
    const o = obj(r);
    const term = asStr(o.term, 80),
      def = asStr(o.definition ?? o.meaning, 500),
      ex = asStr(o.example, 300);
    if (!term || !def) {
      problems.push("An entry had no term or definition.");
      continue;
    }
    const k = term.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    if (wordCount(def) < 4) {
      problems.push(`"${term}": the definition is too short to help.`);
      continue;
    }
    if (def.toLowerCase().startsWith(`${k} is`) && wordCount(def) < 8)
      warnings.push(`"${term}": the definition only repeats the term.`);
    out.push({ term, definition: def, ...(ex ? { example: ex } : {}) });
  }
  const missing = wanted.filter((w) => !seen.has(w.toLowerCase()));
  if (missing.length) warnings.push(`Not explained: ${missing.join(", ")}.`);
  return out.length ? good(out, [...warnings, ...problems]) : { ok: false, problems };
}
/** Candidate terms for a glossary: capitalised phrases, defined terms ("X is …") and frequent rare words. */
export function candidateTerms(text: string, max = 20): string[] {
  const found = new Map<string, number>();
  for (const m of text.matchAll(
    /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3})\b(?=\s+(?:is|are|means|refers)\b)/g,
  ))
    found.set(m[1], (found.get(m[1]) ?? 0) + 3);
  for (const m of text.matchAll(
    /\b([a-z]{3,}(?:\s[a-z]{3,})?)\s+(?:is defined as|refers to|means)\b/g,
  ))
    found.set(m[1], (found.get(m[1]) ?? 0) + 3);
  for (const { term, count } of topKeywords(text, 40))
    if (term.length >= 7 && count >= 2) found.set(term, (found.get(term) ?? 0) + count);
  return [...found.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([t]) => t);
}

/* ---------- AI012 concept comparison ---------- */
export type Comparison = {
  a: string;
  b: string;
  dimensions: { name: string; a: string; b: string }[];
  similarities: string[];
  summary: string;
};
export const comparisonPrompt = (a: string, b: string, sources: SourceText[]) => ({
  system: `You compare two concepts for students. Use only the sources. Return {"dimensions":[{"name":"...","a":"...","b":"..."}],"similarities":["..."],"summary":"..."} with 3 to 6 dimensions.${JSON_ONLY}`,
  prompt: `Compare "${a}" and "${b}".\nSources:\n${sourceBlock(sources, 9000)}`,
});
export function parseComparison(text: string, a: string, b: string): Parsed<Comparison> {
  const o = obj(extractJson(text));
  const dims = asList(o.dimensions ?? o.rows)
    .map((d) => ({
      name: asStr(obj(d).name ?? obj(d).dimension, 80),
      a: asStr(obj(d).a ?? obj(d).first, 400),
      b: asStr(obj(d).b ?? obj(d).second, 400),
    }))
    .filter((d) => d.name && d.a && d.b);
  if (dims.length < 3)
    return bad("A comparison needs at least 3 dimensions with both sides filled in.");
  const warnings: string[] = [];
  const same = dims.filter((d) => d.a.toLowerCase() === d.b.toLowerCase()).length;
  if (same) warnings.push(`${same} row(s) give the same answer for both concepts.`);
  return good(
    {
      a,
      b,
      dimensions: dims.slice(0, 8),
      similarities: asList(o.similarities)
        .map((s) => asStr(s, 300))
        .filter(Boolean)
        .slice(0, 6),
      summary: asStr(o.summary, 600),
    },
    warnings,
  );
}

/* ---------- AI013 worked examples ---------- */
export type WorkedExample = {
  problem: string;
  steps: { n: number; action: string; why: string }[];
  answer: string;
  check: string;
};
export const workedExamplePrompt = (topic: string, level: string, sources: SourceText[]) => ({
  system: `You write worked examples for a vocational college. Use only the sources for rules and formulas. Show every calculation. Return {"problem":"...","steps":[{"action":"...","why":"..."}],"answer":"...","check":"how to check the answer"}.${JSON_ONLY}`,
  prompt: `Topic: ${topic}\nLevel: ${level}\nSources:\n${sourceBlock(sources, 9000)}`,
});
const safeEval = (expr: string): number | null => {
  if (!/^[\d\s+\-*/().,x×÷%]+$/.test(expr)) return null;
  const e = expr.replace(/,/g, "").replace(/[x×]/g, "*").replace(/÷/g, "/");
  if (/[^\d\s+\-*/().]/.test(e)) return null;
  try {
    const v = Function(`"use strict";return (${e})`)();
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
};
/** Finds "a op b = c" statements in text and reports the ones whose arithmetic is wrong. */
export function arithmeticErrors(text: string): string[] {
  const errs: string[] = [];
  for (const m of text.matchAll(
    /((?:\d[\d,]*(?:\.\d+)?|\([^()]+\))(?:\s*[+\-*/x×÷]\s*(?:\d[\d,]*(?:\.\d+)?|\([^()]+\)))+)\s*=\s*(-?\d[\d,]*(?:\.\d+)?)/g,
  )) {
    const v = safeEval(m[1]);
    const want = Number(m[2].replace(/,/g, ""));
    if (v !== null && Math.abs(v - want) > Math.max(0.01, Math.abs(want) * 0.001))
      errs.push(`${m[1].trim()} = ${m[2]} is wrong (it is ${Math.round(v * 1e4) / 1e4}).`);
  }
  return errs;
}
export function parseWorkedExample(text: string): Parsed<WorkedExample> {
  const o = obj(extractJson(text));
  const problem = asStr(o.problem, 1200),
    answer = asStr(o.answer, 600);
  const steps = asList(o.steps)
    .map((s, i) => ({
      n: i + 1,
      action: asStr(typeof s === "string" ? s : obj(s).action, 600),
      why: asStr(typeof s === "string" ? "" : (obj(s).why ?? obj(s).explanation), 600),
    }))
    .filter((s) => s.action);
  const problems: string[] = [];
  if (!problem) problems.push("The example has no problem statement.");
  if (steps.length < 2) problems.push("A worked example needs at least 2 steps.");
  if (!answer) problems.push("The example has no final answer.");
  const errs = arithmeticErrors([problem, ...steps.map((s) => s.action), answer].join("\n"));
  problems.push(...errs);
  if (problems.length) return { ok: false, problems };
  return good(
    { problem, steps, answer, check: asStr(o.check, 600) },
    steps.some((s) => !s.why) ? ["Some steps do not say why."] : [],
  );
}

/* ---------- AI020 language simplification ---------- */
const PLAIN: [RegExp, string][] = [
  [/\butili[sz]e\b/gi, "use"],
  [/\bcommence\b/gi, "start"],
  [/\bterminate\b/gi, "end"],
  [/\bsubsequently\b/gi, "then"],
  [/\bin order to\b/gi, "to"],
  [/\bprior to\b/gi, "before"],
  [/\bfurthermore\b/gi, "also"],
  [/\bhowever\b/gi, "but"],
  [/\bapproximately\b/gi, "about"],
  [/\bnumerous\b/gi, "many"],
  [/\bdemonstrate\b/gi, "show"],
  [/\bassistance\b/gi, "help"],
  [/\bobtain\b/gi, "get"],
  [/\bpurchase\b/gi, "buy"],
  [/\bsufficient\b/gi, "enough"],
  [/\brequire\b/gi, "need"],
  [/\bindividuals\b/gi, "people"],
  [/\bendeavou?r\b/gi, "try"],
  [/\bnevertheless\b/gi, "still"],
  [/\bconsequently\b/gi, "so"],
];
export function simplifyByRules(
  text: string,
  maxWords = 20,
): { text: string; gradeBefore: number; gradeAfter: number } {
  let t = text;
  for (const [re, to] of PLAIN)
    t = t.replace(re, (m) =>
      m[0] === m[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to,
    );
  t = splitLongSentences(t, maxWords);
  return { text: t, gradeBefore: readingGrade(text), gradeAfter: readingGrade(t) };
}
export const simplifyPrompt = (text: string, grade: number) => ({
  system: `Rewrite the text at about grade ${grade} reading level. Keep every number, name, formula and technical term unchanged. Do not add or remove facts. Return only the rewritten text.`,
  prompt: text,
});
export function checkSimplified(
  original: string,
  simplified: string,
  targetGrade: number,
): Parsed<{ text: string; gradeBefore: number; gradeAfter: number }> {
  const s = simplified.trim();
  if (!s) return bad("The rewrite was empty.");
  const problems: string[] = [];
  if (!sameNumbers(original, s)) problems.push("The rewrite changed or dropped numbers.");
  const ratio = s.length / Math.max(1, original.length);
  if (ratio < 0.4) problems.push("The rewrite is much shorter and probably lost content.");
  if (ratio > 1.8) problems.push("The rewrite is much longer than the original.");
  const caps = (original.match(/\b[A-Z][a-z]{2,}\b/g) ?? []).filter(
    (w) => !/^(The|This|That|These|Those|When|Where|What|Which|There|They|Each|Every)$/.test(w),
  );
  const lost = [...new Set(caps)].filter((w) => !s.includes(w));
  if (lost.length > Math.max(1, caps.length * 0.3))
    problems.push(`Names were lost: ${lost.slice(0, 5).join(", ")}.`);
  if (problems.length) return { ok: false, problems };
  const gb = readingGrade(original),
    ga = readingGrade(s);
  return good(
    { text: s, gradeBefore: gb, gradeAfter: ga },
    ga > targetGrade + 2
      ? [`The rewrite is still at grade ${ga}, above the target of ${targetGrade}.`]
      : [],
  );
}

/* ---------- AI021 translation ---------- */
export const translatePrompt = (text: string, to: string, protect: string[]) => ({
  system: `Translate the text into ${LANG_NAMES[to] ?? to}. Keep numbers, formulas, code, URLs and these terms exactly as written: ${protect.join(", ") || "(none)"}. Keep the paragraph structure. Return only the translation.`,
  prompt: text,
});
export function checkTranslation(
  source: string,
  out: string,
  to: string,
  protect: string[] = [],
): Parsed<{ text: string; detected: string; confidence: number }> {
  const t = out.trim();
  if (!t) return bad("The translation was empty.");
  const problems: string[] = [];
  if (!sameNumbers(source, t))
    problems.push("Numbers in the translation do not match the original.");
  const ratio = t.length / Math.max(1, source.length);
  if (ratio < 0.35 || ratio > 3)
    problems.push("The translation length is not believable for this text.");
  const missing = protect.filter((p) => source.includes(p) && !t.includes(p));
  if (missing.length)
    problems.push(`Protected terms were changed: ${missing.slice(0, 5).join(", ")}.`);
  for (const m of source.match(/https?:\/\/\S+/g) ?? [])
    if (!t.includes(m)) problems.push("A web address was altered or dropped.");
  const d = detectLanguage(t);
  const warnings: string[] = [];
  if (wordCount(t) >= 12 && isSupportedLang(to) && d.lang !== to && d.confidence >= 0.4)
    warnings.push(
      `The text looks like ${LANG_NAMES[d.lang] ?? d.lang}, not ${LANG_NAMES[to] ?? to}.`,
    );
  if (problems.length) return { ok: false, problems };
  return good({ text: t, detected: d.lang, confidence: d.confidence }, warnings);
}

/* ---------- AI022 transcription and AI023 captions ---------- */
export type Segment = { start: number; end: number; text: string };
/** Reads a speech provider's answer: segments with times (verbose JSON), or plain text which gets even timing at 150 words a minute. */
export function parseTranscriptResponse(body: string, durationSec?: number): Parsed<Segment[]> {
  const j = extractJson(body);
  const segs = asList(obj(j).segments)
    .map((s) => ({
      start: Number(obj(s).start),
      end: Number(obj(s).end),
      text: asStr(obj(s).text, 600),
    }))
    .filter((s) => s.text && Number.isFinite(s.start) && Number.isFinite(s.end));
  if (segs.length) return validateSegments(segs);
  const text = asStr(obj(j).text, 200_000) || (j === null ? body.trim() : "");
  if (!text) return bad("The speech service returned no text.");
  const words = text.split(/\s+/);
  const per = 60 / 150;
  const out: Segment[] = [];
  let t = 0;
  for (let i = 0; i < words.length; i += 12) {
    const chunk = words.slice(i, i + 12);
    const len = Math.max(1, chunk.length * per);
    out.push({
      start: Math.round(t * 100) / 100,
      end: Math.round((t + len) * 100) / 100,
      text: chunk.join(" "),
    });
    t += len;
  }
  const r = validateSegments(out);
  return r.ok
    ? {
        ...r,
        warnings: [
          ...r.warnings,
          "No timings were supplied; times are estimated at 150 words a minute.",
        ],
      }
    : r;
}
export function validateSegments(segs: Segment[]): Parsed<Segment[]> {
  const out: Segment[] = [];
  const warnings: string[] = [];
  let last = 0;
  for (const s of [...segs].sort((a, b) => a.start - b.start)) {
    if (s.end <= s.start) {
      warnings.push(`A segment at ${s.start}s has no length; dropped.`);
      continue;
    }
    const start = Math.max(s.start, last);
    if (s.end <= start) continue;
    out.push({
      start: Math.round(start * 100) / 100,
      end: Math.round(s.end * 100) / 100,
      text: s.text.replace(/\s+/g, " ").trim(),
    });
    last = s.end;
  }
  return out.length ? good(out, warnings) : bad("No usable timed segments.");
}
const ts = (sec: number, comma: boolean) => {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3_600_000),
    m = Math.floor((ms % 3_600_000) / 60_000),
    s = Math.floor((ms % 60_000) / 1000),
    x = ms % 1000;
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(h)}:${p(m)}:${p(s)}${comma ? "," : "."}${p(x, 3)}`;
};
export type CaptionCue = { start: number; end: number; lines: string[] };
/** Breaks segments into cues of at most two lines of 42 characters and 7 seconds, with time shared by length. */
export function toCues(segs: Segment[], maxChars = 42, maxSec = 7): CaptionCue[] {
  const cues: CaptionCue[] = [];
  for (const s of segs) {
    const words = s.text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      if ((cur + " " + w).trim().length > maxChars && cur) {
        lines.push(cur);
        cur = w;
      } else cur = (cur + " " + w).trim();
    }
    if (cur) lines.push(cur);
    const dur = s.end - s.start;
    const groups: string[][] = [];
    for (let i = 0; i < lines.length; i += 2) groups.push(lines.slice(i, i + 2));
    const need = Math.max(groups.length, Math.ceil(dur / maxSec));
    const total = lines.join("").length || 1;
    if (need > groups.length) {
      /* long but few lines: keep groups, time is split below */
    }
    let t = s.start;
    groups.forEach((g, i) => {
      const share = i === groups.length - 1 ? s.end - t : (dur * g.join("").length) / total;
      cues.push({
        start: Math.round(t * 1000) / 1000,
        end: Math.round((t + share) * 1000) / 1000,
        lines: g,
      });
      t += share;
    });
  }
  return cues;
}
export const cuesToVtt = (cues: CaptionCue[]) =>
  "WEBVTT\n\n" +
  cues
    .map((c) => `${ts(c.start, false)} --> ${ts(c.end, false)}\n${c.lines.join("\n")}`)
    .join("\n\n") +
  "\n";
export const cuesToSrt = (cues: CaptionCue[]) =>
  cues
    .map((c, i) => `${i + 1}\n${ts(c.start, true)} --> ${ts(c.end, true)}\n${c.lines.join("\n")}`)
    .join("\n\n") + "\n";
export function parseCaptionFile(body: string): CaptionCue[] {
  const toSec = (s: string) => {
    const m = s
      .trim()
      .replace(",", ".")
      .match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/);
    return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN;
  };
  return body
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .map((blk) => {
      const lines = blk.split("\n").filter(Boolean);
      const i = lines.findIndex((l) => l.includes("-->"));
      if (i < 0) return null;
      const [a, b] = lines[i].split("-->");
      const start = toSec(a),
        end = toSec(b.trim().split(/\s+/)[0]);
      if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
      return { start, end, lines: lines.slice(i + 1) };
    })
    .filter((x): x is CaptionCue => !!x);
}
export type CaptionReport = {
  cues: number;
  maxCps: number;
  fastCues: number;
  longLines: number;
  overlaps: number;
  gaps: number;
  problems: string[];
};
/** Checks caption quality: reading speed (20 characters per second), line length, overlaps and cues longer than 7 seconds. */
export function captionReport(cues: CaptionCue[]): CaptionReport {
  let maxCps = 0,
    fast = 0,
    long = 0,
    over = 0,
    gaps = 0;
  const problems: string[] = [];
  cues.forEach((c, i) => {
    const chars = c.lines.join(" ").length;
    const dur = Math.max(0.001, c.end - c.start);
    const cps = chars / dur;
    maxCps = Math.max(maxCps, cps);
    if (cps > 20) fast++;
    if (c.lines.some((l) => l.length > 42)) long++;
    if (c.lines.length > 2) long++;
    if (dur > 7) problems.push(`Cue ${i + 1} stays on screen for ${dur.toFixed(1)} s.`);
    if (i > 0) {
      if (c.start < cues[i - 1].end - 0.001) over++;
      else if (c.start - cues[i - 1].end > 5) gaps++;
    }
  });
  if (fast) problems.push(`${fast} cue(s) are faster than 20 characters a second.`);
  if (long)
    problems.push(`${long} cue(s) have lines longer than 42 characters or more than two lines.`);
  if (over) problems.push(`${over} cue(s) overlap the one before.`);
  return {
    cues: cues.length,
    maxCps: Math.round(maxCps * 10) / 10,
    fastCues: fast,
    longLines: long,
    overlaps: over,
    gaps,
    problems,
  };
}
export const wordsPerMinute = (segs: Segment[]) => {
  const d = segs.length ? segs[segs.length - 1].end - segs[0].start : 0;
  return d > 0
    ? Math.round((segs.reduce((n, s) => n + wordCount(s.text), 0) / d) * 60 * 10) / 10
    : 0;
};

/* ---------- AI024 notes ---------- */
export type StudyNotes = { title: string; cues: string[]; notes: string[]; summary: string };
export const notesPrompt = (sources: SourceText[]) => ({
  system: `You write Cornell-style study notes. Use only the sources. Return {"title":"...","cues":["question or keyword"],"notes":["note for each cue"],"summary":"two sentences"}; cues and notes must be the same length.${JSON_ONLY}`,
  prompt: `Sources:\n${sourceBlock(sources)}`,
});
export function parseNotes(text: string): Parsed<StudyNotes> {
  const o = obj(extractJson(text));
  const cues = asList(o.cues)
      .map((c) => asStr(c, 160))
      .filter(Boolean),
    notes = asList(o.notes)
      .map((c) => asStr(c, 700))
      .filter(Boolean);
  const summary = asStr(o.summary, 800);
  if (cues.length < 2) return bad("Notes need at least 2 cues.");
  if (cues.length !== notes.length)
    return bad(`There are ${cues.length} cues but ${notes.length} notes; they must match.`);
  if (!summary) return bad("The notes have no summary.");
  return good({ title: asStr(o.title, 140) || "Study notes", cues, notes, summary });
}

/* ---------- AI026 lesson drafts ---------- */
export const BLOOM_VERBS: Record<string, string[]> = {
  remember: [
    "define",
    "list",
    "name",
    "state",
    "identify",
    "recall",
    "label",
    "describe",
    "recognise",
    "recognize",
  ],
  understand: [
    "explain",
    "summarise",
    "summarize",
    "classify",
    "compare",
    "interpret",
    "illustrate",
    "discuss",
    "outline",
  ],
  apply: [
    "apply",
    "use",
    "demonstrate",
    "calculate",
    "solve",
    "operate",
    "perform",
    "prepare",
    "install",
    "configure",
    "implement",
  ],
  analyze: [
    "analyse",
    "analyze",
    "differentiate",
    "examine",
    "distinguish",
    "test",
    "diagnose",
    "troubleshoot",
    "organise",
  ],
  evaluate: [
    "evaluate",
    "justify",
    "assess",
    "critique",
    "judge",
    "recommend",
    "defend",
    "appraise",
  ],
  create: [
    "design",
    "develop",
    "construct",
    "create",
    "plan",
    "produce",
    "formulate",
    "compose",
    "build",
  ],
};
export const BLOOM_ORDER = [
  "remember",
  "understand",
  "apply",
  "analyze",
  "evaluate",
  "create",
] as const;
export function bloomOf(text: string): string | null {
  const first = tokens(
    text.replace(
      /^(?:students?|learners?|you)\s+(?:will|can|should|must)\s+(?:be able to\s+)?/i,
      "",
    ),
    true,
  ).slice(0, 4);
  for (const w of first)
    for (const [lvl, vs] of Object.entries(BLOOM_VERBS)) if (vs.includes(w)) return lvl;
  return null;
}
export type LessonDraft = {
  title: string;
  objectives: string[];
  sections: { heading: string; minutes: number; content: string; activity: string }[];
  assessmentIdeas: string[];
  totalMinutes: number;
};
export const lessonPrompt = (topic: string, minutes: number, sources: SourceText[]) => ({
  system: `You draft lesson plans for a TVET trainer, who will edit them. Use only the sources for facts. Return {"title":"...","objectives":["measurable verb first"],"sections":[{"heading":"...","minutes":10,"content":"...","activity":"..."}],"assessmentIdeas":["..."]}. Section minutes must add up to ${minutes}.${JSON_ONLY}`,
  prompt: `Topic: ${topic}\nLesson length: ${minutes} minutes\nSources:\n${sourceBlock(sources, 9000)}`,
});
export function parseLessonDraft(text: string, minutes: number): Parsed<LessonDraft> {
  const o = obj(extractJson(text));
  const objectives = asList(o.objectives)
    .map((x) => asStr(x, 300))
    .filter(Boolean);
  const sections = asList(o.sections)
    .map((s) => ({
      heading: asStr(obj(s).heading, 120),
      minutes: Math.round(Number(obj(s).minutes) || 0),
      content: asStr(obj(s).content, 3000),
      activity: asStr(obj(s).activity, 800),
    }))
    .filter((s) => s.heading && s.content);
  const problems: string[] = [];
  if (objectives.length < 2) problems.push("A lesson needs at least 2 learning objectives.");
  if (sections.length < 2) problems.push("A lesson needs at least 2 sections.");
  if (problems.length) return { ok: false, problems };
  const warnings: string[] = [];
  const weak = objectives.filter((x) => !bloomOf(x));
  if (weak.length)
    warnings.push(
      `${weak.length} objective(s) do not start with a measurable verb: "${weak[0].slice(0, 60)}".`,
    );
  const total = sections.reduce((s, x) => s + x.minutes, 0);
  if (minutes > 0 && Math.abs(total - minutes) > minutes * 0.15)
    warnings.push(`Section times add up to ${total} minutes, not ${minutes}.`);
  if (sections.some((s) => !s.activity)) warnings.push("Some sections have no learner activity.");
  return good(
    {
      title: asStr(o.title, 160) || "Lesson draft",
      objectives,
      sections,
      assessmentIdeas: asList(o.assessmentIdeas)
        .map((x) => asStr(x, 300))
        .filter(Boolean)
        .slice(0, 8),
      totalMinutes: total,
    },
    warnings,
  );
}

/* ---------- AI027 learning-outcome mapping (also used by AI036) ---------- */
export type Outcome = { id: string; code: string; description: string; level?: string };
export type Mapping = { outcomeId: string; code: string; score: number; reason: string };
/** TF-IDF cosine between a piece of content and each outcome; returns the matches above `min`. Deterministic, so it works without a model. */
export function mapToOutcomes(
  text: string,
  outcomes: Outcome[],
  opts: { min?: number; max?: number } = {},
): Mapping[] {
  const docs = [text, ...outcomes.map((o) => o.description)].map((t) => stems(t));
  const N = docs.length;
  const dfm = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) dfm.set(w, (dfm.get(w) ?? 0) + 1);
  const vec = (d: string[]) => {
    const tf = termFreq(d);
    const m = new Map<string, number>();
    for (const [w, f] of tf) m.set(w, f * Math.log(1 + N / (dfm.get(w) ?? 1)));
    return m;
  };
  const tv = vec(docs[0]);
  const out = outcomes.map((o, i) => {
    const ov = vec(docs[i + 1]);
    const shared = [...ov.keys()].filter((w) => tv.has(w)).slice(0, 4);
    return {
      outcomeId: o.id,
      code: o.code,
      score: Math.round(cosine(tv, ov) * 1000) / 1000,
      reason: shared.length ? `shares: ${shared.join(", ")}` : "no shared terms",
    };
  });
  return out
    .filter((m) => m.score >= (opts.min ?? 0.12))
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.max ?? 3);
}
export const mappingPrompt = (text: string, outcomes: Outcome[]) => ({
  system: `Decide which learning outcomes the content helps a learner reach. Return [{"outcomeId":"id from the list","reason":"one sentence"}]; only use ids from the list.${JSON_ONLY}`,
  prompt: `Outcomes:\n${outcomes.map((o) => `${o.id}: ${o.code} ${o.description}`).join("\n")}\n\nContent:\n${text.slice(0, 6000)}`,
});
export function parseMapping(text: string, outcomes: Outcome[]): Parsed<Mapping[]> {
  const j = extractJson(text);
  const raw = asList(Array.isArray(j) ? j : obj(j).mappings);
  const ids = new Map(outcomes.map((o) => [o.id, o]));
  const out: Mapping[] = [],
    warnings: string[] = [];
  for (const r of raw) {
    const id = asStr(obj(r).outcomeId ?? obj(r).id, 80);
    const o = ids.get(id);
    if (!o) {
      warnings.push(`Unknown outcome "${id}" ignored.`);
      continue;
    }
    if (!out.some((m) => m.outcomeId === id))
      out.push({
        outcomeId: id,
        code: o.code,
        score: 1,
        reason: asStr(obj(r).reason, 300) || "suggested by AI",
      });
  }
  return out.length ? good(out, warnings) : bad("No valid outcome ids in the answer.");
}

/* ---------- AI029 distractors ---------- */
export const distractorPrompt = (
  stem: string,
  correct: string,
  n: number,
  sources: SourceText[],
) => ({
  system: `Write ${n} wrong answers for a multiple-choice question. Each must be plausible, similar in length and wording to the correct answer, clearly wrong, and not a joke. Never use "all of the above" or "none of the above". Return ["...","..."].${JSON_ONLY}`,
  prompt: `Question: ${stem}\nCorrect answer: ${correct}\nSources:\n${sourceBlock(sources, 6000)}`,
});
export function parseDistractors(text: string, correct: string, n = 3): Parsed<string[]> {
  const j = extractJson(text);
  const raw = asList(Array.isArray(j) ? j : obj(j).distractors)
    .map((d) => asStr(d, 300))
    .filter(Boolean);
  if (!raw.length) return bad("The answer did not contain wrong answers.");
  const out: string[] = [],
    warnings: string[] = [];
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const seen = new Set([norm(correct)]);
  for (const d of raw) {
    const k = norm(d);
    if (!k || seen.has(k)) {
      warnings.push(`"${d.slice(0, 40)}" repeats another option; dropped.`);
      continue;
    }
    if (/\b(all|none) of the (above|these)\b/i.test(d)) {
      warnings.push(`"${d.slice(0, 40)}" is an all/none option; dropped.`);
      continue;
    }
    if (textSimilarity(d, correct) > 0.8 && wordCount(d) > 3) {
      warnings.push(`"${d.slice(0, 40)}" is nearly the correct answer; dropped.`);
      continue;
    }
    seen.add(k);
    out.push(d);
  }
  if (out.length < Math.min(n, 2))
    return {
      ok: false,
      problems: [`Only ${out.length} usable wrong answer(s) came back.`, ...warnings],
    };
  const cl = correct.length;
  const odd = out.filter((d) => d.length > cl * 2.5 || d.length < cl / 3).length;
  if (odd)
    warnings.push(
      `${odd} option(s) are very different in length from the correct answer, which gives it away.`,
    );
  if (out.length < n) warnings.push(`Only ${out.length} of ${n} wrong answers were usable.`);
  return good(out.slice(0, n), warnings);
}

/* ---------- AI030 rubric drafting ---------- */
export type RubricLevel = { label: string; marks: number; descriptor: string };
export type RubricCriterion = {
  name: string;
  description: string;
  maxMarks: number;
  levels: RubricLevel[];
};
export const rubricPrompt = (
  task: string,
  totalMarks: number,
  criteria: number,
  sources: SourceText[],
) => ({
  system: `You draft marking rubrics for a TVET assessor, who will edit them. Return {"criteria":[{"name":"...","description":"...","maxMarks":10,"levels":[{"label":"Excellent","marks":10,"descriptor":"observable evidence"}]}]} with about ${criteria} criteria and 3 or 4 levels each. Marks of all criteria must add up to ${totalMarks}.${JSON_ONLY}`,
  prompt: `Task: ${task}\nSources:\n${sourceBlock(sources, 6000)}`,
});
export function parseRubric(text: string, totalMarks: number): Parsed<RubricCriterion[]> {
  const j = extractJson(text);
  const raw = asList(Array.isArray(j) ? j : obj(j).criteria);
  const problems: string[] = [],
    out: RubricCriterion[] = [];
  raw.forEach((c, i) => {
    const o = obj(c);
    const name = asStr(o.name, 100),
      max = Number(o.maxMarks ?? o.marks);
    const levels = asList(o.levels)
      .map((l) => ({
        label: asStr(obj(l).label, 60),
        marks: Number(obj(l).marks),
        descriptor: asStr(obj(l).descriptor ?? obj(l).description, 400),
      }))
      .filter((l) => l.label && Number.isFinite(l.marks));
    if (!name || !Number.isFinite(max) || max <= 0) {
      problems.push(`Criterion ${i + 1} needs a name and a positive mark.`);
      return;
    }
    if (levels.length < 2) {
      problems.push(`"${name}" needs at least 2 levels.`);
      return;
    }
    if (levels.some((l) => l.marks < 0 || l.marks > max)) {
      problems.push(`"${name}" has a level outside 0 to ${max}.`);
      return;
    }
    if (new Set(levels.map((l) => l.marks)).size !== levels.length) {
      problems.push(`"${name}" has two levels with the same marks.`);
      return;
    }
    if (!levels.some((l) => l.marks === max)) {
      problems.push(`"${name}" has no level worth the full ${max} marks.`);
      return;
    }
    if (levels.some((l) => !l.descriptor)) {
      problems.push(`"${name}" has a level with no descriptor.`);
      return;
    }
    out.push({
      name,
      description: asStr(o.description, 400),
      maxMarks: max,
      levels: [...levels].sort((a, b) => b.marks - a.marks),
    });
  });
  if (!out.length)
    return { ok: false, problems: problems.length ? problems : ["No usable criteria."] };
  const sum = out.reduce((s, c) => s + c.maxMarks, 0);
  if (totalMarks > 0 && sum !== totalMarks)
    problems.push(`Criteria add up to ${sum} marks, not ${totalMarks}.`);
  return problems.length ? { ok: false, problems } : good(out);
}
/** The shape the existing Rubric model stores (name, description, maxMarks). */
export const toStoredRubric = (c: RubricCriterion[]) =>
  c.map((x) => ({
    name: x.name,
    description: [x.description, ...x.levels.map((l) => `${l.label} (${l.marks}): ${l.descriptor}`)]
      .filter(Boolean)
      .join(" | "),
    maxMarks: x.maxMarks,
  }));
