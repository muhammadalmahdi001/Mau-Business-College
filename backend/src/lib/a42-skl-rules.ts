// A42 SKL — pure rules for practical-skills activities: one gradeActivity() dispatches on kind (interactive, referencing, source evaluation, spreadsheet, word-processing, presentation, accounting, business plan, data analysis, programming spec), plus mastery, attempt limits, accessibility adjustments and reporting. No database imports.
import { format as formatRef, type Source } from "./a38-lib-rules.js";
export const KINDS = [
  "multiple_choice",
  "matching",
  "ordering",
  "fill_blank",
  "referencing",
  "source_evaluation",
  "spreadsheet",
  "word_processing",
  "presentation",
  "accounting",
  "business_plan",
  "data_analysis",
  "programming",
] as const;
export type Kind = (typeof KINDS)[number];
export const SKILL_OF_KIND: Record<Kind, string> = {
  multiple_choice: "general",
  matching: "general",
  ordering: "general",
  fill_blank: "general",
  referencing: "referencing",
  source_evaluation: "information_evaluation",
  spreadsheet: "spreadsheets",
  word_processing: "word_processing",
  presentation: "presentations",
  accounting: "accounting",
  business_plan: "business_planning",
  data_analysis: "data_analysis",
  programming: "programming",
};
export type Feedback = { id: string; ok: boolean; points: number; max: number; message: string };
export type Graded = { score: number; max: number; pct: number; feedback: Feedback[] };
type Cfg = Record<string, any>;
type Ans = Record<string, any>;
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const done = (fb: Feedback[]): Graded => {
  const score = round(fb.reduce((s, f) => s + f.points, 0)),
    max = round(fb.reduce((s, f) => s + f.max, 0));
  return { score, max, pct: max ? round((score / max) * 100, 1) : 0, feedback: fb };
};
const fb = (id: string, ok: boolean, max: number, msg: string, partial = ok ? 1 : 0): Feedback => ({
  id,
  ok: partial >= 1,
  points: round(max * partial),
  max,
  message: msg,
});
const norm = (s: unknown) =>
  String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[, ]/g, ""));
  return Number.isFinite(n) ? n : NaN;
};
const near = (a: number, b: number, tol: number, relative = false) =>
  Number.isFinite(a) &&
  Number.isFinite(b) &&
  Math.abs(a - b) <= (relative ? Math.abs(b) * tol : tol);

/* ---------- config validation (answer keys are checked at authoring time) ---------- */
export function configProblem(kind: string, c: Cfg): string | null {
  if (!(KINDS as readonly string[]).includes(kind)) return `Kinds: ${KINDS.join(", ")}.`;
  const need = (ok: unknown, m: string) => (ok ? null : m);
  switch (kind as Kind) {
    case "multiple_choice":
      return need(
        Array.isArray(c.questions) &&
          c.questions.length &&
          c.questions.every(
            (q: any) =>
              q.prompt &&
              Array.isArray(q.options) &&
              q.options.length >= 2 &&
              (Array.isArray(q.answer)
                ? q.answer.length && q.answer.every((i: number) => q.options[i] != null)
                : q.options[q.answer] != null),
          ),
        "Each question needs a prompt, 2+ options and a valid answer index.",
      );
    case "matching":
      return need(
        Array.isArray(c.pairs) &&
          c.pairs.length >= 2 &&
          c.pairs.every((p: any) => p.left && p.right),
        "Give at least 2 left/right pairs.",
      );
    case "ordering":
      return need(
        Array.isArray(c.items) && c.items.length >= 2,
        "List the items in the correct order (2 or more).",
      );
    case "fill_blank":
      return need(
        Array.isArray(c.blanks) &&
          c.blanks.length &&
          c.blanks.every((b: any) => b.id && Array.isArray(b.accept) && b.accept.length),
        "Each blank needs an id and accepted answers.",
      );
    case "referencing":
      return need(
        ["apa", "harvard", "ieee"].includes(c.style) &&
          c.source &&
          Array.isArray(c.source.authors) &&
          c.source.title &&
          c.source.year,
        "Give a style (apa/harvard/ieee) and a source with authors, title and year.",
      );
    case "source_evaluation":
      return need(
        Array.isArray(c.sources) &&
          c.sources.length &&
          c.sources.every(
            (s: any) => s.id && s.text && s.expected && typeof s.reliable === "boolean",
          ),
        "Each source needs id, text, expected criteria and a reliable flag.",
      );
    case "spreadsheet":
      return need(
        Array.isArray(c.tasks) &&
          c.tasks.length &&
          c.tasks.every(
            (t: any) => /^[A-Z]{1,2}\d{1,3}$/.test(t.cell) && Number.isFinite(t.expected),
          ),
        "Each task needs a cell like B7 and a numeric expected value.",
      );
    case "word_processing":
      return need(
        c.requirements && typeof c.requirements === "object" && Object.keys(c.requirements).length,
        "Give the document requirements (e.g. minHeadings, requireList).",
      );
    case "presentation":
      return need(
        c.requirements && typeof c.requirements === "object" && Object.keys(c.requirements).length,
        "Give the slide requirements (e.g. minSlides, maxBulletsPerSlide).",
      );
    case "accounting":
      return need(
        (c.mode === "journal" && Array.isArray(c.expectedBalances)) ||
          (c.mode === "trial_balance" && c.expectedTotal != null),
        "Use mode journal with expectedBalances, or trial_balance with expectedTotal.",
      );
    case "business_plan":
      return need(Array.isArray(c.sections) && c.sections.length, "List the required sections.");
    case "data_analysis":
      return need(
        Array.isArray(c.dataset) &&
          c.dataset.length >= 3 &&
          Array.isArray(c.questions) &&
          c.questions.every(
            (q: any) =>
              q.id &&
              [
                "mean",
                "median",
                "min",
                "max",
                "sum",
                "count",
                "stdev",
                "range",
                "mode",
                "percent_above",
              ].includes(q.fn),
          ),
        "Give a dataset (3+ numbers) and questions using mean, median, min, max, sum, count, stdev, range, mode or percent_above.",
      );
    case "programming":
      return programmingSpecProblem(c);
  }
}
export function activityProblem(a: {
  title: string;
  instructions: string;
  maxScore: number;
  maxAttempts: number;
  timeLimitMins?: number | null;
  difficulty?: string;
}) {
  if (a.title.trim().length < 3) return "Give the activity a title.";
  if (a.instructions.trim().length < 10) return "Write instructions (10+ characters).";
  if (!(a.maxScore > 0 && a.maxScore <= 100)) return "Maximum score is above 0 and at most 100.";
  if (!Number.isInteger(a.maxAttempts) || a.maxAttempts < 1 || a.maxAttempts > 20)
    return "Attempts allowed: 1 to 20.";
  if (
    a.timeLimitMins != null &&
    !(Number.isInteger(a.timeLimitMins) && a.timeLimitMins >= 1 && a.timeLimitMins <= 240)
  )
    return "Time limit is 1 to 240 minutes.";
  if (a.difficulty && !["easy", "medium", "hard"].includes(a.difficulty))
    return "Difficulty: easy, medium, hard.";
  return null;
}
/** What a learner may see: the config with answer keys stripped. */
export function publicConfig(kind: string, c: Cfg): Cfg {
  const x = JSON.parse(JSON.stringify(c));
  switch (kind as Kind) {
    case "multiple_choice":
      x.questions?.forEach((q: any) => {
        q.multi = Array.isArray(q.answer);
        delete q.answer;
        delete q.explain;
      });
      break;
    case "matching":
      x.right = [...(x.pairs ?? [])].map((p: any) => p.right).sort();
      x.left = (x.pairs ?? []).map((p: any) => p.left);
      delete x.pairs;
      break;
    case "ordering":
      x.items = [...x.items].sort();
      break;
    case "fill_blank":
      x.blanks?.forEach((b: any) => delete b.accept);
      break;
    case "referencing":
      delete x.expected;
      break;
    case "source_evaluation":
      x.sources?.forEach((s: any) => {
        delete s.expected;
        delete s.reliable;
        delete s.explain;
      });
      break;
    case "spreadsheet":
      x.tasks?.forEach((t: any) => {
        delete t.expected;
        delete t.tolerance;
      });
      break;
    case "data_analysis":
      x.questions?.forEach((q: any) => {
        delete q.tolerance;
      });
      break;
    case "programming":
      x.tests = (x.tests ?? []).map((t: any) =>
        t.hidden ? { id: t.id, hidden: true } : { id: t.id, input: t.input, expected: t.expected },
      );
      break;
    case "accounting":
      delete x.expectedBalances;
      delete x.expectedTotal;
      break;
    default:
      break;
  }
  return x;
}

/* ---------- SKL001 interactive ---------- */
export function gradeMultipleChoice(c: Cfg, a: Ans): Graded {
  return done(
    (c.questions as any[]).map((q, i) => {
      const pts = q.points ?? 1,
        mine = a[String(i)] ?? a[q.id],
        multi = Array.isArray(q.answer);
      const want = multi ? [...q.answer].sort() : [q.answer];
      const got = (Array.isArray(mine) ? mine : mine == null ? [] : [mine]).map(Number).sort();
      if (!multi)
        return fb(
          String(i),
          got[0] === q.answer,
          pts,
          got[0] === q.answer ? "Correct." : `Not quite${q.explain ? `: ${q.explain}` : "."}`,
        );
      const right = got.filter((g) => want.includes(g)).length,
        wrong = got.filter((g) => !want.includes(g)).length;
      const part = Math.max(0, (right - wrong) / want.length);
      return fb(
        String(i),
        part === 1,
        pts,
        part === 1
          ? "Correct."
          : `You found ${right} of ${want.length} correct options${wrong ? ` and chose ${wrong} wrong` : ""}.`,
        part,
      );
    }),
  );
}
export function gradeMatching(c: Cfg, a: Ans): Graded {
  return done(
    (c.pairs as any[]).map((p) => {
      const ok = norm(a[p.left]) === norm(p.right);
      return fb(p.left, ok, 1, ok ? "Matched." : `"${p.left}" is not matched correctly.`);
    }),
  );
}
export function gradeOrdering(c: Cfg, a: Ans): Graded {
  const want = c.items as string[],
    got = (a.order as string[] | undefined) ?? [];
  return done(
    want.map((it, i) => {
      const ok = norm(got[i]) === norm(it);
      return fb(String(i + 1), ok, 1, ok ? "Right place." : `Position ${i + 1} is not right.`);
    }),
  );
}
export function gradeFillBlank(c: Cfg, a: Ans): Graded {
  return done(
    (c.blanks as any[]).map((b) => {
      const got = norm(a[b.id]);
      const ok =
        (b.accept as string[]).some((x) => norm(x) === got) ||
        (b.numeric && b.accept.some((x: string) => near(num(got), num(x), b.tolerance ?? 0)));
      return fb(b.id, ok, b.points ?? 1, ok ? "Correct." : "Check this blank again.");
    }),
  );
}

/* ---------- SKL005 referencing ---------- */
export function gradeReferencing(c: Cfg, a: Ans): Graded {
  const src = c.source as Source,
    style = c.style as "apa" | "harvard" | "ieee";
  const want = formatRef(style, src),
    got = String(a.reference ?? "").trim();
  const strip = (s: string) => norm(s.replace(/[*_]/g, ""));
  const exact = strip(got) === strip(want);
  const lastNames = src.authors.map((x) =>
    (x.includes(",") ? x.split(",")[0] : (x.trim().split(/\s+/).pop() ?? x)).toLowerCase(),
  );
  const out: Feedback[] = [];
  out.push(
    fb(
      "authors",
      lastNames.every((n) => got.toLowerCase().includes(n)),
      2,
      lastNames.every((n) => got.toLowerCase().includes(n))
        ? "All authors named."
        : "An author's family name is missing.",
    ),
  );
  out.push(
    fb(
      "year",
      got.includes(String(src.year)),
      1,
      got.includes(String(src.year)) ? "Year present." : "The year is missing.",
    ),
  );
  out.push(
    fb(
      "title",
      norm(got).includes(norm(src.title).slice(0, Math.min(25, norm(src.title).length))),
      2,
      "The title should appear as given.",
    ),
  );
  const pub = src.publisher ?? src.journal ?? "";
  if (pub)
    out.push(
      fb(
        "publisher",
        norm(got).includes(norm(pub)),
        1,
        `Include the ${src.journal ? "journal" : "publisher"} (${pub}).`,
      ),
    );
  out.push(
    fb(
      "format",
      exact,
      4,
      exact
        ? "Matches the " + style.toUpperCase() + " pattern exactly."
        : `Punctuation, order or italics differ from the ${style.toUpperCase()} pattern. Expected form: ${want}`,
    ),
  );
  return done(out);
}
/* ---------- SKL004 information evaluation ---------- */
export const CRAAP = ["currency", "relevance", "authority", "accuracy", "purpose"] as const;
export function gradeSourceEvaluation(c: Cfg, a: Ans): Graded {
  const out: Feedback[] = [];
  for (const s of c.sources as any[]) {
    const mine = a[s.id] ?? {};
    for (const k of CRAAP)
      if (s.expected[k] != null) {
        const ok = mine[k] === s.expected[k];
        out.push(
          fb(
            `${s.id}.${k}`,
            ok,
            1,
            ok
              ? `${k}: right call.`
              : `${k}: look again${s.explain?.[k] ? ` — ${s.explain[k]}` : ""}.`,
          ),
        );
      }
    const ok = mine.reliable === s.reliable;
    out.push(
      fb(
        `${s.id}.verdict`,
        ok,
        2,
        ok
          ? "Sound overall verdict."
          : `Overall, this source is ${s.reliable ? "reliable enough" : "not reliable enough"} to cite.`,
      ),
    );
  }
  return done(out);
}

/* ---------- SKL006 spreadsheet ---------- */
type Cell = string | number;
const colN = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0),
  colS = (n: number) => {
    let s = "";
    while (n > 0) {
      s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  };
export function evalGrid(cells: Record<string, Cell>): Record<string, number | string> {
  const memo: Record<string, number | string> = {},
    busy = new Set<string>();
  const val = (ref: string): number | string => {
    ref = ref.toUpperCase();
    if (ref in memo) return memo[ref];
    const raw = cells[ref];
    if (raw == null || raw === "") return 0;
    if (busy.has(ref)) return "#CYCLE";
    busy.add(ref);
    let out: number | string;
    try {
      out =
        typeof raw === "string" && raw.startsWith("=")
          ? calc(raw.slice(1))
          : typeof raw === "number"
            ? raw
            : Number.isFinite(Number(raw)) && raw.trim() !== ""
              ? Number(raw)
              : raw;
    } catch (e) {
      out = (e as Error).message === "#CYCLE" ? "#CYCLE" : "#ERR";
    }
    busy.delete(ref);
    memo[ref] = out;
    return out;
  };
  const range = (a: string, b: string) => {
    const m1 = /^([A-Z]+)(\d+)$/.exec(a.toUpperCase()),
      m2 = /^([A-Z]+)(\d+)$/.exec(b.toUpperCase());
    if (!m1 || !m2) throw new Error("#ERR");
    const out: (number | string)[] = [];
    for (let c = Math.min(colN(m1[1]), colN(m2[1])); c <= Math.max(colN(m1[1]), colN(m2[1])); c++)
      for (let r = Math.min(+m1[2], +m2[2]); r <= Math.max(+m1[2], +m2[2]); r++)
        out.push(val(colS(c) + r));
    return out;
  };
  function calc(expr: string): number {
    const t = [
      ...expr.matchAll(
        /\s*([A-Za-z]+\d+:[A-Za-z]+\d+|[A-Za-z]+\d+|[A-Za-z]+(?=\()|\d+\.?\d*|<=|>=|<>|[-+*/^(),<>=])/g,
      ),
    ].map((m) => m[1]);
    let i = 0;
    const peek = () => t[i],
      eat = () => t[i++];
    const nums = (xs: (number | string)[]) => xs.filter((x) => typeof x === "number") as number[];
    const toN = (x: number | string) => {
      if (typeof x === "string") throw new Error("#ERR");
      return x;
    };
    function args(): (number | string | (number | string)[])[] {
      const out: any[] = [];
      if (peek() === ")") {
        eat();
        return out;
      }
      for (;;) {
        const r = /^([A-Za-z]+\d+):([A-Za-z]+\d+)$/.exec(peek() ?? "");
        if (r) {
          eat();
          out.push(range(r[1], r[2]));
        } else out.push(cmp());
        if (peek() === ",") {
          eat();
          continue;
        }
        if (eat() !== ")") throw new Error("#ERR");
        return out;
      }
    }
    function atom(): number | string {
      const x = eat();
      if (x == null) throw new Error("#ERR");
      if (x === "(") {
        const v = cmp();
        if (eat() !== ")") throw new Error("#ERR");
        return v;
      }
      if (x === "-") return -toN(atom());
      if (/^\d/.test(x)) return Number(x);
      if (/^[A-Za-z]+\d+$/.test(x)) {
        const v = val(x);
        if (v === "#CYCLE") throw new Error("#CYCLE");
        return v;
      }
      if (/^[A-Za-z]+$/.test(x) && peek() === "(") {
        eat();
        const a = args(),
          flat = a.flat() as (number | string)[];
        switch (x.toUpperCase()) {
          case "SUM":
            return nums(flat).reduce((s, v) => s + v, 0);
          case "AVERAGE": {
            const n = nums(flat);
            if (!n.length) throw new Error("#DIV");
            return n.reduce((s, v) => s + v, 0) / n.length;
          }
          case "MIN":
            return Math.min(...nums(flat));
          case "MAX":
            return Math.max(...nums(flat));
          case "COUNT":
            return nums(flat).length;
          case "ABS":
            return Math.abs(toN(a[0] as number));
          case "ROUND":
            return (
              Math.round(toN(a[0] as number) * 10 ** Number(a[1] ?? 0)) / 10 ** Number(a[1] ?? 0)
            );
          case "IF":
            return a[0] ? (a[1] as number | string) : ((a[2] ?? 0) as number | string);
          default:
            throw new Error("#NAME");
        }
      }
      throw new Error("#ERR");
    }
    function pow(): number | string {
      let v = atom();
      while (peek() === "^") {
        eat();
        v = toN(v) ** toN(atom());
      }
      return v;
    }
    function mul(): number | string {
      let v = pow();
      while (peek() === "*" || peek() === "/") {
        const op = eat();
        const r = toN(pow());
        if (op === "/" && r === 0) throw new Error("#DIV");
        v = op === "*" ? toN(v) * r : toN(v) / r;
      }
      return v;
    }
    function add(): number | string {
      let v = mul();
      while (peek() === "+" || peek() === "-") {
        const op = eat();
        const r = toN(mul());
        v = op === "+" ? toN(v) + r : toN(v) - r;
      }
      return v;
    }
    function cmp(): number | string {
      let v = add();
      while (["<", ">", "=", "<=", ">=", "<>"].includes(peek() ?? "")) {
        const op = eat(),
          r = add();
        v = Number(
          op === "<"
            ? v < r
            : op === ">"
              ? v > r
              : op === "="
                ? v === r
                : op === "<="
                  ? v <= r
                  : op === ">="
                    ? v >= r
                    : v !== r,
        );
      }
      return v;
    }
    const out = cmp();
    if (i < t.length) throw new Error("#ERR");
    return toN(out);
  }
  for (const k of Object.keys(cells)) val(k);
  return memo;
}
export function gradeSpreadsheet(c: Cfg, a: Ans): Graded {
  const cells = (a.cells ?? {}) as Record<string, Cell>;
  const clean: Record<string, Cell> = {};
  for (const [k, v] of Object.entries(cells))
    if (
      /^[A-Z]{1,2}\d{1,3}$/.test(k.toUpperCase()) &&
      (typeof v === "number" || typeof v === "string") &&
      String(v).length <= 300
    )
      clean[k.toUpperCase()] = v;
  const grid = { ...(c.given ?? {}), ...clean } as Record<string, Cell>;
  for (const k of Object.keys(c.given ?? {}))
    if (!(c.editable ?? []).includes(k)) grid[k] = c.given[k];
  const res = evalGrid(grid);
  return done(
    (c.tasks as any[]).map((t) => {
      const got = res[t.cell],
        ok = typeof got === "number" && near(got, t.expected, t.tolerance ?? 0.01);
      const raw = grid[t.cell];
      const usesFormula = typeof raw === "string" && raw.startsWith("=");
      const needF = t.requireFormula && !usesFormula;
      const full = ok && !needF;
      return fb(
        t.cell,
        full,
        t.points ?? 2,
        full
          ? `${t.cell} is right.`
          : needF
            ? `${t.cell} has the right value but must be a formula, not a typed number.`
            : typeof got === "string" && got.startsWith("#")
              ? `${t.cell} shows ${got}.`
              : `${t.cell} should be ${t.expected}${t.hint ? ` (${t.hint})` : ""}; yours is ${got ?? "empty"}.`,
        ok && needF ? 0.5 : full ? 1 : 0,
      );
    }),
  );
}

/* ---------- SKL007 word processing: the learner submits the document structure ---------- */
export type DocModel = {
  headings?: { level: number; text: string }[];
  paragraphs?: number;
  words?: number;
  lists?: number;
  tables?: number;
  images?: { alt?: string }[];
  hasToc?: boolean;
  font?: string;
  fontSize?: number;
  lineSpacing?: number;
  pageNumbers?: boolean;
  citations?: number;
  styles?: string[];
};
export function docModelFromText(t: string): DocModel {
  const lines = t.split(/\r?\n/);
  const headings = lines.flatMap((l) => {
    const m = /^(#{1,6})\s+(.+)/.exec(l);
    return m ? [{ level: m[1].length, text: m[2].trim() }] : [];
  });
  return {
    headings,
    paragraphs: t.split(/\n\s*\n/).filter((p) => p.trim() && !/^#/.test(p.trim())).length,
    words: (t.match(/\b[\w'’-]+\b/g) ?? []).length,
    lists: lines.filter((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l)).length ? 1 : 0,
    tables: lines.filter((l) => /^\|.+\|$/.test(l.trim())).length >= 2 ? 1 : 0,
    images: [...t.matchAll(/!\[([^\]]*)\]\(/g)].map((m) => ({ alt: m[1] })),
    hasToc: /table of contents|^\[toc\]/im.test(t),
    citations: (t.match(/\((?:[A-Z][A-Za-z-]+(?: et al\.)?,? \d{4})\)|\[\d+\]/g) ?? []).length,
  };
}
export function gradeWordProcessing(c: Cfg, a: Ans): Graded {
  const r = c.requirements as Cfg;
  const d: DocModel = a.model ?? docModelFromText(String(a.text ?? ""));
  const out: Feedback[] = [];
  const h = d.headings ?? [];
  if (r.minHeadings != null)
    out.push(
      fb(
        "headings",
        h.length >= r.minHeadings,
        2,
        h.length >= r.minHeadings
          ? "Headings used."
          : `Use at least ${r.minHeadings} heading styles (found ${h.length}).`,
      ),
    );
  if (r.headingOrder) {
    let ok = true;
    for (let i = 1; i < h.length; i++) if (h[i].level - h[i - 1].level > 1) ok = false;
    out.push(
      fb(
        "heading-order",
        ok,
        1,
        ok
          ? "Heading levels nest correctly."
          : "A heading level is skipped (e.g. Heading 1 then Heading 3).",
      ),
    );
  }
  if (r.requireList)
    out.push(
      fb(
        "list",
        (d.lists ?? 0) > 0,
        1,
        (d.lists ?? 0) > 0 ? "List present." : "Add a bulleted or numbered list.",
      ),
    );
  if (r.requireTable)
    out.push(
      fb("table", (d.tables ?? 0) > 0, 1, (d.tables ?? 0) > 0 ? "Table present." : "Add a table."),
    );
  if (r.requireToc)
    out.push(
      fb(
        "toc",
        !!d.hasToc,
        1,
        d.hasToc ? "Table of contents present." : "Insert a table of contents.",
      ),
    );
  if (r.minWords != null || r.maxWords != null) {
    const w = d.words ?? 0,
      ok = w >= (r.minWords ?? 0) && w <= (r.maxWords ?? Infinity);
    out.push(
      fb(
        "length",
        ok,
        2,
        ok
          ? "Length is within range."
          : `Length should be ${r.minWords ?? 0}–${r.maxWords ?? "any"} words (yours: ${w}).`,
      ),
    );
  }
  if (r.font)
    out.push(
      fb(
        "font",
        norm(d.font) === norm(r.font),
        1,
        norm(d.font) === norm(r.font) ? "Font correct." : `Use the ${r.font} font.`,
      ),
    );
  if (r.fontSize)
    out.push(
      fb(
        "font-size",
        d.fontSize === r.fontSize,
        1,
        d.fontSize === r.fontSize ? "Font size correct." : `Use font size ${r.fontSize}.`,
      ),
    );
  if (r.lineSpacing)
    out.push(
      fb(
        "line-spacing",
        d.lineSpacing === r.lineSpacing,
        1,
        d.lineSpacing === r.lineSpacing
          ? "Line spacing correct."
          : `Use line spacing ${r.lineSpacing}.`,
      ),
    );
  if (r.pageNumbers)
    out.push(
      fb(
        "page-numbers",
        !!d.pageNumbers,
        1,
        d.pageNumbers ? "Page numbers present." : "Add page numbers.",
      ),
    );
  if (r.minCitations != null)
    out.push(
      fb(
        "citations",
        (d.citations ?? 0) >= r.minCitations,
        2,
        (d.citations ?? 0) >= r.minCitations
          ? "Citations present."
          : `Cite at least ${r.minCitations} sources (found ${d.citations ?? 0}).`,
      ),
    );
  if (r.imagesNeedAlt) {
    const bad = (d.images ?? []).filter((i) => !i.alt?.trim()).length;
    out.push(
      fb(
        "image-alt",
        bad === 0,
        1,
        bad === 0 ? "Images have alt text." : `${bad} image(s) have no alt text.`,
      ),
    );
  }
  if (!out.length) out.push(fb("none", false, 1, "No checkable requirement was configured."));
  return done(out);
}

/* ---------- SKL008 presentation ---------- */
export type Slide = {
  title?: string;
  bullets?: string[];
  notes?: string;
  images?: { alt?: string }[];
  layout?: string;
};
export function gradePresentation(c: Cfg, a: Ans): Graded {
  const r = c.requirements as Cfg;
  const s: Slide[] = Array.isArray(a.slides) ? a.slides : [];
  const out: Feedback[] = [];
  if (r.minSlides != null || r.maxSlides != null) {
    const ok = s.length >= (r.minSlides ?? 0) && s.length <= (r.maxSlides ?? Infinity);
    out.push(
      fb(
        "count",
        ok,
        2,
        ok
          ? "Slide count is right."
          : `Use ${r.minSlides ?? 1}–${r.maxSlides ?? "any"} slides (yours: ${s.length}).`,
      ),
    );
  }
  if (r.titleSlide) {
    const ok = !!s[0]?.title?.trim() && !(s[0].bullets?.length ?? 0 > 3);
    out.push(fb("title-slide", ok, 1, ok ? "Title slide present." : "Start with a title slide."));
  }
  if (r.everySlideTitled) {
    const bad = s.filter((x) => !x.title?.trim()).length;
    out.push(
      fb(
        "titles",
        bad === 0,
        1,
        bad === 0 ? "Every slide has a title." : `${bad} slide(s) have no title.`,
      ),
    );
  }
  if (r.maxBulletsPerSlide != null) {
    const bad = s.filter((x) => (x.bullets?.length ?? 0) > r.maxBulletsPerSlide).length;
    out.push(
      fb(
        "bullets",
        bad === 0,
        2,
        bad === 0
          ? "Slides are not overloaded."
          : `${bad} slide(s) have more than ${r.maxBulletsPerSlide} bullets.`,
      ),
    );
  }
  if (r.maxWordsPerBullet != null) {
    const bad = s
      .flatMap((x) => x.bullets ?? [])
      .filter((b) => b.split(/\s+/).length > r.maxWordsPerBullet).length;
    out.push(
      fb(
        "bullet-length",
        bad === 0,
        1,
        bad === 0
          ? "Bullets are short."
          : `${bad} bullet(s) run over ${r.maxWordsPerBullet} words.`,
      ),
    );
  }
  if (r.requireNotes) {
    const bad = s.filter((x) => !x.notes?.trim()).length;
    out.push(
      fb(
        "notes",
        bad === 0,
        1,
        bad === 0 ? "Speaker notes on every slide." : `${bad} slide(s) have no speaker notes.`,
      ),
    );
  }
  if (r.imagesNeedAlt) {
    const bad = s.flatMap((x) => x.images ?? []).filter((i) => !i.alt?.trim()).length;
    out.push(
      fb(
        "alt",
        bad === 0,
        1,
        bad === 0 ? "Images have alt text." : `${bad} image(s) have no alt text.`,
      ),
    );
  }
  if (r.requireClosing)
    out.push(
      fb(
        "closing",
        /thank|question|summary|conclusion|next steps/i.test(s[s.length - 1]?.title ?? ""),
        1,
        "End with a summary, conclusion or questions slide.",
      ),
    );
  if (!out.length) out.push(fb("none", false, 1, "No checkable requirement was configured."));
  return done(out);
}

/* ---------- SKL009 accounting ---------- */
export type Line = { account: string; debit?: number; credit?: number };
export type Entry = { date?: string; narration?: string; lines: Line[] };
export const entryProblem = (e: Entry) => {
  if (!e.lines?.length || e.lines.length < 2) return "An entry needs at least two lines.";
  let d = 0,
    c = 0;
  for (const l of e.lines) {
    if (!l.account?.trim()) return "Every line needs an account.";
    if ((l.debit ?? 0) < 0 || (l.credit ?? 0) < 0) return "Amounts cannot be negative.";
    if ((l.debit ?? 0) > 0 && (l.credit ?? 0) > 0)
      return `"${l.account}" has both a debit and a credit on one line.`;
    d += l.debit ?? 0;
    c += l.credit ?? 0;
  }
  return Math.abs(d - c) > 0.005
    ? `Debits (${round(d)}) do not equal credits (${round(c)}).`
    : null;
};
export function balances(entries: Entry[]) {
  const b: Record<string, number> = {};
  for (const e of entries)
    for (const l of e.lines)
      b[norm(l.account)] = round((b[norm(l.account)] ?? 0) + (l.debit ?? 0) - (l.credit ?? 0));
  return b;
}
export function gradeAccounting(c: Cfg, a: Ans): Graded {
  if (c.mode === "trial_balance") {
    const rows = (a.trialBalance ?? []) as { account: string; debit?: number; credit?: number }[];
    const d = round(rows.reduce((s, r) => s + (num(r.debit) || 0), 0)),
      cr = round(rows.reduce((s, r) => s + (num(r.credit) || 0), 0));
    const out = [
      fb(
        "balanced",
        Math.abs(d - cr) < 0.005,
        3,
        Math.abs(d - cr) < 0.005
          ? "Trial balance agrees."
          : `Debits ${d} and credits ${cr} differ by ${round(Math.abs(d - cr))}.`,
      ),
      fb(
        "total",
        near(d, num(c.expectedTotal), 0.5),
        3,
        near(d, num(c.expectedTotal), 0.5)
          ? "Total is right."
          : `Total should be ${c.expectedTotal}; yours is ${d}.`,
      ),
    ];
    for (const e of (c.expectedAccounts ?? []) as {
      account: string;
      side: "debit" | "credit";
      amount: number;
    }[]) {
      const row = rows.find((r) => norm(r.account) === norm(e.account));
      const got = row ? num(e.side === "debit" ? row.debit : row.credit) : NaN;
      out.push(
        fb(
          `acct-${e.account}`,
          near(got, e.amount, 0.5),
          1,
          near(got, e.amount, 0.5)
            ? `${e.account} correct.`
            : `${e.account} should be ${e.amount} on the ${e.side} side.`,
        ),
      );
    }
    return done(out);
  }
  const entries = (a.entries ?? []) as Entry[];
  const out: Feedback[] = [];
  entries.forEach((e, i) => {
    const p = entryProblem(e);
    out.push(fb(`entry-${i + 1}`, !p, 1, p ?? "Entry balances."));
  });
  const b = balances(entries);
  for (const e of c.expectedBalances as { account: string; balance: number }[]) {
    const got = b[norm(e.account)];
    out.push(
      fb(
        `bal-${e.account}`,
        got != null && near(got, e.balance, 0.5),
        2,
        got != null && near(got, e.balance, 0.5)
          ? `${e.account} balance is right.`
          : `${e.account} should have a ${e.balance >= 0 ? "debit" : "credit"} balance of ${Math.abs(e.balance)}; yours is ${got ?? "missing"}.`,
      ),
    );
  }
  if (!entries.length) out.push(fb("entries", false, 1, "Post at least one journal entry."));
  return done(out);
}

/* ---------- SKL010 business planning ---------- */
export const breakEvenUnits = (fixed: number, price: number, variable: number) =>
  price > variable ? Math.ceil(fixed / (price - variable)) : null;
export function gradeBusinessPlan(c: Cfg, a: Ans): Graded {
  const out: Feedback[] = [];
  for (const s of c.sections as {
    key: string;
    label: string;
    minWords?: number;
    points?: number;
  }[]) {
    const w = (String(a.sections?.[s.key] ?? "").match(/\b[\w'’-]+\b/g) ?? []).length,
      need = s.minWords ?? 40;
    out.push(
      fb(
        s.key,
        w >= need,
        s.points ?? 2,
        w >= need
          ? `${s.label} is developed.`
          : `${s.label} needs about ${need} words (yours: ${w})`,
        Math.min(1, w / need) * (w >= need ? 1 : 0.5),
      ),
    );
  }
  if (c.financials) {
    const f = c.financials,
      g = a.financials ?? {};
    const be = breakEvenUnits(num(g.fixedCosts), num(g.price), num(g.variableCost));
    const ok = be != null && near(num(g.breakEvenUnits), be, 1);
    out.push(
      fb(
        "break-even",
        ok,
        3,
        ok
          ? "Break-even units are consistent with your costs and price."
          : be == null
            ? "Price must be higher than variable cost per unit."
            : `With fixed costs ${g.fixedCosts}, price ${g.price} and variable cost ${g.variableCost}, break-even is ${be} units.`,
      ),
    );
    if (f.minMarginPct != null) {
      const m = num(g.price) ? ((num(g.price) - num(g.variableCost)) / num(g.price)) * 100 : NaN;
      out.push(
        fb(
          "margin",
          m >= f.minMarginPct,
          2,
          m >= f.minMarginPct
            ? "Unit margin is healthy."
            : `Unit margin is ${Number.isFinite(m) ? round(m, 1) : "n/a"}%; the brief expects at least ${f.minMarginPct}%.`,
        ),
      );
    }
  }
  return done(out);
}

/* ---------- SKL011 data analysis ---------- */
export function stat(fn: string, xs: number[], arg?: number): number {
  const s = [...xs].sort((a, b) => a - b),
    n = s.length,
    sum = s.reduce((a, b) => a + b, 0);
  switch (fn) {
    case "mean":
      return sum / n;
    case "median":
      return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
    case "min":
      return s[0];
    case "max":
      return s[n - 1];
    case "sum":
      return sum;
    case "count":
      return n;
    case "range":
      return s[n - 1] - s[0];
    case "stdev": {
      const m = sum / n;
      return Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
    }
    case "mode": {
      const c = new Map<number, number>();
      for (const x of s) c.set(x, (c.get(x) ?? 0) + 1);
      return [...c].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0][0];
    }
    case "percent_above":
      return (xs.filter((x) => x > (arg ?? 0)).length / n) * 100;
    default:
      return NaN;
  }
}
export function gradeDataAnalysis(c: Cfg, a: Ans): Graded {
  const xs = (c.dataset as unknown[]).map(Number).filter(Number.isFinite);
  return done(
    (c.questions as any[]).map((q) => {
      const want = stat(q.fn, xs, q.arg),
        got = num(a[q.id]),
        tol = q.tolerance ?? 0.01;
      const ok = near(got, want, tol, !!q.relative);
      return fb(
        q.id,
        ok,
        q.points ?? 2,
        ok
          ? "Correct."
          : Number.isFinite(got)
            ? `${q.label ?? q.id}: not quite. Re-check your ${q.fn} calculation.`
            : `${q.label ?? q.id}: give a number.`,
      );
    }),
  );
}

/* ---------- SKL012/013 programming: the spec is validated and graded from runner results; nothing is executed here ---------- */
export const LANGS = [
  "python",
  "javascript",
  "typescript",
  "java",
  "c",
  "cpp",
  "csharp",
  "sql",
] as const;
export function programmingSpecProblem(c: Cfg): string | null {
  if (!(LANGS as readonly string[]).includes(c.language)) return `Languages: ${LANGS.join(", ")}.`;
  if (!Array.isArray(c.tests) || !c.tests.length || c.tests.length > 50)
    return "Give 1 to 50 test cases.";
  const ids = new Set<string>();
  for (const t of c.tests) {
    if (!t.id || ids.has(t.id)) return "Each test needs a unique id.";
    ids.add(t.id);
    if (t.expected == null) return `Test "${t.id}" needs an expected output.`;
    if (t.weight != null && !(t.weight > 0)) return `Test "${t.id}" weight must be above 0.`;
  }
  if (c.timeoutSec != null && !(c.timeoutSec >= 1 && c.timeoutSec <= 10))
    return "Timeout is 1 to 10 seconds.";
  if (c.memoryMb != null && !(c.memoryMb >= 16 && c.memoryMb <= 512))
    return "Memory limit is 16 to 512 MB.";
  if (c.maxSourceKb != null && !(c.maxSourceKb >= 1 && c.maxSourceKb <= 200))
    return "Source limit is 1 to 200 KB.";
  return null;
}
const BANNED: Record<string, RegExp[]> = {
  python: [
    /\bimport\s+(os|subprocess|socket|ctypes)\b/,
    /\b(eval|exec|__import__)\s*\(/,
    /\bopen\s*\(/,
  ],
  javascript: [
    /\brequire\s*\(\s*["'](child_process|fs|net|http)/,
    /\bprocess\.(exit|env)/,
    /\beval\s*\(/,
    /\bnew Function\b/,
  ],
  typescript: [
    /\brequire\s*\(\s*["'](child_process|fs|net|http)/,
    /\bprocess\.(exit|env)/,
    /\beval\s*\(/,
  ],
  java: [/Runtime\.getRuntime/, /ProcessBuilder/, /System\.exit/],
  c: [/\bsystem\s*\(/, /\bfork\s*\(/],
  cpp: [/\bsystem\s*\(/, /\bfork\s*\(/],
  csharp: [/System\.Diagnostics\.Process/, /Environment\.Exit/],
  sql: [/\b(drop|alter|truncate|grant|revoke)\b/i],
};
export function staticChecks(code: string, c: Cfg) {
  const issues: string[] = [];
  if (code.length > (c.maxSourceKb ?? 50) * 1024)
    issues.push(`Source is larger than ${c.maxSourceKb ?? 50} KB.`);
  for (const re of BANNED[c.language] ?? [])
    if (re.test(code)) issues.push(`Not allowed in practice code: ${re.source.slice(0, 40)}`);
  if (c.entryPoint && !code.includes(c.entryPoint)) issues.push(`Define ${c.entryPoint}.`);
  for (const r of (c.requiredSnippets ?? []) as string[])
    if (!code.includes(r)) issues.push(`Your solution should use ${r}.`);
  return { ok: !issues.length, issues };
}
export type RunResult = {
  testId: string;
  passed: boolean;
  timeMs?: number;
  error?: string;
  stdout?: string;
};
export function gradeProgramming(c: Cfg, a: Ans): Graded {
  const st = staticChecks(String(a.code ?? ""), c);
  const results = (a.runnerResults ?? []) as RunResult[];
  const out: Feedback[] = [];
  if (!st.ok) {
    out.push(fb("static", false, 1, st.issues.join(" ")));
    for (const t of c.tests)
      out.push(fb(t.id, false, t.weight ?? 1, "Not run: fix the issues above first."));
    return done(out);
  }
  for (const t of c.tests as any[]) {
    const r = results.find((x) => x.testId === t.id);
    const w = t.weight ?? 1;
    if (!r) out.push(fb(t.id, false, w, "No runner result was reported for this test."));
    else
      out.push(
        fb(
          t.id,
          r.passed,
          w,
          t.hidden
            ? r.passed
              ? "Hidden test passed."
              : "A hidden test failed."
            : r.passed
              ? "Passed."
              : `Failed${r.error ? `: ${r.error.slice(0, 120)}` : "."}`,
        ),
      );
  }
  return done(out);
}
export const runnerPayload = (code: string, c: Cfg) => ({
  language: c.language,
  source: code,
  entryPoint: c.entryPoint ?? null,
  timeoutSec: c.timeoutSec ?? 5,
  memoryMb: c.memoryMb ?? 128,
  tests: (c.tests as any[]).map((t) => ({ id: t.id, input: t.input ?? "", expected: t.expected })),
});
export const providerProblem = (p: { name: string; endpoint: string; languages?: string[] }) => {
  if (p.name.trim().length < 2) return "Name the provider.";
  if (!/^https:\/\/[^\s]+$/.test(p.endpoint)) return "The runner endpoint must be an https URL.";
  if (p.languages?.some((l) => !(LANGS as readonly string[]).includes(l)))
    return `Languages: ${LANGS.join(", ")}.`;
  return null;
};

export function grade(kind: string, c: Cfg, a: Ans): Graded {
  switch (kind as Kind) {
    case "multiple_choice":
      return gradeMultipleChoice(c, a);
    case "matching":
      return gradeMatching(c, a);
    case "ordering":
      return gradeOrdering(c, a);
    case "fill_blank":
      return gradeFillBlank(c, a);
    case "referencing":
      return gradeReferencing(c, a);
    case "source_evaluation":
      return gradeSourceEvaluation(c, a);
    case "spreadsheet":
      return gradeSpreadsheet(c, a);
    case "word_processing":
      return gradeWordProcessing(c, a);
    case "presentation":
      return gradePresentation(c, a);
    case "accounting":
      return gradeAccounting(c, a);
    case "business_plan":
      return gradeBusinessPlan(c, a);
    case "data_analysis":
      return gradeDataAnalysis(c, a);
    case "programming":
      return gradeProgramming(c, a);
    default:
      throw new Error("Unknown activity kind.");
  }
}
export const scaled = (g: Graded, maxScore: number) =>
  round((g.max ? g.score / g.max : 0) * maxScore);

/* ---------- SKL016 attempts, SKL017 mastery, SKL018 grading, SKL019 accessibility, SKL020 reporting ---------- */
export function attemptState(
  a: { maxAttempts: number; timeLimitMins: number | null },
  past: { attemptNo: number; finalScore: number; maxScore: number; submittedAt: Date }[],
) {
  const pcts = past.map((p) => (p.maxScore ? (p.finalScore / p.maxScore) * 100 : 0));
  const best = pcts.length ? Math.max(...pcts) : null;
  const last = pcts[pcts.length - 1] ?? null;
  const trend = pcts.length >= 2 ? round(pcts[pcts.length - 1] - pcts[pcts.length - 2], 1) : null;
  return {
    used: past.length,
    left: Math.max(0, a.maxAttempts - past.length),
    canAttempt: past.length < a.maxAttempts,
    bestPct: best == null ? null : round(best, 1),
    lastPct: last == null ? null : round(last, 1),
    trend,
    nextAttemptNo: past.length + 1,
  };
}
export const elapsedProblem = (
  startedAt: Date,
  submittedAt: Date,
  limitMins: number | null,
  multiplier = 1,
) => {
  if (!limitMins) return null;
  const allowed = limitMins * multiplier * 60_000 + 30_000;
  return submittedAt.getTime() - startedAt.getTime() > allowed
    ? `The time limit of ${Math.round(limitMins * multiplier)} minutes was exceeded.`
    : null;
};
export const MASTERY_STATUS = [
  { min: 90, status: "mastered" },
  { min: 70, status: "proficient" },
  { min: 40, status: "developing" },
  { min: 0, status: "novice" },
] as const;
export function updateMastery(
  prev: { level: number; attempts: number },
  scorePct: number,
  difficulty: string,
) {
  const w = difficulty === "hard" ? 0.45 : difficulty === "easy" ? 0.25 : 0.35;
  const alpha = prev.attempts === 0 ? 1 : w;
  const level = round(prev.level * (1 - alpha) + scorePct * alpha, 1);
  const attempts = prev.attempts + 1;
  let status: string = MASTERY_STATUS.find((s) => level >= s.min)!.status;
  if (status === "mastered" && attempts < 3) status = "proficient";
  return { level, attempts, status, lastScorePct: round(scorePct, 1) };
}
export const letterBand = (pct: number) =>
  pct >= 80 ? "Distinction" : pct >= 65 ? "Credit" : pct >= 50 ? "Pass" : "Not yet";
export function finalGrade(
  auto: number,
  max: number,
  trainer?: { score: number; feedback?: string } | null,
) {
  if (!trainer) return { score: auto, source: "auto" as const, problem: null as string | null };
  if (!(trainer.score >= 0 && trainer.score <= max))
    return {
      score: auto,
      source: "auto" as const,
      problem: `The score must be between 0 and ${max}.`,
    };
  return {
    score: round(trainer.score),
    source: "trainer" as const,
    problem:
      Math.abs(trainer.score - auto) > max * 0.3 && !trainer.feedback?.trim()
        ? "A change of more than 30% of the maximum needs a feedback note."
        : null,
  };
}
export function accessAdjustments(
  p: {
    extraTimePct?: number;
    simplifiedUI?: boolean;
    captions?: boolean;
    fontSize?: string;
    reducedMotion?: boolean;
    screenReader?: boolean;
    keyboardOnly?: boolean;
  },
  timeLimitMins: number | null,
) {
  const mult = 1 + (p.extraTimePct ?? 0) / 100;
  return {
    timeLimitMins: timeLimitMins ? Math.ceil(timeLimitMins * mult) : null,
    timerVisible: !!timeLimitMins && !p.screenReader,
    timerAnnouncements: !!timeLimitMins && !!p.screenReader,
    dragDropReplacedByKeys: !!p.keyboardOnly || !!p.screenReader,
    noAnimation: !!p.reducedMotion,
    largeText: ["large", "xlarge"].includes(p.fontSize ?? ""),
    plainLayout: !!p.simplifiedUI,
    notes: [
      mult > 1 ? `Time limit extended by ${Math.round((mult - 1) * 100)}%.` : "",
      p.screenReader
        ? "Ordering and matching are answered with keyboard selects, not drag and drop."
        : "",
      p.captions ? "Any video in the activity shows captions." : "",
    ].filter(Boolean),
  };
}
export const NON_DRAG_KINDS = ["ordering", "matching"];
export function practiceReport(
  rows: {
    studentId: string;
    activityId: string;
    skill: string;
    kind: string;
    pct: number;
    submittedAt: Date;
    durationSec: number;
  }[],
) {
  const by = <K extends string>(f: (r: (typeof rows)[number]) => K) => {
    const m = new Map<K, number[]>();
    for (const r of rows) m.set(f(r), [...(m.get(f(r)) ?? []), r.pct]);
    return [...m]
      .map(([k, v]) => ({
        key: k,
        attempts: v.length,
        avgPct: round(v.reduce((a, b) => a + b, 0) / v.length, 1),
        passRatePct: round((v.filter((x) => x >= 50).length / v.length) * 100, 1),
      }))
      .sort((a, b) => b.attempts - a.attempts);
  };
  const learners = new Set(rows.map((r) => r.studentId));
  return {
    attempts: rows.length,
    learners: learners.size,
    avgPct: rows.length ? round(rows.reduce((s, r) => s + r.pct, 0) / rows.length, 1) : 0,
    avgMinutes: rows.length
      ? round(rows.reduce((s, r) => s + r.durationSec, 0) / rows.length / 60, 1)
      : 0,
    bySkill: by((r) => r.skill),
    byKind: by((r) => r.kind),
    byActivity: by((r) => r.activityId).slice(0, 20),
  };
}

/* ---------- SKL002/003 lessons (static catalogue) ---------- */
export type SkillLesson = {
  key: string;
  track: "digital_literacy" | "research" | "information_evaluation";
  title: string;
  minutes: number;
  outcomes: string[];
  sections: { heading: string; body: string }[];
  quiz: { prompt: string; options: string[]; answer: number }[];
};
export const SKILL_LESSONS: SkillLesson[] = [
  {
    key: "dl-files-folders",
    track: "digital_literacy",
    title: "Files, folders and cloud storage",
    minutes: 15,
    outcomes: [
      "Name files so they can be found",
      "Organise folders by course and term",
      "Back up work to cloud storage",
    ],
    sections: [
      {
        heading: "Name files for the future you",
        body: 'Use YYYY-MM-DD-course-task-version, for example 2026-11-08-ACC101-essay-v2. Avoid spaces and "final-final".',
      },
      {
        heading: "Folders",
        body: "One folder per course, one subfolder per assignment. Keep a Resources folder for readings.",
      },
      {
        heading: "Backups",
        body: "Keep one copy on your device and one in cloud storage. Check that the cloud copy opens before you delete anything.",
      },
    ],
    quiz: [
      {
        prompt: "Which file name will still make sense in six months?",
        options: [
          "essay final FINAL.docx",
          "2026-11-08-ACC101-essay-v2.docx",
          "new document (3).docx",
        ],
        answer: 1,
      },
      {
        prompt: "How many copies of important work should you keep?",
        options: ["One on your phone", "Two, in different places", "None; the LMS keeps it"],
        answer: 1,
      },
    ],
  },
  {
    key: "dl-online-safety",
    track: "digital_literacy",
    title: "Passwords, phishing and online safety",
    minutes: 20,
    outcomes: ["Create strong unique passwords", "Spot a phishing message", "Use two-step sign-in"],
    sections: [
      {
        heading: "Passwords",
        body: "Use a long passphrase of four or more unrelated words and a different one for each account. A password manager remembers them for you.",
      },
      {
        heading: "Phishing",
        body: "Check the sender address, hover over links before clicking and never share a password or code, even with someone claiming to be the college.",
      },
      {
        heading: "Two-step sign-in",
        body: "Turn it on for your email first: whoever controls your email can reset everything else.",
      },
    ],
    quiz: [
      {
        prompt: "A message asks you to confirm your password by replying. You should:",
        options: ["Reply quickly", "Ignore it and report it", "Send only half of it"],
        answer: 1,
      },
      {
        prompt: "Best password approach?",
        options: [
          "One strong password everywhere",
          "A different passphrase per account",
          "Your name and birth year",
        ],
        answer: 1,
      },
    ],
  },
  {
    key: "dl-communicating-online",
    track: "digital_literacy",
    title: "Professional online communication",
    minutes: 15,
    outcomes: ["Write a clear email", "Behave well in discussion forums"],
    sections: [
      {
        heading: "Email",
        body: "Use a specific subject line, greet the person by name, make one request per email and say by when you need a reply.",
      },
      {
        heading: "Forums",
        body: "Read the thread first, quote what you are answering and disagree with ideas, not people.",
      },
    ],
    quiz: [
      {
        prompt: "A good email subject line is:",
        options: ["Help!!!", "Question about ACC101 assignment 2 deadline", "(blank)"],
        answer: 1,
      },
    ],
  },
  {
    key: "rs-search-strategy",
    track: "research",
    title: "Planning a search",
    minutes: 20,
    outcomes: [
      "Break a topic into keywords",
      "Combine terms with AND, OR, NOT",
      "Use library databases as well as web search",
    ],
    sections: [
      {
        heading: "Keywords",
        body: 'List the main ideas in your question, then add synonyms for each. "Youth unemployment" also means "young people jobless".',
      },
      {
        heading: "Boolean operators",
        body: "AND narrows (youth AND unemployment), OR widens (youth OR young people), NOT removes (NOT sport).",
      },
      {
        heading: "Where to look",
        body: "Start with the library databases for peer-reviewed work, then use web search for reports and data from organisations.",
      },
    ],
    quiz: [
      {
        prompt: "Which search narrows results the most?",
        options: ["youth OR unemployment", "youth AND unemployment AND Kenya", "youth"],
        answer: 1,
      },
    ],
  },
  {
    key: "rs-notes-and-synthesis",
    track: "research",
    title: "Taking notes and synthesising sources",
    minutes: 20,
    outcomes: [
      "Record sources as you read",
      "Paraphrase without copying",
      "Compare sources by theme",
    ],
    sections: [
      {
        heading: "Record as you go",
        body: "Write the full reference for each source the moment you use it; adding them later costs more time.",
      },
      {
        heading: "Paraphrase",
        body: "Close the source, write the idea in your own words, then check you have not kept its sentence shape. Cite it anyway.",
      },
      {
        heading: "Synthesise",
        body: "Group notes by idea, not by source, and write about what the sources say together.",
      },
    ],
    quiz: [
      {
        prompt: "A paraphrase still needs:",
        options: ["No citation", "A citation", "Quotation marks"],
        answer: 1,
      },
    ],
  },
  {
    key: "ie-craap",
    track: "information_evaluation",
    title: "Judging a source with the CRAAP test",
    minutes: 20,
    outcomes: [
      "Apply currency, relevance, authority, accuracy and purpose",
      "Decide whether to cite a source",
    ],
    sections: [
      {
        heading: "Currency",
        body: "When was it published or updated? Some topics (law, technology) age fast.",
      },
      {
        heading: "Relevance",
        body: "Does it answer your question at the right depth for your assignment?",
      },
      { heading: "Authority", body: "Who wrote it, with what expertise, and who published it?" },
      {
        heading: "Accuracy",
        body: "Is it backed by evidence you can check, and do other reliable sources agree?",
      },
      {
        heading: "Purpose",
        body: "Is it there to inform, sell, persuade or entertain? Bias is not always bad, but you must notice it.",
      },
    ],
    quiz: [
      {
        prompt: "A blog post with no author, no date and an advert for a product fails mainly on:",
        options: ["Authority, currency and purpose", "Length", "Colour"],
        answer: 0,
      },
    ],
  },
  {
    key: "ie-misinformation",
    track: "information_evaluation",
    title: "Spotting misinformation",
    minutes: 15,
    outcomes: ["Trace a claim to its origin", "Recognise manipulated images and headlines"],
    sections: [
      {
        heading: "Stop, investigate, find, trace",
        body: "Pause before sharing, check who is behind the claim, look for better coverage and find the original source.",
      },
      {
        heading: "Images and headlines",
        body: "A reverse image search shows where a picture first appeared. A headline can say more than the article proves.",
      },
    ],
    quiz: [
      {
        prompt: "First step when a shocking claim reaches you?",
        options: [
          "Share it so others are warned",
          "Pause and check the source",
          "Delete your account",
        ],
        answer: 1,
      },
    ],
  },
];
export const lessonByKey = (k: string) => SKILL_LESSONS.find((l) => l.key === k);
export function gradeLessonQuiz(l: SkillLesson, answers: number[]) {
  const right = l.quiz.filter((q, i) => answers[i] === q.answer).length;
  return {
    right,
    total: l.quiz.length,
    pct: l.quiz.length ? round((right / l.quiz.length) * 100, 1) : 100,
    passed: !l.quiz.length || right / l.quiz.length >= 0.6,
  };
}
export const trackProgress = (track: string, done: string[]) => {
  const ls = SKILL_LESSONS.filter((l) => l.track === track);
  return {
    total: ls.length,
    done: ls.filter((l) => done.includes(l.key)).length,
    pct: ls.length
      ? Math.round((ls.filter((l) => done.includes(l.key)).length / ls.length) * 100)
      : 0,
    next: ls.find((l) => !done.includes(l.key))?.key ?? null,
  };
};
