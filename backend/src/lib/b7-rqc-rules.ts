// B7 QMS-013 results-quality checks: statistics and rule tests over one assessment's marks. Pure (no database).

export type Flag = { rule: string; severity: "info" | "warn" | "high"; detail: string };
export type Metrics = {
  graded: number;
  ungraded: number;
  staleUngraded: number;
  mean: number | null;
  sd: number | null;
  passRate: number | null;
  passMark: number | null;
  outliers: number;
  bunching: { below: number; above: number } | null;
  dominantScore: { score: number; share: number } | null;
  markerPairs: number;
  markerGapAvg: number | null;
  markerGapOver10: number;
  secondMarkedShare: number | null;
  perfect: number;
  zeros: number;
};
export const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
export const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export function sd(xs: number[]) {
  if (xs.length < 2) return null;
  const m = avg(xs)!;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}
/** Percent scores, so assessments with different totals can be compared. */
export const pct = (score: number, total: number) => (total > 0 ? (score / total) * 100 : 0);

export function compute(i: {
  percents: number[];
  ungradedAges: number[]; // days since submission for ungraded work
  passMark: number | null;
  markerPairs: { first: number; second: number }[]; // percentages
  markedBySecond: number;
}): Metrics {
  const p = i.percents;
  const m = avg(p);
  const s = sd(p);
  const z = m !== null && s ? p.filter((x) => Math.abs((x - m) / s) > 3).length : 0;
  const counts = new Map<number, number>();
  for (const x of p) counts.set(Math.round(x), (counts.get(Math.round(x)) ?? 0) + 1);
  let dom: Metrics["dominantScore"] = null;
  for (const [score, n] of counts)
    if (!dom || n > Math.round(dom.share * p.length)) dom = { score, share: n / p.length };
  const gaps = i.markerPairs.map((x) => Math.abs(x.first - x.second));
  return {
    graded: p.length,
    ungraded: i.ungradedAges.length,
    staleUngraded: i.ungradedAges.filter((d) => d > 14).length,
    mean: m === null ? null : round(m),
    sd: s === null ? null : round(s),
    passRate:
      i.passMark === null || !p.length
        ? null
        : round((p.filter((x) => x >= i.passMark!).length / p.length) * 100),
    passMark: i.passMark,
    outliers: z,
    bunching:
      i.passMark === null
        ? null
        : {
            below: p.filter((x) => x < i.passMark! && x >= i.passMark! - 3).length,
            above: p.filter((x) => x >= i.passMark! && x < i.passMark! + 3).length,
          },
    dominantScore: dom ? { score: dom.score, share: round(dom.share, 3) } : null,
    markerPairs: gaps.length,
    markerGapAvg: gaps.length ? round(avg(gaps)!) : null,
    markerGapOver10: gaps.filter((g) => g > 10).length,
    secondMarkedShare: p.length ? round((i.markedBySecond / p.length) * 100) : null,
    perfect: p.filter((x) => x >= 100).length,
    zeros: p.filter((x) => x <= 0).length,
  };
}

export function evaluate(m: Metrics, requiresModeration: boolean): Flag[] {
  const f: Flag[] = [];
  if (m.graded + m.ungraded === 0)
    return [
      {
        rule: "no_work",
        severity: "info",
        detail: "No submissions exist for this assessment yet.",
      },
    ];
  if (m.graded < 5)
    f.push({
      rule: "small_group",
      severity: "info",
      detail: `Only ${m.graded} graded submissions; statistics are not reliable.`,
    });
  if (m.staleUngraded > 0)
    f.push({
      rule: "marking_delay",
      severity: m.staleUngraded >= 5 ? "high" : "warn",
      detail: `${m.staleUngraded} submission(s) have waited more than 14 days for a mark.`,
    });
  if (m.graded >= 5 && m.passRate !== null) {
    if (m.passRate >= 98)
      f.push({
        rule: "pass_rate_high",
        severity: "warn",
        detail: `${m.passRate}% passed. Check that the assessment discriminates.`,
      });
    if (m.passRate <= 40)
      f.push({
        rule: "pass_rate_low",
        severity: "warn",
        detail: `Only ${m.passRate}% passed. Check teaching, the paper and the marking.`,
      });
  }
  if (m.graded >= 10 && m.sd !== null && m.sd < 4)
    f.push({
      rule: "narrow_spread",
      severity: "warn",
      detail: `Marks are bunched (standard deviation ${m.sd}). Check for a lenient or non-discriminating scheme.`,
    });
  if (m.outliers > 0)
    f.push({
      rule: "outliers",
      severity: "warn",
      detail: `${m.outliers} mark(s) lie more than 3 standard deviations from the mean.`,
    });
  if (
    m.bunching &&
    m.bunching.above + m.bunching.below >= 6 &&
    m.bunching.above >= 2 * Math.max(1, m.bunching.below)
  )
    f.push({
      rule: "boundary_bunching",
      severity: "high",
      detail: `${m.bunching.above} marks sit just above the pass mark against ${m.bunching.below} just below. Marks may have been nudged over the boundary.`,
    });
  if (m.dominantScore && m.graded >= 8 && m.dominantScore.share >= 0.4)
    f.push({
      rule: "repeated_score",
      severity: "warn",
      detail: `${Math.round(m.dominantScore.share * 100)}% of candidates received ${m.dominantScore.score}%.`,
    });
  if (m.markerGapOver10 > 0)
    f.push({
      rule: "marker_disagreement",
      severity: m.markerGapOver10 >= 3 || (m.markerGapAvg ?? 0) > 8 ? "high" : "warn",
      detail: `${m.markerGapOver10} script(s) have first and second marks more than 10 points apart (average gap ${m.markerGapAvg}).`,
    });
  if (requiresModeration && m.graded >= 10 && (m.secondMarkedShare ?? 0) < 10)
    f.push({
      rule: "moderation_sample",
      severity: "high",
      detail: `Only ${m.secondMarkedShare}% of scripts were second-marked; at least 10% is expected.`,
    });
  if (m.zeros >= 3 && m.graded >= 10)
    f.push({
      rule: "many_zeros",
      severity: "info",
      detail: `${m.zeros} candidates scored zero. Confirm they attempted the paper.`,
    });
  return f;
}
export const SEVERITY_RANK = { info: 0, warn: 1, high: 2 } as const;
export function explanationProblem(text: string, severity: string) {
  const min = severity === "high" ? 40 : 15;
  return text.trim().length < min ? `Explain the finding in at least ${min} characters.` : null;
}
