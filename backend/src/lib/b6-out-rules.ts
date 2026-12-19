// B6 ATT-016 placement outcome reports: aggregation rules with small-cell suppression. Pure.
export const MIN_CELL = 5;
export type Row = {
  programme: string;
  intake: string;
  employer: string;
  status: string;
  hours: number | null;
  daysAbsent: number | null;
  outcome: string | null;
  feedbackMean: number | null;
  weeksSubmitted: number;
  weeksSigned: number;
  weeksTotal: number;
  competent: number;
  competencies: number;
};
export type Group = {
  key: string;
  n: number;
  hidden: boolean;
  completedPct: number | null;
  concernsPct: number | null;
  avgHours: number | null;
  avgAbsent: number | null;
  avgFeedback: number | null;
  signOffPct: number | null;
  competentPct: number | null;
};
const avg = (xs: number[]) =>
  xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
export function group(rows: Row[], keyOf: (r: Row) => string): Group[] {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = keyOf(r);
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m.entries()]
    .map(([key, rs]) => {
      if (rs.length < MIN_CELL)
        return {
          key,
          n: rs.length,
          hidden: true,
          completedPct: null,
          concernsPct: null,
          avgHours: null,
          avgAbsent: null,
          avgFeedback: null,
          signOffPct: null,
          competentPct: null,
        };
      const done = rs.filter((r) => r.outcome);
      const wk = rs.reduce((a, r) => a + r.weeksSubmitted, 0);
      const comp = rs.reduce((a, r) => a + r.competencies, 0);
      return {
        key,
        n: rs.length,
        hidden: false,
        completedPct: pct(
          done.filter((r) => r.outcome === "completed" || r.outcome === "completed_with_concerns")
            .length,
          done.length,
        ),
        concernsPct: pct(done.filter((r) => r.outcome !== "completed").length, done.length),
        avgHours: avg(rs.flatMap((r) => (r.hours == null ? [] : [r.hours]))),
        avgAbsent: avg(rs.flatMap((r) => (r.daysAbsent == null ? [] : [r.daysAbsent]))),
        avgFeedback: avg(rs.flatMap((r) => (r.feedbackMean == null ? [] : [r.feedbackMean]))),
        signOffPct: pct(
          rs.reduce((a, r) => a + r.weeksSigned, 0),
          wk,
        ),
        competentPct: pct(
          rs.reduce((a, r) => a + r.competent, 0),
          comp,
        ),
      };
    })
    .sort((a, b) => b.n - a.n);
}
export const headline = (rows: Row[]) => ({
  placements: rows.length,
  completed: rows.filter((r) => r.status === "completed").length,
  terminated: rows.filter((r) => r.status === "terminated").length,
  active: rows.filter((r) => r.status === "active").length,
  pending: rows.filter((r) => r.status === "pending").length,
});
export const csvCell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (head: string[], rows: (string | number | null)[][]) =>
  [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
