import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "ICTL-206",
  lab: "ICTL",
  title:
    "Service reliability metrics from an incident log: MTTD, MTTR, MTBF, availability & SLA error budget",
  summary:
    "Reads timestamps of failures, detection and restoration for each service and computes mean time to detect, mean time to restore, mean time between failures, availability over the period, the downtime allowed by the SLA target (error budget) and how much of it is already spent, flagging services that have breached.",
  fields: [
    f("periodStart", "text", "2026-07-01"),
    f("periodEnd", "text", "2026-10-01"),
    f("slaTargetPct", "number", 99.5),
    f("incidents", "json", [
      {
        service: "Portal",
        started: "2026-07-14T08:10",
        detected: "2026-07-14T08:25",
        restored: "2026-07-14T10:40",
      },
      {
        service: "Portal",
        started: "2026-08-30T22:00",
        detected: "2026-08-31T01:30",
        restored: "2026-08-31T03:00",
      },
      {
        service: "Exam server",
        started: "2026-09-12T09:00",
        detected: "2026-09-12T09:05",
        restored: "2026-09-12T09:50",
      },
      {
        service: "Mail",
        started: "2026-08-02T14:00",
        detected: "2026-08-02T14:20",
        restored: "2026-08-02T18:20",
      },
      {
        service: "Mail",
        started: "2026-09-21T07:00",
        detected: "2026-09-21T07:10",
        restored: "2026-09-21T07:40",
      },
    ]),
  ],
  run(i) {
    const t0 = Date.parse(i.periodStart),
      t1 = Date.parse(i.periodEnd);
    need(
      t1 > t0 && i.slaTargetPct > 50 && i.slaTargetPct < 100 && i.incidents.length >= 1,
      "valid period, SLA 50-100, incidents[]",
    );
    const P = (t1 - t0) / 60000,
      by = {};
    for (const x of i.incidents) {
      const a = Date.parse(x.started),
        b = Date.parse(x.detected),
        c = Date.parse(x.restored);
      need(
        [a, b, c].every(Number.isFinite) && a <= b && b <= c,
        `${x.service}: need started <= detected <= restored`,
      );
      need(a >= t0 && c <= t1, `${x.service}: incident outside the reporting period`);
      (by[x.service] ||= []).push({ a, b, c });
    }
    const budget = (P * (100 - i.slaTargetPct)) / 100,
      rows = Object.entries(by)
        .map(([s, L]) => {
          L.sort((x, y) => x.a - y.a);
          const down = L.reduce((t, e) => t + (e.c - e.a) / 60000, 0),
            mttd = L.reduce((t, e) => t + (e.b - e.a) / 60000, 0) / L.length,
            mttr = down / L.length,
            uptime = P - down,
            mtbf = uptime / L.length;
          return {
            service: s,
            incidents: L.length,
            downtimeMin: round(down, 0),
            availabilityPct: round(((P - down) / P) * 100, 3),
            mttdMin: round(mttd, 1),
            mttrMin: round(mttr, 1),
            mtbfHours: round(mtbf / 60, 1),
            errorBudgetMin: round(budget, 0),
            budgetSpentPct: round((down / budget) * 100, 0),
            status:
              down > budget
                ? "SLA BREACHED"
                : down > 0.75 * budget
                  ? "AT RISK (>75% of budget spent)"
                  : "within SLA",
            detectionShareOfOutagePct: round(
              (L.reduce((t, e) => t + (e.b - e.a), 0) / 60000 / down) * 100,
              0,
            ),
          };
        })
        .sort((a, b) => b.budgetSpentPct - a.budgetSpentPct);
    return {
      periodDays: round(P / 1440, 1),
      slaTargetPct: i.slaTargetPct,
      allowedDowntimeMin: round(budget, 0),
      services: rows,
      worst: rows[0].service,
      advice: rows.some((r) => r.detectionShareOfOutagePct > 30)
        ? "Over 30% of some outages was spent before anyone knew: invest in monitoring and alerting before faster repair."
        : "Detection is quick; reduce restore time with runbooks and automation.",
      note: "Availability = (period - downtime) / period; scheduled maintenance is usually excluded from SLA downtime only if the contract says so.",
    };
  },
});
