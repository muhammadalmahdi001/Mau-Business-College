import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const D = (s) => {
    const d = new Date(s + "T00:00:00Z");
    need(!isNaN(d), `invalid date ${s}`);
    return d;
  },
  iso = (d) => d.toISOString().slice(0, 10),
  add = (d, n) => new Date(d.getTime() + n * 864e5);
export default svc({
  id: "ATT-204",
  lab: "ATTLAB",
  title:
    "Attachment calendar: working-day counting with public holidays, leave & required-days completion date",
  summary:
    "Counts working days between dates excluding weekends and a supplied public-holiday list, adds approved leave, finds the date on which a required number of attendance days is reached, warns about holidays falling on weekends, and reports the attendance percentage against the minimum the programme requires.",
  fields: [
    f("start", "text", "2026-09-07"),
    f("requiredDays", "number", 60),
    f("holidays", "json", ["2026-10-10", "2026-10-20", "2026-12-12", "2026-12-25", "2026-12-26"]),
    f("leaveDays", "json", ["2026-09-25"]),
    f("absentDays", "json", ["2026-10-02", "2026-10-05"]),
    f("workDaysPerWeek", "json", [1, 2, 3, 4, 5]),
    f("asOf", "text", "2026-10-30"),
    f("minimumAttendancePct", "number", 90),
  ],
  run(i) {
    const s = D(i.start),
      asOf = D(i.asOf);
    need(
      i.requiredDays >= 1 &&
        i.requiredDays <= 400 &&
        i.workDaysPerWeek.every((x) => x >= 0 && x <= 6) &&
        i.minimumAttendancePct > 0 &&
        i.minimumAttendancePct <= 100,
      "requiredDays 1-400; weekdays 0-6",
    );
    const H = new Set(i.holidays.map(iso2)),
      L = new Set(i.leaveDays.map(iso2)),
      A = new Set(i.absentDays.map(iso2));
    function iso2(x) {
      return iso(D(x));
    }
    const isWork = (d) => i.workDaysPerWeek.includes(d.getUTCDay()),
      hol = (d) => H.has(iso(d));
    let cnt = 0,
      d = new Date(s),
      finish = null,
      skippedHol = [],
      weekdayHolOnWeekend = i.holidays.filter((h) => !i.workDaysPerWeek.includes(D(h).getUTCDay())),
      safety = 0;
    const att = { expected: 0, present: 0, absent: 0, leave: 0 };
    while (cnt < i.requiredDays && safety++ < 2000) {
      if (isWork(d)) {
        if (hol(d)) skippedHol.push(iso(d));
        else if (L.has(iso(d))) {
          att.leave++;
        } else {
          cnt++;
          if (d <= asOf) {
            att.expected++;
            if (A.has(iso(d))) att.absent++;
            else att.present++;
          }
          if (cnt === i.requiredDays) finish = new Date(d);
        }
      }
      d = add(d, 1);
    }
    let doneSoFar = 0,
      e = new Date(s);
    while (e <= asOf) {
      if (isWork(e) && !hol(e) && !L.has(iso(e))) doneSoFar++;
      e = add(e, 1);
    }
    const attended =
        doneSoFar -
        [...A].filter((x) => D(x) >= s && D(x) <= asOf && isWork(D(x)) && !H.has(x)).length,
      pct = doneSoFar ? (attended / doneSoFar) * 100 : 100,
      remaining = Math.max(0, i.requiredDays - attended);
    return {
      start: i.start,
      requiredWorkingDays: i.requiredDays,
      completionDateIfNoMoreAbsence: finish ? iso(finish) : "not reached",
      calendarWeeksSpanned: finish ? Math.ceil(((finish - s) / 864e5 + 1) / 7) : null,
      holidaysSkipped: skippedHol,
      holidaysOnNonWorkingDays: weekdayHolOnWeekend,
      leaveTaken: [...L].sort(),
      asOf: i.asOf,
      workingDaysElapsed: doneSoFar,
      daysAttended: attended,
      attendancePct: Math.round(pct * 10) / 10,
      meetsMinimum: pct >= i.minimumAttendancePct,
      daysStillRequired: remaining,
      makeUpNeeded: A.size
        ? `${A.size} absent day(s) must be made up, pushing completion later`
        : "none",
      note: "Provide the official gazetted holidays for the year; some countries move a holiday that falls on a Sunday to Monday. This service only applies the dates you supply.",
    };
  },
});
