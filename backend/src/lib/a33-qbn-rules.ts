// A33 cluster 5 — pure rules for question-bank analytics (reuse, exposure, discrimination, distractors, duplicates), reviews, access, import/export, bulk edits and coverage. No prisma import.
import { csvCell, toCsv } from "./a33-assignment-rules.js";
// QBN014 / QBN016
export function reuseSummary(
  uses: { assessmentId: string; courseId: string; at: Date | null; sat: number }[],
) {
  return {
    assessments: new Set(uses.map((u) => u.assessmentId)).size,
    courses: new Set(uses.map((u) => u.courseId)).size,
    sittings: uses.reduce((t, u) => t + u.sat, 0),
    lastUsedAt:
      uses
        .map((u) => u.at)
        .filter((d): d is Date => !!d)
        .sort((a, b) => b.getTime() - a.getTime())[0] ?? null,
  };
}
export const exposureRate = (sawIt: number, cohort: number) =>
  cohort > 0 ? Math.round((sawIt / cohort) * 1000) / 10 : 0;
export function exposureFlag(
  rate: number,
  cohort: number,
): "ok" | "overexposed" | "too_few_to_judge" {
  return cohort < 20 ? "too_few_to_judge" : rate > 60 ? "overexposed" : "ok";
}
// QBN019
export type Cand = { total: number; correct: boolean | null };
export function discrimination(cands: Cand[], fraction = 0.27) {
  const scored = cands.filter((c) => c.correct !== null).sort((a, b) => b.total - a.total);
  const n = scored.length;
  if (n < 10) return { n, p: null, d: null, flag: "too_few_to_judge" as const };
  const k = Math.max(1, Math.floor(n * fraction));
  const up = scored.slice(0, k),
    lo = scored.slice(n - k);
  const rate = (g: Cand[]) => g.filter((c) => c.correct).length / g.length;
  const p = scored.filter((c) => c.correct).length / n,
    d = rate(up) - rate(lo);
  const r = (x: number) => Math.round(x * 100) / 100;
  return {
    n,
    p: r(p),
    d: r(d),
    flag:
      d < 0
        ? ("negative" as const)
        : d < 0.2
          ? ("poor" as const)
          : d < 0.3
            ? ("fair" as const)
            : ("good" as const),
  };
}
// QBN020
export function distractors(
  options: string[],
  correct: string,
  picks: { answer: string; total: number }[],
  fraction = 0.27,
) {
  const norm = (s: string) => s.trim().toLowerCase();
  const n = picks.length;
  const sorted = [...picks].sort((a, b) => b.total - a.total);
  const k = Math.max(1, Math.floor(n * fraction));
  const up = sorted.slice(0, k),
    lo = sorted.slice(n - k);
  return options.map((o) => {
    const count = (g: typeof picks) => g.filter((p) => norm(p.answer) === norm(o)).length;
    const all = count(picks),
      u = count(up),
      l = count(lo);
    const isKey = norm(o) === norm(correct);
    const verdict = isKey
      ? u >= l
        ? "key_ok"
        : "key_miskeyed?"
      : n < 10
        ? "too_few_to_judge"
        : all / n < 0.05
          ? "not_functioning"
          : l >= u
            ? "functioning"
            : "attracts_strong_students";
    return {
      option: o,
      picked: all,
      upper: u,
      lower: l,
      percent: n ? Math.round((all / n) * 1000) / 10 : 0,
      isKey,
      verdict,
    };
  });
}
// QBN015
const STOP = new Set([
  "the",
  "a",
  "an",
  "of",
  "to",
  "in",
  "is",
  "and",
  "or",
  "for",
  "on",
  "what",
  "which",
  "with",
  "by",
]);
export const normalisePrompt = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
export function similarity(a: string, b: string): number {
  const A = new Set(normalisePrompt(a)),
    B = new Set(normalisePrompt(b));
  if (!A.size || !B.size) return 0;
  let i = 0;
  for (const x of A) if (B.has(x)) i++;
  return Math.round((i / (A.size + B.size - i)) * 100) / 100;
}
export function findDuplicates(
  prompt: string,
  others: { id: string; prompt: string }[],
  threshold = 0.8,
) {
  return others
    .map((o) => ({ id: o.id, prompt: o.prompt, score: similarity(prompt, o.prompt) }))
    .filter((x) => x.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}
export const isExactDuplicate = (a: string, b: string) =>
  normalisePrompt(a).join(" ") === normalisePrompt(b).join(" ");
// QBN010 / 021 / 022
export function reviewerAssignProblem(i: {
  reviewerId: string;
  authorId: string | null;
  reviewerRole: string;
  openForQuestion: number;
}): string | null {
  if (
    ![
      "TRAINER",
      "EXAMINATION_OFFICER",
      "QA_OFFICER",
      "PROGRAMME_COORDINATOR",
      "DEPARTMENT_HEAD",
      "EXTERNAL_EXAMINER",
    ].includes(i.reviewerRole)
  )
    return "Reviewers must be academic or quality staff.";
  if (i.reviewerId === i.authorId) return "A question cannot be reviewed by its author.";
  if (i.openForQuestion >= 3) return "At most three reviewers per question.";
  return null;
}
export function reviewDecisionProblem(
  a: { status: string; reviewerId: string },
  actorId: string,
  outcome: string,
  note: string | null,
): string | null {
  if (a.status !== "pending") return "This review is already done.";
  if (a.reviewerId !== actorId) return "This review is assigned to someone else.";
  if (!["approved", "changes_requested", "declined"].includes(outcome))
    return "Choose approved, changes_requested or declined.";
  if (outcome !== "approved" && (note ?? "").trim().length < 10)
    return "Say what must change (or why you decline).";
  return null;
}
export const FAIRNESS_ITEMS = [
  "no_cultural_bias",
  "no_gender_stereotype",
  "no_regional_assumption",
  "no_unneeded_idiom",
  "fair_to_all_candidates",
] as const;
export const ACCESSIBILITY_ITEMS = [
  "plain_language",
  "no_colour_only_cues",
  "alt_text_for_media",
  "readable_by_screen_reader",
  "time_allowance_reasonable",
] as const;
export function qualityReviewProblem(i: {
  kind: string;
  checklist: Record<string, boolean>;
  note: string | null;
}): { problem: string | null; outcome: "pass" | "concerns" } {
  const items =
    i.kind === "fairness"
      ? FAIRNESS_ITEMS
      : i.kind === "accessibility"
        ? ACCESSIBILITY_ITEMS
        : null;
  if (!items) return { problem: "Review kind is fairness or accessibility.", outcome: "concerns" };
  const missing = items.filter((k) => typeof i.checklist[k] !== "boolean");
  if (missing.length)
    return {
      problem: `Answer every checklist item (missing: ${missing.join(", ")}).`,
      outcome: "concerns",
    };
  const failed = items.filter((k) => i.checklist[k] === false);
  if (failed.length && (i.note ?? "").trim().length < 10)
    return { problem: `Explain the concern (${failed.join(", ")}).`, outcome: "concerns" };
  return { problem: null, outcome: failed.length ? "concerns" : "pass" };
}
// QBN030
export const BANK_LEVELS = ["view", "author", "review"] as const;
export const levelAllows = (level: string, need: "view" | "author" | "review") =>
  need === "view" || level === need;
export function accessGrantProblem(i: { level: string; granteeRole: string }): string | null {
  return !(BANK_LEVELS as readonly string[]).includes(i.level)
    ? "Level is view, author or review."
    : i.granteeRole === "STUDENT"
      ? "Students cannot be given question-bank access."
      : null;
}
// QBN025 / 026 / 027
export const IMPORT_COLUMNS = [
  "type",
  "prompt",
  "optionA",
  "optionB",
  "optionC",
  "optionD",
  "correct",
  "marks",
  "difficulty",
  "topic",
  "tags",
  "explanation",
] as const;
export const importTemplateCsv = () =>
  toCsv(
    [...IMPORT_COLUMNS],
    [
      [
        "mcq",
        "Which tool measures electrical current?",
        "Ammeter",
        "Voltmeter",
        "Ohmmeter",
        "Wattmeter",
        "A",
        1,
        "easy",
        "Measurement",
        "tools;electrical",
        "An ammeter is connected in series.",
      ],
    ],
  );
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}
export type ImportRow = {
  line: number;
  type: string;
  prompt: string;
  options: string[];
  correctAnswer: string;
  marks: number;
  difficulty: string;
  topic: string | null;
  tags: string[];
  explanation: string | null;
};
export function rowsFromCsv(text: string): {
  rows: ImportRow[];
  errors: { line: number; message: string }[];
} {
  const grid = parseCsv(text);
  if (!grid.length) return { rows: [], errors: [{ line: 1, message: "The file is empty." }] };
  const head = grid[0].map((h) => h.trim());
  const miss = ["type", "prompt", "correct"].filter((h) => !head.includes(h));
  if (miss.length)
    return {
      rows: [],
      errors: [
        { line: 1, message: `Missing column(s): ${miss.join(", ")}. Download the template.` },
      ],
    };
  if (grid.length - 1 > 500)
    return { rows: [], errors: [{ line: 1, message: "Import at most 500 questions at a time." }] };
  const rows: ImportRow[] = [],
    errors: { line: number; message: string }[] = [];
  grid.slice(1).forEach((r, i) => {
    const g = (k: string) => (r[head.indexOf(k)] ?? "").trim();
    const line = i + 2;
    const type = g("type").toLowerCase();
    const options = ["optionA", "optionB", "optionC", "optionD"].map(g).filter(Boolean);
    let correct = g("correct");
    if (type === "mcq") {
      const idx = "ABCD".indexOf(correct.toUpperCase());
      if (correct.length === 1 && idx >= 0 && options[idx]) correct = options[idx];
    }
    const marks = g("marks") === "" ? 1 : Number(g("marks"));
    if (!Number.isFinite(marks) || marks <= 0)
      return void errors.push({ line, message: "Marks must be a positive number." });
    if (!["mcq", "short_answer", "essay"].includes(type))
      return void errors.push({ line, message: "Type must be mcq, short_answer or essay." });
    if (type === "mcq" && (options.length < 2 || !options.includes(correct)))
      return void errors.push({
        line,
        message:
          "An mcq needs at least two options and a correct answer that matches one (or its letter).",
      });
    if (g("prompt").length < 8)
      return void errors.push({ line, message: "The prompt is too short." });
    rows.push({
      line,
      type,
      prompt: g("prompt"),
      options: type === "mcq" ? options : [],
      correctAnswer: correct,
      marks,
      difficulty: g("difficulty") || "medium",
      topic: g("topic") || null,
      tags: g("tags")
        .split(";")
        .map((t) => t.trim())
        .filter(Boolean),
      explanation: g("explanation") || null,
    });
  });
  const seen = new Set<string>();
  rows.forEach((r) => {
    const k = normalisePrompt(r.prompt).join(" ");
    if (seen.has(k))
      errors.push({ line: r.line, message: "This prompt repeats an earlier row in the file." });
    seen.add(k);
  });
  return { rows, errors };
}
export type ExportQ = {
  id: string;
  type: string;
  prompt: string;
  options: string[];
  correctAnswer: string | null;
  marks: number;
  difficulty: string;
  topic: string | null;
  tags: string[];
  explanation: string | null;
};
export const EXPORT_FORMATS = ["csv", "json", "gift"] as const;
const giftEsc = (s: string) => s.replace(/([~=#{}:\\])/g, "\\$1").replace(/\r?\n/g, " ");
export function exportQuestions(
  qs: ExportQ[],
  format: string,
): { contentType: string; body: string; ext: string } | null {
  if (format === "json")
    return {
      contentType: "application/json",
      ext: "json",
      body: JSON.stringify(
        qs.map(({ id: _i, ...q }) => q),
        null,
        2,
      ),
    };
  if (format === "csv")
    return {
      contentType: "text/csv",
      ext: "csv",
      body: toCsv(
        [...IMPORT_COLUMNS],
        qs.map((q) => {
          const idx = q.options.indexOf(q.correctAnswer ?? "");
          return [
            q.type,
            q.prompt,
            q.options[0] ?? "",
            q.options[1] ?? "",
            q.options[2] ?? "",
            q.options[3] ?? "",
            q.type === "mcq" && idx >= 0
              ? ("ABCD"[idx] ?? q.correctAnswer)
              : (q.correctAnswer ?? ""),
            q.marks,
            q.difficulty,
            q.topic ?? "",
            q.tags.join(";"),
            q.explanation ?? "",
          ];
        }),
      ),
    };
  if (format === "gift")
    return {
      contentType: "text/plain",
      ext: "gift",
      body: qs
        .map((q, i) =>
          q.type === "mcq"
            ? `::Q${i + 1}:: ${giftEsc(q.prompt)} {\n${q.options.map((o) => `${o === q.correctAnswer ? "=" : "~"}${giftEsc(o)}`).join("\n")}\n}`
            : q.type === "short_answer"
              ? `::Q${i + 1}:: ${giftEsc(q.prompt)} {=${giftEsc(q.correctAnswer ?? "")}}`
              : `::Q${i + 1}:: ${giftEsc(q.prompt)} {}`,
        )
        .join("\n\n"),
    };
  return null;
}
// QBN028
export type BulkChange = {
  difficulty?: string;
  topic?: string | null;
  addTags?: string[];
  removeTags?: string[];
  marks?: number;
};
export function bulkChangeProblem(c: BulkChange, count: number): string | null {
  if (count < 1 || count > 200) return "Select between 1 and 200 questions.";
  if (!Object.keys(c).length) return "Choose at least one change.";
  if (c.difficulty && !["easy", "medium", "hard"].includes(c.difficulty))
    return "Difficulty is easy, medium or hard.";
  if (c.marks !== undefined && (!Number.isFinite(c.marks) || c.marks <= 0 || c.marks > 100))
    return "Marks must be between 0 and 100.";
  return null;
}
export const applyBulkTags = (tags: string[], c: BulkChange) =>
  [...new Set([...tags, ...(c.addTags ?? [])].map((t) => t.trim().toLowerCase()).filter(Boolean))]
    .filter((t) => !(c.removeTags ?? []).map((x) => x.trim().toLowerCase()).includes(t))
    .slice(0, 20);
// QBN035
export function coverageReport(
  outcomes: { id: string; code: string }[],
  questions: { outcomeId: string | null; marks: number }[],
  minShare = 0,
) {
  const total = questions.reduce((t, q) => t + q.marks, 0);
  const rows = outcomes.map((o) => {
    const m = questions.filter((q) => q.outcomeId === o.id).reduce((t, q) => t + q.marks, 0);
    return {
      outcomeId: o.id,
      code: o.code,
      marks: m,
      sharePercent: total ? Math.round((m / total) * 1000) / 10 : 0,
    };
  });
  const uncovered = rows.filter((r) => r.marks === 0).map((r) => r.code);
  const thin = rows.filter((r) => r.marks > 0 && r.sharePercent < minShare).map((r) => r.code);
  const unlinked = questions.filter((q) => !q.outcomeId).length;
  return {
    rows,
    uncovered,
    thin,
    unlinkedQuestions: unlinked,
    ok: uncovered.length === 0 && thin.length === 0 && unlinked === 0,
  };
}
export { csvCell };
