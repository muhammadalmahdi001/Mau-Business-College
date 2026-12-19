import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const D = (s) => {
    const d = new Date(s + "T00:00:00Z");
    need(!isNaN(d), `invalid date ${s}`);
    return d;
  },
  iso = (d) => d.toISOString().slice(0, 10),
  days = (a, b) => Math.round((b - a) / 864e5);
export default svc({
  id: "AUT-211",
  lab: "AUTLAB",
  title:
    "Academic calendar engine: resolve any date to term, teaching week, exam period or break, and list upcoming milestones",
  summary:
    'Takes the institution\'s term definitions (start, teaching weeks, reading week, exam weeks) and holidays, resolves any date to term, week number and kind of period, validates the calendar for overlaps and gaps, and lists the next milestones (registration deadline, mid-term, exam start, results) so every automated job can ask "what week is it?" consistently.',
  fields: [
    f("asOf", "text", "2026-10-30"),
    f("terms", "json", [
      {
        name: "2026-T3",
        start: "2026-09-07",
        teachingWeeks: 12,
        readingWeeks: 1,
        examWeeks: 2,
        milestones: {
          "Late registration closes": 7,
          "Mid-term assessments": 42,
          "Fee clearance deadline": 63,
        },
      },
      {
        name: "2027-T1",
        start: "2027-01-11",
        teachingWeeks: 12,
        readingWeeks: 1,
        examWeeks: 2,
        milestones: {},
      },
    ]),
    f("holidays", "json", ["2026-10-20", "2026-12-25"]),
  ],
  run(i) {
    const at = D(i.asOf),
      T = i.terms
        .map((t) => {
          need(
            t.teachingWeeks >= 1 &&
              t.teachingWeeks <= 20 &&
              t.readingWeeks >= 0 &&
              t.examWeeks >= 0,
            `${t.name}: week counts out of range`,
          );
          const s = D(t.start);
          need(
            s.getUTCDay() === 1,
            `${t.name}: start ${t.start} should be a Monday (it is a ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][s.getUTCDay()]})`,
          );
          const tw = t.teachingWeeks * 7,
            rw = t.readingWeeks * 7,
            ew = t.examWeeks * 7,
            end = new Date(s.getTime() + (tw + rw + ew) * 864e5 - 864e5);
          return { ...t, s, tw, rw, ew, end };
        })
        .sort((a, b) => a.s - b.s);
    for (let k = 1; k < T.length; k++)
      need(
        T[k].s > T[k - 1].end,
        `${T[k].name} starts before ${T[k - 1].name} ends (${iso(T[k - 1].end)})`,
      );
    let cur = null;
    const H = new Set(i.holidays);
    for (const t of T) {
      if (at >= t.s && at <= t.end) {
        const off = days(t.s, at),
          wk = Math.floor(off / 7) + 1,
          kind = off < t.tw ? "teaching" : off < t.tw + t.rw ? "reading week" : "examinations";
        cur = {
          term: t.name,
          week: wk,
          weekOfKind:
            kind === "teaching"
              ? wk
              : kind === "reading week"
                ? wk - t.teachingWeeks
                : wk - t.teachingWeeks - t.readingWeeks,
          kind,
          dayOfWeek: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][
            at.getUTCDay()
          ],
          publicHoliday: H.has(iso(at)),
          weekdayTeachingDay:
            kind === "teaching" && at.getUTCDay() >= 1 && at.getUTCDay() <= 5 && !H.has(iso(at)),
        };
        break;
      }
    }
    const nxt = T.find((t) => t.s > at),
      gapDays =
        !cur &&
        (T.filter((t) => t.end < at).length
          ? days(T.filter((t) => t.end < at).at(-1).end, at)
          : null),
      ms = T.flatMap((t) => [
        ...Object.entries(t.milestones || {}).map(([n, d]) => ({
          name: n,
          term: t.name,
          date: iso(new Date(t.s.getTime() + d * 864e5)),
        })),
        {
          name: "Examinations begin",
          term: t.name,
          date: iso(new Date(t.s.getTime() + (t.tw + t.rw) * 864e5)),
        },
        { name: "Term ends", term: t.name, date: iso(t.end) },
      ])
        .filter((m) => D(m.date) >= at)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, 8)
        .map((m) => ({ ...m, inDays: days(at, D(m.date)) }));
    return {
      asOf: i.asOf,
      now: cur || {
        term: null,
        kind: "between terms / vacation",
        daysSincePreviousTermEnded: gapDays,
        nextTerm: nxt ? { name: nxt.name, starts: iso(nxt.s), inDays: days(at, nxt.s) } : null,
      },
      calendar: T.map((t) => ({
        term: t.name,
        start: iso(t.s),
        teachingEnds: iso(new Date(t.s.getTime() + t.tw * 864e5 - 864e5)),
        examsStart: iso(new Date(t.s.getTime() + (t.tw + t.rw) * 864e5)),
        end: iso(t.end),
        totalWeeks: t.teachingWeeks + t.readingWeeks + t.examWeeks,
      })),
      upcomingMilestones: ms,
      validation: "terms are ordered, start on Mondays and do not overlap",
      holidaysInTeachingWeeks: i.holidays.filter((h) =>
        T.some((t) => D(h) >= t.s && D(h) < new Date(t.s.getTime() + t.tw * 864e5)),
      ),
      note: "Other services should call this one for the current week instead of each hard-coding dates, so a calendar change happens in one place.",
    };
  },
});
