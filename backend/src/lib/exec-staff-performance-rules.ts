// B3 DIR-017 — staff performance as aggregates, and the training plan that follows from it. Pure.
import { pct } from "./exec-math.js";
export const SMALL = 5;
export const RATINGS = [
  "outstanding",
  "exceeds",
  "meets",
  "needs_improvement",
  "unsatisfactory",
] as const;
export const THEMES = [
  { id: "leadership", label: "Leadership" },
  { id: "pedagogy", label: "Teaching practice" },
  { id: "assessment", label: "Assessment" },
  { id: "digital", label: "Digital skills" },
  { id: "compliance", label: "Compliance" },
  { id: "technical", label: "Technical skills" },
  { id: "wellbeing", label: "Wellbeing" },
] as const;
export const SOURCES = [
  { id: "appraisal", label: "From appraisals" },
  { id: "cpd_gap", label: "Gap in professional development" },
  { id: "strategic", label: "Strategic priority" },
  { id: "request", label: "Staff request" },
] as const;

export type Appraisal = { department: string; rating: string | null; score: number | null };
export type DeptLine = {
  department: string;
  appraised: number | string;
  meanScore: number | string;
  strongPct: number | string;
  weakPct: number | string;
  hidden: boolean;
};
/** A department with fewer than SMALL finalised appraisals shows no figures, so nobody can be identified from them. */
export function departmentLines(rows: Appraisal[]): DeptLine[] {
  const depts = [...new Set(rows.map((r) => r.department))].sort();
  return depts.map((department) => {
    const mine = rows.filter((r) => r.department === department);
    if (mine.length < SMALL)
      return {
        department,
        appraised: `fewer than ${SMALL}`,
        meanScore: "hidden",
        strongPct: "hidden",
        weakPct: "hidden",
        hidden: true,
      };
    const scored = mine.filter((r) => r.score !== null);
    const mean = scored.length
      ? Math.round((scored.reduce((a, r) => a + (r.score as number), 0) / scored.length) * 10) / 10
      : 0;
    const strong = mine.filter((r) => r.rating === "outstanding" || r.rating === "exceeds").length;
    const weak = mine.filter(
      (r) => r.rating === "needs_improvement" || r.rating === "unsatisfactory",
    ).length;
    return {
      department,
      appraised: mine.length,
      meanScore: mean,
      strongPct: pct(strong, mine.length),
      weakPct: pct(weak, mine.length),
      hidden: false,
    };
  });
}

export function ratingSpread(
  rows: Appraisal[],
): { rating: string; count: number | string }[] | null {
  if (rows.length < SMALL) return null;
  return RATINGS.map((rating) => {
    const n = rows.filter((r) => r.rating === rating).length;
    return { rating, count: n > 0 && n < SMALL ? `fewer than ${SMALL}` : n };
  });
}

export function planProblem(i: {
  title: string;
  theme: string;
  source: string;
  due: Date;
  now: Date;
}): string | null {
  if (i.title.trim().length < 5) return "Describe the training in at least 5 characters.";
  if (!THEMES.some((t) => t.id === i.theme)) return "Choose a theme.";
  if (!SOURCES.some((s) => s.id === i.source)) return "Choose where the need came from.";
  if (Number.isNaN(i.due.getTime()) || i.due.getTime() < i.now.getTime() - 86_400_000)
    return "Choose a due date that is today or later.";
  return null;
}

export const PLAN_FLOW: Record<string, string[]> = {
  planned: ["in_progress", "done", "cancelled"],
  in_progress: ["done", "cancelled"],
  done: [],
  cancelled: [],
};
export const moveProblem = (from: string, to: string): string | null =>
  PLAN_FLOW[from]?.includes(to)
    ? null
    : `A plan item that is ${from.replace("_", " ")} cannot become ${to.replace("_", " ")}.`;

/** Themes ranked by how many open plan items they have: where the institution is investing effort. */
export function themeLoad(
  items: { theme: string; status: string }[],
): { theme: string; label: string; open: number; done: number }[] {
  return THEMES.map((t) => ({
    theme: t.id,
    label: t.label,
    open: items.filter(
      (i) => i.theme === t.id && (i.status === "planned" || i.status === "in_progress"),
    ).length,
    done: items.filter((i) => i.theme === t.id && i.status === "done").length,
  })).sort((a, b) => b.open - a.open);
}
