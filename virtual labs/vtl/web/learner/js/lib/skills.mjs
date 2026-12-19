// Pure scoring helpers for the skills map. No DOM, so they can be unit tested in Node.
// A lab's score blends three things the learner has actually done:
//   coverage = share of the lab's features tried            (weight 0.5)
//   depth    = how much they practise, 2 runs per feature = full marks (weight 0.2)
//   quiz     = average best quiz score for tracks in the lab (weight 0.3; left out if no quiz taken)
// When there is no quiz score the other two are re-weighted so a lab is not marked down for a quiz
// that does not exist or has not been tried.
export const WEIGHTS = { coverage: 0.5, depth: 0.2, quiz: 0.3 };

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function depthScore(runs, total) {
  return total > 0 ? clamp((runs / (total * 2)) * 100, 0, 100) : 0;
}

export function compositeSkill({ coverage, depth, quiz }) {
  const parts = [
    ["coverage", coverage],
    ["depth", depth],
  ];
  if (quiz !== null && quiz !== undefined) parts.push(["quiz", quiz]);
  const wsum = parts.reduce((n, [k]) => n + WEIGHTS[k], 0);
  return Math.round(parts.reduce((n, [k, v]) => n + WEIGHTS[k] * v, 0) / wsum);
}

/** Average of the best quiz scores for each lab, from the /quizzes payload. */
export function quizByLab(quizzes) {
  const sums = {};
  for (const q of quizzes) {
    if (q.kind !== "track" || q.best === null) continue;
    for (const lab of q.labs) (sums[lab] ||= []).push(q.best);
  }
  return Object.fromEntries(
    Object.entries(sums).map(([lab, v]) => [lab, v.reduce((a, b) => a + b, 0) / v.length]),
  );
}

export function skillRows(labs, quizzes) {
  const qb = quizByLab(quizzes);
  return labs
    .map((l) => {
      const coverage = l.total ? (l.tried / l.total) * 100 : 0;
      const depth = depthScore(l.runs, l.total);
      const quiz = qb[l.lab] ?? null;
      return {
        lab: l.lab,
        total: l.total,
        tried: l.tried,
        runs: l.runs,
        coverage,
        depth,
        quiz,
        score: compositeSkill({ coverage, depth, quiz }),
      };
    })
    .sort((a, b) => b.score - a.score || a.lab.localeCompare(b.lab));
}

export const band = (score) =>
  score >= 80
    ? "Strong"
    : score >= 55
      ? "Solid"
      : score >= 25
        ? "Developing"
        : score > 0
          ? "Started"
          : "Not started";
