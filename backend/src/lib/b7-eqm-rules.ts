// B7 QMS-027 equality monitoring: declaration options, group rates, the four-fifths disparity test, small-group suppression. Pure.
export const GENDERS = [
  { id: "female", label: "Female" },
  { id: "male", label: "Male" },
  { id: "another", label: "Another description" },
  { id: "prefer_not", label: "I would rather not say" },
] as const;
export const DISABILITY = [
  { id: "yes", label: "Yes" },
  { id: "no", label: "No" },
  { id: "prefer_not", label: "I would rather not say" },
] as const;
export const MIN_GROUP = 10;
export const MIN_COVERAGE = 60;
export const RATIO_LIMIT = 0.8;
export const METRICS = [
  { id: "retention", label: "Still studying or graduated (not withdrawn or excluded)" },
  { id: "pass_rate", label: "Units passed, of units finished" },
  { id: "completion", label: "Units finished, of units started" },
] as const;

export function declarationProblem(
  gender: string,
  disability: string,
  consent: boolean,
): string | null {
  if (!consent)
    return "Tick the box to confirm you agree to this information being used in anonymous totals.";
  if (!GENDERS.some((g) => g.id === gender))
    return "Choose an option for gender, or “I would rather not say”.";
  if (!DISABILITY.some((d) => d.id === disability))
    return "Choose an option for disability, or “I would rather not say”.";
  return null;
}
export type Person = {
  gender: string | null;
  disability: string | null;
  kept: boolean;
  started: number;
  finished: number;
  passed: number;
};
export type Group = { label: string; n: number; rate: number | null; shown: boolean };
export type Gap = {
  metric: string;
  characteristic: string;
  group: string;
  reference: string;
  ratio: number;
  groupRate: number;
  referenceRate: number;
};

const GROUPS: Record<string, { id: string; label: string }[]> = {
  gender: GENDERS.filter((g) => g.id !== "prefer_not").map((g) => ({ id: g.id, label: g.label })),
  disability: [
    { id: "yes", label: "Disabled" },
    { id: "no", label: "Not disabled" },
  ],
};
function rateOf(metric: string, ps: Person[]): { n: number; rate: number | null } {
  if (metric === "retention")
    return {
      n: ps.length,
      rate: ps.length
        ? Math.round((ps.filter((p) => p.kept).length / ps.length) * 1000) / 10
        : null,
    };
  const started = ps.reduce((a, p) => a + p.started, 0);
  const finished = ps.reduce((a, p) => a + p.finished, 0);
  const passed = ps.reduce((a, p) => a + p.passed, 0);
  if (metric === "pass_rate")
    return {
      n: ps.filter((p) => p.finished > 0).length,
      rate: finished ? Math.round((passed / finished) * 1000) / 10 : null,
    };
  return {
    n: ps.filter((p) => p.started > 0).length,
    rate: started ? Math.round((finished / started) * 1000) / 10 : null,
  };
}
export function analyse(people: Person[], totalStudents: number) {
  const declared = people.filter((p) => p.gender !== null || p.disability !== null).length;
  const coverage = totalStudents ? Math.round((declared / totalStudents) * 100) : 0;
  const out: { metric: string; characteristic: string; groups: Group[]; gap: Gap | null }[] = [];
  for (const m of METRICS)
    for (const [ch, defs] of Object.entries(GROUPS)) {
      const groups: Group[] = defs.map((d) => {
        const ps = people.filter((p) => (ch === "gender" ? p.gender : p.disability) === d.id);
        const r = rateOf(m.id, ps);
        const shown = r.n >= MIN_GROUP;
        return { label: d.label, n: shown ? r.n : 0, rate: shown ? r.rate : null, shown };
      });
      const usable = groups.filter((g) => g.shown && g.rate !== null);
      let gap: Gap | null = null;
      if (usable.length >= 2) {
        const ref = [...usable].sort((a, b) => b.rate! - a.rate!)[0];
        for (const g of usable) {
          if (g === ref || ref.rate! <= 0) continue;
          const ratio = Math.round((g.rate! / ref.rate!) * 100) / 100;
          if (ratio < RATIO_LIMIT && (!gap || ratio < gap.ratio))
            gap = {
              metric: m.id,
              characteristic: ch,
              group: g.label,
              reference: ref.label,
              ratio,
              groupRate: g.rate!,
              referenceRate: ref.rate!,
            };
        }
      }
      out.push({ metric: m.id, characteristic: ch, groups, gap });
    }
  return { coverage, declared, reliable: coverage >= MIN_COVERAGE, results: out };
}
export function actionProblem(i: {
  finding: string;
  action: string;
  dueAt: Date;
  now: Date;
}): string | null {
  if (i.finding.trim().length < 20) return "Describe the gap in at least 20 characters.";
  if (i.action.trim().length < 25) return "Describe the action in at least 25 characters.";
  if (i.dueAt.getTime() < i.now.getTime()) return "The due date must be in the future.";
  if (i.dueAt.getTime() > i.now.getTime() + 365 * 86_400_000)
    return "Set a due date within a year.";
  return null;
}
