import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const RANGES = [
  [0, 59, "minute"],
  [0, 23, "hour"],
  [1, 31, "day-of-month"],
  [1, 12, "month"],
  [0, 6, "day-of-week"],
];
export const parseField = (s, [lo, hi, name]) => {
  const out = new Set();
  for (const part of s.split(",")) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    need(m, `cron ${name}: bad token "${part}"`);
    let a, b;
    if (m[1] === "*") [a, b] = [lo, hi];
    else if (m[1].includes("-")) [a, b] = m[1].split("-").map(Number);
    else {
      a = +m[1];
      b = m[2] ? hi : a;
    }
    need(a >= lo && b <= hi && a <= b, `cron ${name}: ${part} outside ${lo}-${hi}`);
    const step = m[2] ? +m[2] : 1;
    need(step >= 1, `cron ${name}: step must be >= 1`);
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out;
};
export const nextRuns = (expr, from, count) => {
  const p = expr.trim().split(/\s+/);
  need(p.length === 5, "cron needs 5 fields: minute hour day-of-month month day-of-week");
  const F = p.map((x, k) => parseField(x, RANGES[k])),
    domStar = p[2] === "*",
    dowStar = p[4] === "*",
    out = [];
  const t = new Date(from);
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(t.getUTCMinutes() + 1);
  let guard = 0;
  while (out.length < count && guard++ < 600000) {
    const dayOk =
      domStar && dowStar
        ? true
        : domStar
          ? F[4].has(t.getUTCDay())
          : dowStar
            ? F[2].has(t.getUTCDate())
            : F[2].has(t.getUTCDate()) || F[4].has(t.getUTCDay());
    if (
      F[3].has(t.getUTCMonth() + 1) &&
      dayOk &&
      F[1].has(t.getUTCHours()) &&
      F[0].has(t.getUTCMinutes())
    )
      out.push(new Date(t));
    t.setUTCMinutes(t.getUTCMinutes() + 1);
  }
  return out;
};
export default svc({
  id: "AUT-101",
  lab: "AUTLAB",
  title: "Cron expression parser & next-run calculator",
  summary:
    "Parses 5-field cron expressions (lists, ranges, steps, day-of-month/day-of-week OR semantics), explains each field and computes the next N run times, so scheduled jobs can be configured and checked before they are enabled.",
  fields: [
    f("expression", "text", "*/15 8-17 * * 1-5"),
    f("from", "text", "2026-10-26T12:00:00Z"),
    f("count", "number", 5),
  ],
  run(i) {
    need(i.count >= 1 && i.count <= 50, "count 1-50");
    const from = new Date(i.from);
    need(!Number.isNaN(+from), "from must be an ISO date-time");
    const p = i.expression.trim().split(/\s+/);
    need(p.length === 5, "cron needs 5 fields");
    const F = p.map((x, k) => [...parseField(x, RANGES[k])]),
      runs = nextRuns(i.expression, from, i.count);
    need(runs.length, "expression never fires (e.g. 31 February)");
    return {
      expression: i.expression,
      fields: RANGES.map((r, k) => ({
        field: r[2],
        text: p[k],
        matches:
          F[k].length > 12
            ? `${F[k].length} values (${F[k].slice(0, 6).join(",")}…)`
            : F[k].join(","),
      })),
      runsPerDayApprox: F[0].length * F[1].length,
      nextRuns: runs.map((d) => d.toISOString()),
      gapsMinutes: runs.slice(1).map((d, k) => Math.round((d - runs[k]) / 6e4)),
      note: "Times are UTC. When both day-of-month and day-of-week are restricted, a day matches if EITHER does (classic cron behaviour).",
    };
  },
});
