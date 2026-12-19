// A34 — pure rules for the quiz cluster (QUIZ004,010,013,025,029,032,038,044,046,049,050,054,057). No prisma import: every decision is testable on its own.
import { hashSeed, mulberry32, seededShuffle } from "./quiz-scoring.js";

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const round = (n: number, d = 2) => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};

// ================================================================= QUIZ032 safe expression evaluator (no eval, no Function)
type Tok = { t: "num" | "id" | "op" | "lp" | "rp" | "comma"; v: string };
const FUNCS: Record<string, (...a: number[]) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  ln: Math.log,
  log: Math.log10,
  log10: Math.log10,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };
export const FORMULA_FUNCTIONS = Object.keys(FUNCS);

function tokenize(src: string): Tok[] {
  if (src.length > 240) throw new Error("The formula is too long (240 characters at most).");
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
      if (!m) throw new Error(`Unexpected "${c}" in the formula.`);
      out.push({ t: "num", v: m[0] });
      i += m[0].length;
      continue;
    }
    if (/[a-z_]/i.test(c)) {
      const m = /^[a-z_][a-z0-9_]*/i.exec(src.slice(i))!;
      out.push({ t: "id", v: m[0].toLowerCase() });
      i += m[0].length;
      continue;
    }
    if ("+-*/^%".includes(c)) {
      out.push({ t: "op", v: c });
      i++;
      continue;
    }
    if (c === "(") {
      out.push({ t: "lp", v: c });
      i++;
      continue;
    }
    if (c === ")") {
      out.push({ t: "rp", v: c });
      i++;
      continue;
    }
    if (c === ",") {
      out.push({ t: "comma", v: c });
      i++;
      continue;
    }
    throw new Error(`Unexpected "${c}" in the formula.`);
  }
  return out;
}

/** Evaluates + - * / % ^ , parentheses, the whitelisted functions and the variables given. Throws a readable Error otherwise. */
export function evalFormula(expr: string, vars: Record<string, number> = {}): number {
  const toks = tokenize(expr);
  let p = 0;
  let depth = 0;
  const peek = () => toks[p];
  const eat = (t?: Tok["t"], v?: string) => {
    const k = toks[p];
    if (!k || (t && k.t !== t) || (v && k.v !== v))
      throw new Error("The formula is not well formed.");
    p++;
    return k;
  };
  const expression = (): number => {
    let v = term();
    while (peek() && peek().t === "op" && (peek().v === "+" || peek().v === "-")) {
      const o = eat().v;
      const r = term();
      v = o === "+" ? v + r : v - r;
    }
    return v;
  };
  const term = (): number => {
    let v = unary();
    while (
      peek() &&
      peek().t === "op" &&
      (peek().v === "*" || peek().v === "/" || peek().v === "%")
    ) {
      const o = eat().v;
      const r = unary();
      if ((o === "/" || o === "%") && r === 0)
        throw new Error("The formula divides by zero for these values.");
      v = o === "*" ? v * r : o === "/" ? v / r : v % r;
    }
    return v;
  };
  const unary = (): number => {
    if (peek() && peek().t === "op" && (peek().v === "-" || peek().v === "+")) {
      const o = eat().v;
      const v = unary();
      return o === "-" ? -v : v;
    }
    return power();
  };
  const power = (): number => {
    const b = primary();
    if (peek() && peek().t === "op" && peek().v === "^") {
      eat();
      const e = unary();
      const r = Math.pow(b, e);
      if (!Number.isFinite(r))
        throw new Error("The formula gives a value that is not a real number.");
      return r;
    }
    return b;
  };
  const primary = (): number => {
    if (++depth > 40) throw new Error("The formula is nested too deeply.");
    const k = peek();
    if (!k) throw new Error("The formula ends unexpectedly.");
    let v: number;
    if (k.t === "num") {
      eat();
      v = Number(k.v);
    } else if (k.t === "lp") {
      eat();
      v = expression();
      eat("rp");
    } else if (k.t === "id") {
      eat();
      if (peek() && peek().t === "lp") {
        const fn = FUNCS[k.v];
        if (!fn) throw new Error(`Unknown function "${k.v}".`);
        eat("lp");
        const args: number[] = [];
        if (peek() && peek().t !== "rp") {
          args.push(expression());
          while (peek() && peek().t === "comma") {
            eat();
            args.push(expression());
          }
        }
        eat("rp");
        if (args.length === 0 || args.length > 4) throw new Error(`"${k.v}" needs 1 to 4 values.`);
        v = fn(...args);
      } else if (k.v in vars) v = vars[k.v];
      else if (k.v in CONSTS) v = CONSTS[k.v];
      else throw new Error(`Unknown variable "${k.v}".`);
    } else throw new Error("The formula is not well formed.");
    depth--;
    if (!Number.isFinite(v))
      throw new Error("The formula gives a value that is not a real number.");
    return v;
  };
  const result = expression();
  if (p !== toks.length) throw new Error("The formula is not well formed.");
  return result;
}

export type FormulaVar = { min: number; max: number; step: number };
export type FormulaConfig = {
  expr: string;
  vars: Record<string, FormulaVar>;
  tolerance?: number;
  toleranceType?: "abs" | "percent";
  unit?: string;
  decimals?: number;
};

const decimalsOf = (n: number) => {
  const s = String(n);
  const i = s.indexOf(".");
  return i < 0 ? 0 : s.length - i - 1;
};
/** One learner's variable values: stable for (seed), so take / submit / review / regrade all see the same numbers. */
export function drawFormulaVars(
  vars: Record<string, FormulaVar>,
  seed: string,
): Record<string, number> {
  const rand = mulberry32(hashSeed(seed));
  const out: Record<string, number> = {};
  for (const name of Object.keys(vars).sort()) {
    const v = vars[name];
    const steps = Math.floor((v.max - v.min) / v.step + 1e-9);
    const k = Math.floor(rand() * (steps + 1));
    out[name] = round(v.min + k * v.step, Math.max(decimalsOf(v.step), decimalsOf(v.min)));
  }
  return out;
}
export const fillPlaceholders = (prompt: string, vars: Record<string, number>) =>
  prompt.replace(/\{([a-z_][a-z0-9_]*)\}/gi, (m, n: string) =>
    n.toLowerCase() in vars ? String(vars[n.toLowerCase()]) : m,
  );
export function instantiateFormula(cfg: FormulaConfig, prompt: string, seed: string) {
  const vars = drawFormulaVars(cfg.vars, seed);
  const answer = round(evalFormula(cfg.expr, vars), cfg.decimals ?? 6);
  return {
    vars,
    answer,
    prompt: fillPlaceholders(prompt, vars),
    numeric: {
      answer,
      tolerance: cfg.tolerance ?? 0,
      toleranceType: cfg.toleranceType ?? "abs",
      unit: cfg.unit,
    },
  };
}
export function validateFormulaConfig(cfg: unknown, prompt: string): string | null {
  const c = cfg as FormulaConfig | undefined;
  if (!c || typeof c.expr !== "string" || !c.expr.trim())
    return "Write the formula that gives the correct answer.";
  if (!c.vars || typeof c.vars !== "object" || Object.keys(c.vars).length === 0)
    return "Add at least one variable with a range.";
  const names = Object.keys(c.vars);
  if (names.length > 8) return "At most eight variables per question.";
  for (const n of names) {
    const v = c.vars[n];
    if (!/^[a-z_][a-z0-9_]*$/i.test(n) || n.toLowerCase() in CONSTS || n.toLowerCase() in FUNCS)
      return `"${n}" can't be used as a variable name.`;
    if (![v?.min, v?.max, v?.step].every(Number.isFinite))
      return `Variable ${n} needs a minimum, maximum and step.`;
    if (v.step <= 0) return `The step of ${n} must be above zero.`;
    if (v.max < v.min) return `The maximum of ${n} is below its minimum.`;
    if ((v.max - v.min) / v.step > 100_000) return `The range of ${n} has too many steps.`;
  }
  const lower = names.map((n) => n.toLowerCase());
  if (new Set(lower).size !== lower.length)
    return "Variable names must differ (they are not case sensitive).";
  const used = new Set(
    [...prompt.matchAll(/\{([a-z_][a-z0-9_]*)\}/gi)].map((m) => m[1].toLowerCase()),
  );
  for (const n of used)
    if (!lower.includes(n)) return `The question text uses {${n}} but there is no such variable.`;
  for (const n of lower)
    if (!used.has(n))
      return `Variable ${n} is not used in the question text; write {${n}} where it belongs.`;
  if (c.tolerance !== undefined && (!Number.isFinite(c.tolerance) || c.tolerance < 0))
    return "Tolerance can't be negative.";
  if (c.toleranceType === "percent" && (c.tolerance ?? 0) > 100)
    return "A percentage tolerance can't exceed 100.";
  try {
    for (let i = 0; i < 25; i++) evalFormula(c.expr, drawFormulaVars(c.vars, `check:${i}`));
  } catch (e) {
    return `The formula fails for some values in your ranges: ${(e as Error).message}`;
  }
  return null;
}

// ================================================================= QUIZ025 drag-and-drop
export type DragDropConfig = {
  items: string[];
  targets: string[];
  pairs: { item: string; target: string }[];
  partialCredit?: boolean;
};
export function validateDragDrop(cfg: unknown): string | null {
  const c = cfg as DragDropConfig | undefined;
  if (!c || !Array.isArray(c.items) || !Array.isArray(c.targets) || !Array.isArray(c.pairs))
    return "Give the items, the drop targets and which item belongs where.";
  const items = c.items.map((x) => String(x).trim()),
    targets = c.targets.map((x) => String(x).trim());
  if (items.length < 2 || items.length > 12) return "Use 2 to 12 draggable items.";
  if (targets.length < 2 || targets.length > 8) return "Use 2 to 8 drop targets.";
  if (items.some((x) => !x) || targets.some((x) => !x)) return "Items and targets can't be blank.";
  if (new Set(items.map(norm)).size !== items.length)
    return "Draggable items must all be different.";
  if (new Set(targets.map(norm)).size !== targets.length)
    return "Drop targets must all be different.";
  if (c.pairs.length !== items.length) return "Every item must have exactly one correct target.";
  const seen = new Set<string>();
  const used = new Set<string>();
  for (const p of c.pairs) {
    const it = items.find((x) => norm(x) === norm(String(p.item))),
      tg = targets.find((x) => norm(x) === norm(String(p.target)));
    if (!it) return `"${p.item}" is not one of the items.`;
    if (!tg) return `"${p.target}" is not one of the targets.`;
    if (seen.has(norm(it))) return `"${it}" has two correct targets.`;
    seen.add(norm(it));
    used.add(norm(tg));
  }
  if (targets.some((t) => !used.has(norm(t))))
    return "Every target must be the right place for at least one item.";
  return null;
}
export function canonDragDrop(c: DragDropConfig): DragDropConfig {
  const items = c.items.map((x) => x.trim()),
    targets = c.targets.map((x) => x.trim());
  const pairs = c.pairs.map((p) => ({
    item: items.find((x) => norm(x) === norm(p.item))!,
    target: targets.find((x) => norm(x) === norm(p.target))!,
  }));
  return { items, targets, pairs, partialCredit: c.partialCredit !== false };
}
/** Fraction 0..1 of items dropped on their correct target. An unplaced item is wrong. Partial credit is on unless switched off. */
export function dragDropFraction(cfg: DragDropConfig, raw: string): number {
  let given: Record<string, string> = {};
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v))
      for (const [k, val] of Object.entries(v)) given[norm(k)] = norm(String(val));
  } catch {
    return 0;
  }
  const ok = cfg.pairs.filter((p) => given[norm(p.item)] === norm(p.target)).length;
  if (ok === cfg.pairs.length) return 1;
  return cfg.partialCredit === false ? 0 : ok / cfg.pairs.length;
}
export const dragDropView = (cfg: DragDropConfig, seed?: string) => ({
  items: seed ? seededShuffle(cfg.items, `${seed}:dd:i`) : cfg.items,
  targets: cfg.targets,
});

// ================================================================= QUIZ029 code questions (static scoring only; running code needs a runner)
export type CodeConfig = {
  language: string;
  starter?: string;
  tests: { name?: string; input: string; expected: string; hidden?: boolean }[];
  staticChecks?: {
    pattern: string;
    description: string;
    weight?: number;
    mustNotMatch?: boolean;
  }[];
};
export const CODE_LANGUAGES = [
  "python",
  "javascript",
  "typescript",
  "java",
  "c",
  "cpp",
  "csharp",
  "php",
  "sql",
  "go",
  "rust",
  "html",
  "bash",
] as const;
export function validateCodeConfig(cfg: unknown): string | null {
  const c = cfg as CodeConfig | undefined;
  if (!c || !CODE_LANGUAGES.includes(String(c.language).toLowerCase() as never))
    return `Choose a language: ${CODE_LANGUAGES.join(", ")}.`;
  const tests = c.tests ?? [],
    checks = c.staticChecks ?? [];
  if (tests.length === 0 && checks.length === 0)
    return "Add at least one test case or one rubric check so the answer can be marked.";
  if (tests.length > 20) return "At most 20 test cases.";
  if (checks.length > 20) return "At most 20 rubric checks.";
  for (const t of tests)
    if (typeof t.input !== "string" || typeof t.expected !== "string" || !t.expected.trim())
      return "Every test case needs an input and an expected output.";
  for (const k of checks) {
    if (!k.description?.trim()) return "Every rubric check needs a description.";
    if (!k.pattern || k.pattern.length > 200)
      return "A rubric pattern must be 1 to 200 characters.";
    try {
      new RegExp(k.pattern, "i");
    } catch {
      return `The pattern "${k.pattern}" is not a valid regular expression.`;
    }
    if (k.weight !== undefined && (!Number.isFinite(k.weight) || k.weight <= 0 || k.weight > 100))
      return "A rubric weight must be above 0 and at most 100.";
  }
  return null;
}
export type CodeSuggestion = {
  checks: { description: string; passed: boolean; weight: number }[];
  staticFraction: number | null;
  testsFraction: number | null;
  fraction: number;
  suggestedMarks: number;
  testsRun: boolean;
  note: string;
};
/** A suggestion for the human marker: rubric checks run on the SOURCE TEXT only; test cases count only when a runner supplied results. */
export function codeSuggestion(
  cfg: CodeConfig,
  source: string,
  marks: number,
  runner?: { passed: boolean }[] | null,
): CodeSuggestion {
  const text = source.slice(0, 20_000);
  const checks = (cfg.staticChecks ?? []).map((k) => {
    let hit = false;
    try {
      hit = new RegExp(k.pattern, "i").test(text);
    } catch {
      hit = false;
    }
    return {
      description: k.description,
      passed: k.mustNotMatch ? !hit : hit,
      weight: k.weight ?? 1,
    };
  });
  const totalW = checks.reduce((s, c) => s + c.weight, 0);
  const staticFraction =
    totalW > 0 ? checks.filter((c) => c.passed).reduce((s, c) => s + c.weight, 0) / totalW : null;
  const testsRun = !!runner && runner.length > 0;
  const testsFraction = testsRun ? runner!.filter((r) => r.passed).length / runner!.length : null;
  const parts = [staticFraction, testsFraction].filter((x): x is number => x !== null);
  const fraction = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
  const hasTests = (cfg.tests ?? []).length > 0;
  return {
    checks,
    staticFraction: staticFraction === null ? null : round(staticFraction),
    testsFraction: testsFraction === null ? null : round(testsFraction),
    fraction: round(fraction),
    suggestedMarks: round(marks * fraction),
    testsRun,
    note: testsRun
      ? "Rubric checks and test results combined; the marker confirms the mark."
      : hasTests
        ? "Test cases were NOT run (no code runner is configured); this suggestion uses the rubric checks only. A marker must confirm the mark."
        : "Suggestion from rubric checks only; a marker must confirm the mark.",
  };
}

// ================================================================= QUIZ004 templates
export const TEMPLATE_KEYS = [
  "instructions",
  "durationMinutes",
  "maxAttempts",
  "shuffleQuestions",
  "shuffleOptions",
  "passMarkPercent",
  "showFeedbackAfterSubmit",
  "gradingMethod",
  "questionsPerPage",
  "navigationMode",
  "markingMode",
  "resultVisibility",
  "retakeCooldownMins",
  "totalMarks",
] as const;
const ENUMS: Record<string, string[]> = {
  gradingMethod: ["HIGHEST", "AVERAGE", "LATEST", "FIRST"],
  navigationMode: ["FREE", "FORWARD_ONLY"],
  markingMode: ["IMMEDIATE", "DEFERRED"],
  resultVisibility: ["IMMEDIATE", "AFTER_CLOSE", "ON_RELEASE", "HIDDEN"],
};
const INT_RANGE: Record<string, [number, number]> = {
  durationMinutes: [1, 600],
  maxAttempts: [1, 20],
  passMarkPercent: [0, 100],
  questionsPerPage: [1, 100],
  retakeCooldownMins: [0, 10080],
  totalMarks: [1, 1000],
};
export function validateTemplateSettings(raw: unknown): {
  clean: Record<string, unknown>;
  errors: string[];
} {
  const errors: string[] = [];
  const clean: Record<string, unknown> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { clean, errors: ["Settings must be an object."] };
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(TEMPLATE_KEYS as readonly string[]).includes(k)) {
      errors.push(`"${k}" is not a setting a template can hold.`);
      continue;
    }
    if (v === null || v === undefined) continue;
    if (k === "instructions") {
      if (typeof v !== "string" || v.length > 5000)
        errors.push("Instructions must be text up to 5000 characters.");
      else clean[k] = v.trim();
    } else if (k in ENUMS) {
      if (!ENUMS[k].includes(String(v))) errors.push(`${k} must be one of ${ENUMS[k].join(", ")}.`);
      else clean[k] = String(v);
    } else if (k in INT_RANGE) {
      const [lo, hi] = INT_RANGE[k];
      if (!Number.isInteger(v) || (v as number) < lo || (v as number) > hi)
        errors.push(`${k} must be a whole number from ${lo} to ${hi}.`);
      else clean[k] = v;
    } else {
      if (typeof v !== "boolean") errors.push(`${k} must be true or false.`);
      else clean[k] = v;
    }
  }
  return { clean, errors };
}
export type BlueprintRule = { count: number; topic?: string; difficulty?: string; poolId?: string };
export function validateBlueprint(raw: unknown): { clean: BlueprintRule[]; errors: string[] } {
  const errors: string[] = [];
  const clean: BlueprintRule[] = [];
  if (raw === undefined || raw === null) return { clean, errors };
  if (!Array.isArray(raw))
    return { clean, errors: ["The question blueprint must be a list of rules."] };
  if (raw.length > 20) errors.push("At most 20 draw rules.");
  raw.forEach((r, i) => {
    const o = r as Record<string, unknown>;
    if (!Number.isInteger(o?.count) || (o.count as number) < 1 || (o.count as number) > 200)
      return void errors.push(`Rule ${i + 1}: count must be a whole number from 1 to 200.`);
    if (o.difficulty !== undefined && !["easy", "medium", "hard"].includes(String(o.difficulty)))
      return void errors.push(`Rule ${i + 1}: difficulty must be easy, medium or hard.`);
    clean.push({
      count: o.count as number,
      ...(typeof o.topic === "string" && o.topic.trim() ? { topic: o.topic.trim() } : {}),
      ...(o.difficulty ? { difficulty: String(o.difficulty) } : {}),
      ...(typeof o.poolId === "string" && o.poolId ? { poolId: o.poolId } : {}),
    });
  });
  return { clean, errors };
}
/** The Assessment columns a template sets; anything the template does not hold keeps the database default. */
export function assessmentDataFromTemplate(
  settings: Record<string, unknown>,
  blueprint: BlueprintRule[],
) {
  const s = validateTemplateSettings(settings).clean;
  return {
    ...s,
    ...(blueprint.length ? { randomRules: blueprint } : {}),
    totalMarks: (s.totalMarks as number | undefined) ?? 100,
  };
}

// ================================================================= QUIZ010 diagnostic
export type OutcomeInput = {
  questionId: string;
  key: string | null;
  label?: string | null;
  maxMarks: number;
  marksAwarded: number | null;
};
export function diagnosticByOutcome(rows: OutcomeInput[], weakBelowPct = 60) {
  const groups = new Map<
    string,
    { key: string; label: string; earned: number; max: number; questions: number }
  >();
  for (const r of rows) {
    const key = r.key ?? "unclassified";
    const g = groups.get(key) ?? {
      key,
      label: r.label ?? (r.key ? r.key : "Not linked to an outcome"),
      earned: 0,
      max: 0,
      questions: 0,
    };
    g.earned += Math.max(0, r.marksAwarded ?? 0);
    g.max += r.maxMarks;
    g.questions++;
    groups.set(key, g);
  }
  const outcomes = [...groups.values()]
    .map((g) => {
      const pct = g.max > 0 ? round((g.earned / g.max) * 100, 1) : 0;
      return { ...g, earned: round(g.earned), percent: pct, weak: pct < weakBelowPct };
    })
    .sort((a, b) => a.percent - b.percent || a.key.localeCompare(b.key));
  return {
    outcomes,
    weak: outcomes.filter((o) => o.weak).map((o) => o.key),
    strong: outcomes.filter((o) => !o.weak).map((o) => o.key),
  };
}
export function validateWeakThreshold(n: unknown): string | null {
  return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 99
    ? null
    : "The weak-outcome threshold must be a whole percentage from 1 to 99.";
}

// ================================================================= QUIZ013 pools
export function validatePool(
  name: string,
  questionIds: string[],
  unitQuestionIds: Set<string>,
): string | null {
  if (!name.trim() || name.trim().length > 80) return "A pool needs a name of up to 80 characters.";
  if (questionIds.length < 1) return "Add at least one question to the pool.";
  if (questionIds.length > 1000) return "A pool holds at most 1000 questions.";
  if (new Set(questionIds).size !== questionIds.length)
    return "A question is listed twice in the pool.";
  const foreign = questionIds.filter((q) => !unitQuestionIds.has(q));
  return foreign.length
    ? `${foreign.length} question(s) are not in this unit's bank (or are archived): ${foreign.slice(0, 3).join(", ")}${foreign.length > 3 ? "…" : ""}.`
    : null;
}
/** How many questions each rule could draw given pool membership (so an author sees a shortfall before students do). */
export function poolShortfalls(
  rules: BlueprintRule[],
  pools: Map<string, Set<string>>,
  questions: { id: string; topic?: string | null; difficulty?: string | null }[],
) {
  const taken = new Set<string>();
  const out: { rule: number; wanted: number; available: number; reason?: string }[] = [];
  rules.forEach((r, i) => {
    if (r.poolId && !pools.has(r.poolId))
      return void out.push({ rule: i, wanted: r.count, available: 0, reason: "pool not found" });
    const cands = questions.filter(
      (q) =>
        !taken.has(q.id) &&
        (!r.poolId || pools.get(r.poolId)!.has(q.id)) &&
        (!r.topic || norm(q.topic ?? "") === norm(r.topic)) &&
        (!r.difficulty || norm(q.difficulty ?? "") === norm(r.difficulty)),
    );
    const got = cands.slice(0, r.count);
    got.forEach((q) => taken.add(q.id));
    if (got.length < r.count) out.push({ rule: i, wanted: r.count, available: got.length });
  });
  return out;
}

// ================================================================= QUIZ038 / QUIZ044 review policy + feedback timing
export type ReviewPolicy = {
  showAnswers: "never" | "after_attempt" | "after_close";
  showScore: boolean;
  showFeedback: boolean;
  releaseAt: Date | null;
};
export const SHOW_ANSWERS = ["never", "after_attempt", "after_close"] as const;
export function validateReviewPolicy(
  p: { showAnswers?: string; showScore?: boolean; showFeedback?: boolean; releaseAt?: Date | null },
  closesAt: Date | null,
): string | null {
  if (p.showAnswers !== undefined && !(SHOW_ANSWERS as readonly string[]).includes(p.showAnswers))
    return `showAnswers must be one of ${SHOW_ANSWERS.join(", ")}.`;
  if (p.releaseAt && closesAt && p.showAnswers === "after_close" && p.releaseAt < closesAt)
    return "Feedback can't be released before the quiz closes when answers are shown after close.";
  if (p.showScore === false && p.showAnswers && p.showAnswers !== "never")
    return "Answers can't be shown while the score is hidden; hide answers too or show the score.";
  return null;
}
export type FeedbackVisibility = {
  score: boolean;
  answers: boolean;
  feedback: boolean;
  reason: string | null;
};
/** QUIZ044: pure. `releaseAt` holds back answers and written feedback; the score follows showScore alone. */
export function feedbackVisible(
  policy: ReviewPolicy | null,
  now: Date,
  ctx: { closesAt: Date | null },
): FeedbackVisibility {
  if (!policy) return { score: true, answers: true, feedback: true, reason: null };
  const released = !policy.releaseAt || now >= policy.releaseAt;
  const afterClose =
    policy.showAnswers === "after_close" ? !ctx.closesAt || now > ctx.closesAt : true;
  const answers = policy.showAnswers !== "never" && released && afterClose && policy.showScore;
  const feedback = policy.showFeedback && released && policy.showScore && afterClose;
  const reason =
    policy.showAnswers === "never"
      ? "Answers are not shown for this quiz."
      : !released
        ? `Feedback is released on ${policy.releaseAt!.toISOString()}.`
        : !afterClose
          ? "Answers appear once the quiz closes."
          : null;
  return { score: policy.showScore, answers, feedback, reason };
}
/** Removes the written explanations a policy withholds from review items. */
export function redactReview<
  T extends {
    explanation?: unknown;
    answerFeedback?: unknown;
    incorrectExplanation?: unknown;
    markerFeedback?: unknown;
  },
>(items: T[] | null, vis: FeedbackVisibility): T[] | null {
  if (!items) return items;
  if (!vis.answers) return null;
  return vis.feedback
    ? items
    : items.map((i) => ({
        ...i,
        explanation: null,
        answerFeedback: null,
        incorrectExplanation: null,
        markerFeedback: null,
      }));
}

// ================================================================= QUIZ046 grade boundaries
export type Band = { label: string; min: number; max: number };
export function validateBands(raw: unknown): { bands: Band[]; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(raw) || raw.length < 2)
    return { bands: [], errors: ["Define at least two bands."] };
  if (raw.length > 12) return { bands: [], errors: ["At most 12 bands."] };
  const bands = raw.map((b) => ({
    label: String((b as Band)?.label ?? "").trim(),
    min: Number((b as Band)?.min),
    max: Number((b as Band)?.max),
  }));
  for (const b of bands) {
    if (!b.label || b.label.length > 30)
      errors.push("Every band needs a label of up to 30 characters.");
    if (!Number.isFinite(b.min) || !Number.isFinite(b.max))
      errors.push(`Band "${b.label}" needs numeric limits.`);
    else if (b.min < 0 || b.max > 100 || b.min >= b.max)
      errors.push(`Band "${b.label}" must satisfy 0 ≤ from < to ≤ 100.`);
  }
  if (errors.length) return { bands: [], errors };
  const sorted = bands.slice().sort((a, b) => a.min - b.min);
  if (new Set(sorted.map((b) => norm(b.label))).size !== sorted.length)
    errors.push("Band labels must all be different.");
  if (sorted[0].min !== 0) errors.push("The lowest band must start at 0%.");
  if (sorted[sorted.length - 1].max !== 100) errors.push("The highest band must end at 100%.");
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].min < sorted[i - 1].max)
      errors.push(`Bands "${sorted[i - 1].label}" and "${sorted[i].label}" overlap.`);
    else if (sorted[i].min > sorted[i - 1].max)
      errors.push(
        `There is a gap between "${sorted[i - 1].label}" and "${sorted[i].label}" (${sorted[i - 1].max}% to ${sorted[i].min}%).`,
      );
  }
  return { bands: errors.length ? [] : sorted, errors };
}
/** Bands are half-open [from, to) except the top band, which includes 100%. */
export function bandFor(percent: number, bands: Band[]): Band | null {
  if (!bands.length || !Number.isFinite(percent)) return null;
  const p = Math.min(100, Math.max(0, percent));
  const sorted = bands.slice().sort((a, b) => a.min - b.min);
  return (
    sorted.find((b, i) => p >= b.min && (p < b.max || (i === sorted.length - 1 && p <= b.max))) ??
    null
  );
}

// ================================================================= QUIZ049 time per question
export const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quantile = (xs: number[], q: number) => {
  const s = xs.slice().sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos),
    hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
};
export const MAX_DELTA_SECONDS = 3600;
/** Clamps what a client claims it spent since the last save; drops unknown questions and nonsense. */
export function cleanTimings(
  raw: Record<string, number>,
  validIds: Set<string>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [q, s] of Object.entries(raw))
    if (validIds.has(q) && Number.isFinite(s) && s > 0)
      out[q] = Math.min(MAX_DELTA_SECONDS, round(s, 1));
  return out;
}
export function timingAnalysis(
  rows: { questionId: string; studentUserId: string; seconds: number }[],
  minSample = 5,
) {
  const by = new Map<string, { studentUserId: string; seconds: number }[]>();
  for (const r of rows) by.set(r.questionId, [...(by.get(r.questionId) ?? []), r]);
  return [...by.entries()]
    .map(([questionId, rs]) => {
      const xs = rs.map((r) => r.seconds);
      const med = median(xs);
      if (rs.length < minSample)
        return {
          questionId,
          n: rs.length,
          medianSeconds: round(med, 1),
          meanSeconds: round(xs.reduce((a, b) => a + b, 0) / xs.length, 1),
          longOutliers: 0,
          rushed: 0,
          verdict: "too_few_to_judge" as const,
        };
      const q1 = quantile(xs, 0.25),
        q3 = quantile(xs, 0.75),
        iqr = q3 - q1;
      const hi = q3 + 1.5 * Math.max(iqr, 1);
      const long = xs.filter((x) => x > hi).length,
        rushed = xs.filter((x) => x < med * 0.15).length;
      const verdict =
        med > 240
          ? "slow_question"
          : med < 8
            ? "possibly_trivial_or_skipped"
            : long / rs.length > 0.15
              ? "many_stall"
              : rushed / rs.length > 0.3
                ? "often_rushed"
                : "typical";
      return {
        questionId,
        n: rs.length,
        medianSeconds: round(med, 1),
        meanSeconds: round(xs.reduce((a, b) => a + b, 0) / xs.length, 1),
        longOutliers: long,
        rushed,
        verdict,
      };
    })
    .sort((a, b) => b.medianSeconds - a.medianSeconds);
}

// ================================================================= QUIZ050 misconceptions
export function validateMisconceptions(m: unknown, options: string[]): string | null {
  if (m === undefined || m === null) return null;
  if (typeof m !== "object" || Array.isArray(m))
    return "Misconception tags must be a map of option → description.";
  for (const [opt, text] of Object.entries(m as Record<string, unknown>)) {
    if (!options.some((o) => norm(o) === norm(opt))) return `"${opt}" is not one of the options.`;
    if (typeof text !== "string" || !text.trim() || text.length > 200)
      return "Each misconception needs a short description (up to 200 characters).";
  }
  return null;
}
export function misconceptionTally(
  questions: {
    id: string;
    type: string;
    correct: string[];
    misconceptions: Record<string, string>;
  }[],
  picks: { questionId: string; answer: string }[],
) {
  const qs = new Map(questions.map((q) => [q.id, q]));
  const tally = new Map<
    string,
    { misconception: string; count: number; questionIds: Set<string> }
  >();
  let wrong = 0,
    tagged = 0;
  for (const p of picks) {
    const q = qs.get(p.questionId);
    if (!q) continue;
    let chosen: string[] = [p.answer];
    if (q.type === "mcq_multi") {
      try {
        const v = JSON.parse(p.answer);
        chosen = Array.isArray(v) ? v.map(String) : [];
      } catch {
        chosen = [];
      }
    }
    const correct = new Set(q.correct.map(norm));
    const map = new Map(Object.entries(q.misconceptions).map(([k, v]) => [norm(k), v]));
    for (const c of chosen) {
      if (correct.has(norm(c))) continue;
      wrong++;
      const m = map.get(norm(c));
      if (!m) continue;
      tagged++;
      const t = tally.get(m) ?? { misconception: m, count: 0, questionIds: new Set<string>() };
      t.count++;
      t.questionIds.add(q.id);
      tally.set(m, t);
    }
  }
  const list = [...tally.values()]
    .map((t) => ({
      misconception: t.misconception,
      count: t.count,
      share: wrong ? round((t.count / wrong) * 100, 1) : 0,
      questions: [...t.questionIds],
    }))
    .sort((a, b) => b.count - a.count);
  return {
    wrongPicks: wrong,
    taggedPicks: tagged,
    untaggedPicks: wrong - tagged,
    misconceptions: list,
  };
}

// ================================================================= QUIZ054 accessibility
export type AccessPrefs = {
  reader: boolean;
  largeText: boolean;
  reducedMotion: boolean;
  highContrast: boolean;
};
export const NO_PREFS: AccessPrefs = {
  reader: false,
  largeText: false,
  reducedMotion: false,
  highContrast: false,
};
export function mergeAccessibility(
  pref: Partial<AccessPrefs> | null,
  acc: { extraTimeMinutes: number; status: string; notes?: string | null } | null,
  durationMinutes: number | null,
) {
  const extra = acc && acc.status === "approved" ? Math.max(0, acc.extraTimeMinutes) : 0;
  return {
    ...NO_PREFS,
    ...(pref ?? {}),
    extraTimeMinutes: extra,
    durationMinutes,
    effectiveDurationMinutes: durationMinutes ? durationMinutes + extra : null,
    accommodationNote: acc && acc.status === "approved" ? (acc.notes ?? null) : null,
    questionsPerPageHint: pref?.largeText ? 1 : null,
  };
}
export function validatePrefs(raw: Record<string, unknown>): {
  clean: Partial<AccessPrefs>;
  errors: string[];
} {
  const clean: Partial<AccessPrefs> = {};
  const errors: string[] = [];
  for (const [k, v] of Object.entries(raw)) {
    if (!(k in NO_PREFS)) {
      errors.push(`"${k}" is not an accessibility option.`);
      continue;
    }
    if (typeof v !== "boolean") errors.push(`${k} must be true or false.`);
    else (clean as Record<string, boolean>)[k] = v;
  }
  return { clean, errors };
}

// ================================================================= QUIZ057 network disconnection
export const HEARTBEAT_SECONDS = 20;
export type ConnPolicy = {
  dropAfterSeconds: number;
  graceSecondsPerDrop: number;
  maxTotalGraceSeconds: number;
};
export const DEFAULT_CONN_POLICY: ConnPolicy = {
  dropAfterSeconds: HEARTBEAT_SECONDS * 3,
  graceSecondsPerDrop: 180,
  maxTotalGraceSeconds: 600,
};
export type ConnEvent = {
  kind: string;
  at: Date;
  meta?: { gapSeconds?: number; graceSeconds?: number } | null;
};
/** A beat that arrives after a long silence is a restored connection: how long was the gap and how much time is given back. */
export function classifyBeat(
  lastBeatAt: Date | null,
  now: Date,
  policy: ConnPolicy = DEFAULT_CONN_POLICY,
  usedGraceSeconds = 0,
) {
  if (!lastBeatAt) return { dropped: false, gapSeconds: 0, graceSeconds: 0 };
  const gap = Math.max(0, Math.round((now.getTime() - lastBeatAt.getTime()) / 1000));
  if (gap <= policy.dropAfterSeconds) return { dropped: false, gapSeconds: gap, graceSeconds: 0 };
  const grace = Math.max(
    0,
    Math.min(gap, policy.graceSecondsPerDrop, policy.maxTotalGraceSeconds - usedGraceSeconds),
  );
  return { dropped: true, gapSeconds: gap, graceSeconds: grace };
}
export function connectionSummary(events: ConnEvent[]) {
  const drops = events.filter((e) => e.kind === "restored");
  const grace = drops.reduce((s, e) => s + (e.meta?.graceSeconds ?? 0), 0);
  return {
    drops: drops.length,
    totalGapSeconds: drops.reduce((s, e) => s + (e.meta?.gapSeconds ?? 0), 0),
    graceSeconds: grace,
    lastBeatAt:
      events
        .filter((e) => e.kind === "heartbeat" || e.kind === "restored")
        .map((e) => e.at)
        .sort((a, b) => b.getTime() - a.getTime())[0] ?? null,
  };
}
/** Auto-submit must not fire while the learner is inside an active grace window (a drop just happened and no beat has followed yet). */
export function insideGrace(
  events: ConnEvent[],
  now: Date,
  policy: ConnPolicy = DEFAULT_CONN_POLICY,
): boolean {
  const s = connectionSummary(events);
  if (!s.lastBeatAt) return false;
  const silent = (now.getTime() - s.lastBeatAt.getTime()) / 1000;
  const used = s.graceSeconds;
  return (
    silent > policy.dropAfterSeconds &&
    silent <=
      policy.dropAfterSeconds +
        Math.max(0, Math.min(policy.graceSecondsPerDrop, policy.maxTotalGraceSeconds - used))
  );
}
