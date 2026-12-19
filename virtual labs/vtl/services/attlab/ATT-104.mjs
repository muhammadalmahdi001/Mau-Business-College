import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "ATT-104",
  lab: "ATTLAB",
  title: "Attendance & punctuality analyser with pattern detection",
  summary:
    "Analyses clock-in records against a shift start: attendance rate, lateness frequency and average minutes late, weekday patterns (e.g. Monday absences), consecutive-absence runs and a risk classification per student.",
  fields: [
    f("shiftStart", "text", "08:00"),
    f("graceMinutes", "number", 10),
    f("days", "json", [
      "2026-09-07",
      "2026-09-08",
      "2026-09-09",
      "2026-09-10",
      "2026-09-11",
      "2026-09-14",
      "2026-09-15",
      "2026-09-16",
      "2026-09-17",
      "2026-09-18",
    ]),
    f("records", "json", {
      S1: {
        "2026-09-07": "08:05",
        "2026-09-08": "08:30",
        "2026-09-09": "08:02",
        "2026-09-10": "08:45",
        "2026-09-11": "07:55",
        "2026-09-14": "08:20",
        "2026-09-15": "08:00",
        "2026-09-16": "08:40",
        "2026-09-17": "08:15",
        "2026-09-18": "08:50",
      },
      S2: {
        "2026-09-08": "07:58",
        "2026-09-09": "07:50",
        "2026-09-10": "08:00",
        "2026-09-11": "08:01",
        "2026-09-15": "07:59",
        "2026-09-16": "08:03",
        "2026-09-17": "08:00",
        "2026-09-18": "07:58",
      },
    }),
  ],
  run(i) {
    const mins = (t) => {
        const [h, m] = t.split(":").map(Number);
        need(Number.isFinite(h) && Number.isFinite(m), `bad time ${t}`);
        return h * 60 + m;
      },
      start = mins(i.shiftStart),
      dn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const rows = Object.entries(i.records).map(([s, rec]) => {
      const pres = i.days.filter((d) => rec[d]),
        abs = i.days.filter((d) => !rec[d]),
        late = pres.filter((d) => mins(rec[d]) > start + i.graceMinutes),
        lateMin = late.map((d) => mins(rec[d]) - start);
      let run = 0,
        maxRun = 0;
      for (const d of i.days) {
        run = rec[d] ? 0 : run + 1;
        maxRun = Math.max(maxRun, run);
      }
      const wd = {};
      for (const d of abs) {
        const k = dn[new Date(d + "T00:00:00Z").getUTCDay()];
        wd[k] = (wd[k] || 0) + 1;
      }
      const att = (pres.length / i.days.length) * 100,
        lateRate = pres.length ? (late.length / pres.length) * 100 : 0,
        risk = att < 80 || maxRun >= 3 ? "HIGH" : att < 90 || lateRate > 40 ? "MEDIUM" : "LOW";
      return {
        student: s,
        attendancePct: round(att, 1),
        daysAbsent: abs.length,
        longestAbsenceRun: maxRun,
        lateDays: late.length,
        latePct: round(lateRate, 1),
        avgMinutesLate: late.length
          ? round(lateMin.reduce((a, b) => a + b, 0) / late.length, 1)
          : 0,
        absencesByWeekday: wd,
        patternNote: Object.values(wd).some((v) => v >= 2)
          ? `repeated absence on ${Object.entries(wd)
              .filter(([, v]) => v >= 2)
              .map(([k]) => k)
              .join(", ")}`
          : "",
        risk,
      };
    });
    return {
      shiftStart: i.shiftStart,
      graceMinutes: i.graceMinutes,
      students: rows,
      atRisk: rows.filter((r) => r.risk !== "LOW").map((r) => r.student),
    };
  },
});
