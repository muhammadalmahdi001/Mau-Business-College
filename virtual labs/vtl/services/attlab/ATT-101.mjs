import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "ATT-101",
  lab: "ATTLAB",
  title: "Attachment logbook hours audit: weekly totals, gaps & overlap detection",
  summary:
    "Audits a student's daily logbook entries against the required attachment hours: totals per week, missing weekdays, overlapping or impossible entries, entries lacking supervisor sign-off and the projected completion date.",
  fields: [
    f("requiredHours", "number", 400),
    f("startDate", "text", "2026-09-07"),
    f("entries", "json", [
      { date: "2026-09-07", from: "08:00", to: "17:00", signed: true },
      { date: "2026-09-08", from: "08:00", to: "17:00", signed: true },
      { date: "2026-09-09", from: "08:00", to: "12:00", signed: false },
      { date: "2026-09-09", from: "11:00", to: "16:00", signed: true },
      { date: "2026-09-11", from: "08:00", to: "17:00", signed: true },
      { date: "2026-09-12", from: "09:00", to: "07:00", signed: true },
    ]),
    f("lunchHours", "number", 1),
    f("hoursPerDayPlan", "number", 8),
  ],
  run(i) {
    const mins = (t) => {
        const m = /^(\d{1,2}):(\d{2})$/.exec(t);
        need(m && +m[1] < 24 && +m[2] < 60, `bad time "${t}"`);
        return +m[1] * 60 + +m[2];
      },
      issues = [],
      byDay = {};
    i.entries.forEach((e, k) => {
      const a = mins(e.from),
        b = mins(e.to);
      if (b <= a) {
        issues.push(`entry ${k + 1} (${e.date}): end ${e.to} is not after start ${e.from}`);
        return;
      }
      (byDay[e.date] ||= []).push({ a, b, k, signed: e.signed });
    });
    let valid = 0,
      unsigned = 0;
    const weeks = {},
      days = Object.keys(byDay).sort();
    for (const d of days) {
      const L = byDay[d].sort((x, y) => x.a - y.a);
      for (let k = 1; k < L.length; k++)
        if (L[k].a < L[k - 1].b)
          issues.push(`${d}: entries ${L[k - 1].k + 1} and ${L[k].k + 1} overlap`);
      let h = (() => {
        let tot = 0,
          end = -1;
        for (const x of L) {
          const st = Math.max(x.a, end);
          if (x.b > st) tot += x.b - st;
          end = Math.max(end, x.b);
        }
        return tot / 60;
      })();
      if (h > 6) h -= i.lunchHours;
      const signedH = sum(L.filter((x) => x.signed).map((x) => (x.b - x.a) / 60));
      unsigned += sum(L.filter((x) => !x.signed).map((x) => (x.b - x.a) / 60));
      if (h > 12) issues.push(`${d}: ${round(h, 1)} h in one day is implausible`);
      if (new Date(d + "T00:00:00Z").getUTCDay() === 0)
        issues.push(`${d}: Sunday entry: confirm placement works Sundays`);
      valid += h;
      const wk = Math.floor((new Date(d) - new Date(i.startDate)) / 6048e5) + 1;
      weeks[wk] = (weeks[wk] || 0) + h;
    }
    const gaps = [];
    const all = days.length ? [new Date(days[0]), new Date(days[days.length - 1])] : [];
    if (all.length)
      for (let d = new Date(all[0]); d <= all[1]; d.setUTCDate(d.getUTCDate() + 1)) {
        const s = d.toISOString().slice(0, 10);
        if (d.getUTCDay() % 6 !== 0 && !byDay[s]) gaps.push(s);
      }
    const rem = Math.max(0, i.requiredHours - valid),
      daysLeft = Math.ceil(rem / i.hoursPerDayPlan);
    return {
      totalHoursLogged: round(valid, 1),
      requiredHours: i.requiredHours,
      completionPct: round((valid / i.requiredHours) * 100, 1),
      hoursPerWeek: Object.fromEntries(
        Object.entries(weeks).map(([k, v]) => [`week ${k}`, round(v, 1)]),
      ),
      unsignedHours: round(unsigned, 1),
      missingWeekdays: gaps,
      issues,
      workingDaysRemaining: daysLeft,
      note: "Hours with no supervisor signature are normally not counted by the institution: obtain sign-off.",
    };
  },
});
