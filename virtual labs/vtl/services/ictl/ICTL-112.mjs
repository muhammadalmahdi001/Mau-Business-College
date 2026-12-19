import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// Risk-based patch scheduling into capacity-limited maintenance windows with SLA breach detection.
export default svc({
  id: "ICTL-112",
  lab: "ICTL",
  title: "Patch prioritisation & maintenance-window scheduler",
  summary:
    "Ranks patches by exploitation status, CVSS and asset criticality, assigns SLA deadlines by severity, packs them into maintenance windows of limited minutes, and reports which patches miss their deadline and why.",
  fields: [
    f("today", "text", "2026-10-25"),
    f("slaDays", "json", { critical: 2, high: 7, medium: 30, low: 90 }),
    f("patches", "json", [
      {
        id: "KB-1",
        system: "Web server",
        cvss: 9.8,
        exploited: true,
        criticality: 3,
        minutes: 40,
        reboot: true,
      },
      {
        id: "KB-2",
        system: "File server",
        cvss: 7.5,
        exploited: false,
        criticality: 3,
        minutes: 60,
        reboot: true,
      },
      {
        id: "KB-3",
        system: "Workstations",
        cvss: 6.1,
        exploited: false,
        criticality: 1,
        minutes: 90,
        reboot: false,
      },
      {
        id: "KB-4",
        system: "Core switch",
        cvss: 8.8,
        exploited: true,
        criticality: 3,
        minutes: 30,
        reboot: true,
      },
      {
        id: "KB-5",
        system: "Printers",
        cvss: 3.2,
        exploited: false,
        criticality: 1,
        minutes: 45,
        reboot: false,
      },
    ]),
    f("windows", "json", [
      { date: "2026-10-26", minutes: 90, rebootAllowed: true },
      { date: "2026-11-02", minutes: 120, rebootAllowed: true },
      { date: "2026-11-09", minutes: 120, rebootAllowed: false },
      { date: "2026-12-06", minutes: 240, rebootAllowed: true },
    ]),
  ],
  run(i) {
    const t0 = Date.parse(i.today);
    need(!Number.isNaN(t0), "today must be a date");
    const sev = (c) => (c >= 9 ? "critical" : c >= 7 ? "high" : c >= 4 ? "medium" : "low");
    const P = i.patches
        .map((p) => {
          need(p.cvss >= 0 && p.cvss <= 10 && p.minutes > 0, `${p.id}: cvss 0-10, minutes>0`);
          const s = sev(p.cvss),
            sla = p.exploited ? Math.min(i.slaDays[s], 2) : i.slaDays[s];
          return {
            ...p,
            severity: s,
            deadline: new Date(t0 + sla * 864e5).toISOString().slice(0, 10),
            score: p.cvss + (p.exploited ? 5 : 0) + (p.criticality || 1),
          };
        })
        .sort((a, b) => b.score - a.score),
      W = i.windows
        .map((w) => ({ ...w, left: w.minutes, items: [] }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      plan = [],
      breaches = [];
    for (const p of P) {
      const w = W.find((x) => x.left >= p.minutes && (!p.reboot || x.rebootAllowed));
      if (!w) {
        plan.push({
          patch: p.id,
          status: "UNSCHEDULED",
          reason: "no window with enough minutes / reboot permission",
        });
        breaches.push({ patch: p.id, reason: "unscheduled: add a window" });
        continue;
      }
      w.left -= p.minutes;
      w.items.push(p.id);
      const late = w.date > p.deadline;
      plan.push({
        patch: p.id,
        system: p.system,
        severity: p.severity,
        exploited: p.exploited,
        deadline: p.deadline,
        window: w.date,
        slaMet: !late,
      });
      if (late)
        breaches.push({
          patch: p.id,
          reason: `scheduled ${w.date} after deadline ${p.deadline}`,
          action: p.exploited ? "Emergency change outside the window" : "Request an earlier window",
        });
    }
    return {
      plan,
      windows: W.map((w) => ({
        date: w.date,
        items: w.items,
        minutesUsed: w.minutes - w.left,
        minutesFree: w.left,
      })),
      slaBreaches: breaches,
      compliancePct: round(((P.length - breaches.length) / P.length) * 100, 1),
      note: "Exploited vulnerabilities override the normal SLA (max 2 days). Test in a pilot group first and keep a rollback plan.",
    };
  },
});
