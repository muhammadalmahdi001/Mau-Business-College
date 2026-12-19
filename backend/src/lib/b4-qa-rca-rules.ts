// B4 QMS-018 root-cause analysis rules. Pure.
export const CATEGORIES = [
  { id: "people", label: "People and skills" },
  { id: "process", label: "Process or procedure" },
  { id: "equipment", label: "Equipment or systems" },
  { id: "materials", label: "Materials or inputs" },
  { id: "environment", label: "Environment" },
  { id: "management", label: "Management and oversight" },
  { id: "policy", label: "Policy or rules" },
] as const;
export const METHODS = ["five_whys", "fishbone", "both"] as const;
export type Why = { question: string; answer: string };
export type Cause = { category: string; cause: string; evidence: string; isRoot: boolean };
export type Draft = {
  problem: string;
  method: string;
  whys: Why[];
  causes: Cause[];
  rootCause: string;
  rootCategory: string | null;
  verification: string;
  recurrenceRisk: string;
};
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);
/** Share of the root-cause words that already appear in the problem statement. A root cause that just restates the problem is not one. */
export function overlap(problem: string, root: string): number {
  const p = new Set(words(problem));
  const r = words(root);
  return r.length ? r.filter((w) => p.has(w)).length / r.length : 1;
}
const BLAME = [
  /human error/i,
  /careless/i,
  /\bforgot\b/i,
  /\bnegligen/i,
  /\blazy\b/i,
  /did not follow/i,
  /not careful/i,
];
/** Soft warnings: things a reviewer will push back on. They do not block saving. */
export function warnings(d: Draft): string[] {
  const w: string[] = [];
  if (BLAME.some((b) => b.test(d.rootCause)))
    w.push(
      "Blaming a person's carelessness is rarely a root cause. Ask why the process allowed the mistake.",
    );
  if (overlap(d.problem, d.rootCause) > 0.6 && d.rootCause.trim())
    w.push(
      "The root cause repeats the problem statement. Say what underlying condition produced it.",
    );
  if (
    d.recurrenceRisk === "low" &&
    d.causes.filter((c) => c.category === "management" || c.category === "policy").length
  )
    w.push("A management or policy cause usually means the risk of recurrence is not low.");
  const lens = d.whys.map((x) => x.answer.trim().toLowerCase());
  if (new Set(lens).size < lens.length) w.push("Two of the 'why' answers are identical.");
  return w;
}
/** Problems that block saving (draft) or submitting. */
export function draftProblem(d: Draft): string | null {
  if (d.problem.trim().length < 20) return "Describe the problem in at least 20 characters.";
  if (!(METHODS as readonly string[]).includes(d.method)) return "Choose a method.";
  for (const c of d.causes)
    if (!CATEGORIES.some((x) => x.id === c.category))
      return `"${c.category}" is not a cause category.`;
  if (d.rootCategory && !CATEGORIES.some((x) => x.id === d.rootCategory))
    return "Choose a category for the root cause.";
  if (!["low", "medium", "high"].includes(d.recurrenceRisk))
    return "Choose the risk of recurrence.";
  return null;
}
export function submitProblem(d: Draft): string | null {
  const base = draftProblem(d);
  if (base) return base;
  if (d.method !== "fishbone") {
    if (d.whys.length < 3) return "Five-whys needs at least three levels. Keep asking why.";
    const empty = d.whys.findIndex(
      (w) => w.question.trim().length < 5 || w.answer.trim().length < 10,
    );
    if (empty >= 0)
      return `Level ${empty + 1}: write the question and an answer of at least 10 characters.`;
  }
  if (d.method !== "five_whys") {
    if (d.causes.length < 2) return "A cause diagram needs at least two causes.";
    if (new Set(d.causes.map((c) => c.category)).size < 2)
      return "Look in at least two categories before settling on a cause.";
    const noEvid = d.causes.findIndex((c) => c.cause.trim().length < 5);
    if (noEvid >= 0) return `Cause ${noEvid + 1} needs a description.`;
  }
  if (d.rootCause.trim().length < 30) return "State the root cause in at least 30 characters.";
  if (!d.rootCategory) return "Choose the category of the root cause.";
  if (d.method !== "five_whys" && !d.causes.some((c) => c.isRoot))
    return "Mark which cause on the diagram is the root cause.";
  if (d.verification.trim().length < 20)
    return "Say how you will confirm the fix worked (at least 20 characters).";
  return null;
}
export const FLOW: Record<string, string[]> = {
  draft: ["submitted"],
  returned: ["submitted"],
  submitted: ["accepted", "returned"],
  accepted: [],
};
export const canMove = (from: string, to: string) => (FLOW[from] ?? []).includes(to);
export const codeFor = (year: number, n: number) => `RC-${year}-${String(n).padStart(4, "0")}`;
/** Where a cause category recurs across accepted analyses: the pattern view. */
export function pattern(
  rows: { rootCategory: string | null }[],
): { category: string; label: string; count: number }[] {
  return CATEGORIES.map((c) => ({
    category: c.id,
    label: c.label,
    count: rows.filter((r) => r.rootCategory === c.id).length,
  })).sort((a, b) => b.count - a.count);
}
