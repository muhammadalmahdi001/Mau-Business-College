import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "ATT-108",
  lab: "ATTLAB",
  title: "Attachment completion forecast & at-risk flagging",
  summary:
    "Projects each student's completion date from their logged-hours pace (recent-weighted), compares it with the attachment end date and competency/report milestones, and ranks students by risk of not completing in time.",
  fields: [
    f("asOf", "text", "2026-10-05"),
    f("endDate", "text", "2026-11-27"),
    f("requiredHours", "number", 400),
    f("workingDaysPerWeek", "number", 5),
    f("students", "json", [
      {
        id: "S1",
        weeklyHours: [40, 40, 38, 40],
        reportDraft: true,
        competenciesDone: 3,
        competenciesNeeded: 5,
      },
      {
        id: "S2",
        weeklyHours: [30, 24, 18, 12],
        reportDraft: false,
        competenciesDone: 2,
        competenciesNeeded: 5,
      },
      {
        id: "S3",
        weeklyHours: [36, 40, 40, 40],
        reportDraft: true,
        competenciesDone: 4,
        competenciesNeeded: 5,
      },
    ]),
  ],
  run(i) {
    const a = new Date(i.asOf + "T00:00:00Z"),
      e = new Date(i.endDate + "T00:00:00Z");
    need(e > a, "endDate must be after asOf");
    const weeksLeft = (e - a) / 6048e5;
    const rows = i.students
      .map((s) => {
        const hrs = s.weeklyHours,
          w = hrs.map((_, k) => k + 1),
          pace = hrs.reduce((t, h, k) => t + h * w[k], 0) / w.reduce((x, y) => x + y, 0),
          done = hrs.reduce((x, y) => x + y, 0),
          rem = Math.max(0, i.requiredHours - done),
          wksNeeded = pace > 0 ? rem / pace : Infinity,
          fin = new Date(a.getTime() + wksNeeded * 6048e5),
          slack = weeksLeft - wksNeeded;
        let risk = 0;
        const why = [];
        if (slack < 0) {
          risk += 50;
          why.push(`projected ${round(-slack, 1)} weeks after the end date`);
        } else if (slack < 1) {
          risk += 25;
          why.push("less than one week of slack");
        }
        if (hrs.length >= 3 && hrs[hrs.length - 1] < hrs[0] * 0.7) {
          risk += 20;
          why.push("hours declining");
        }
        if (!s.reportDraft) {
          risk += 15;
          why.push("no report draft");
        }
        if (s.competenciesDone / s.competenciesNeeded < 0.6) {
          risk += 15;
          why.push("competency evidence behind");
        }
        return {
          student: s.id,
          hoursLogged: done,
          hoursRemaining: rem,
          recentWeightedPaceHrsPerWeek: round(pace, 1),
          projectedCompletion: Number.isFinite(wksNeeded)
            ? fin.toISOString().slice(0, 10)
            : "never at current pace",
          weeksOfSlack: Number.isFinite(slack) ? round(slack, 1) : null,
          riskScore: Math.min(100, risk),
          risk: risk >= 50 ? "HIGH" : risk >= 25 ? "MEDIUM" : "LOW",
          reasons: why,
          action:
            risk >= 50
              ? "Meet student and host this week; agree a catch-up plan or extension"
              : risk >= 25
                ? "Check in at next visit"
                : "None",
        };
      })
      .sort((x, y) => y.riskScore - x.riskScore);
    return {
      weeksToEndDate: round(weeksLeft, 1),
      students: rows,
      highRisk: rows.filter((r) => r.risk === "HIGH").map((r) => r.student),
    };
  },
});
