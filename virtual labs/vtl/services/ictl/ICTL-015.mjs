import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, VErr } from "../../core/util.mjs";
export default svc({
  id: "ICTL-015",
  lab: "ICTL",
  title: "ICT asset register analytics",
  summary:
    "Computes warranty status, straight-line book value, replacement due dates, duplicate serials and unassigned assets as at a given date.",
  fields: [
    f("asOf", "text", "2026-10-24"),
    f("assets", "json", [
      {
        tag: "LT-001",
        serial: "SN123",
        purchased: "2022-03-01",
        cost: 90000,
        warrantyMonths: 36,
        lifeYears: 4,
        assignedTo: "Lab 1",
      },
      {
        tag: "LT-002",
        serial: "SN124",
        purchased: "2025-01-15",
        cost: 85000,
        warrantyMonths: 36,
        lifeYears: 4,
        assignedTo: "Office",
      },
      {
        tag: "PR-001",
        serial: "SN123",
        purchased: "2020-06-10",
        cost: 30000,
        warrantyMonths: 12,
        lifeYears: 5,
      },
    ]),
  ],
  run(i) {
    const d = (s) => {
        const t = Date.parse(s);
        need(!isNaN(t), `Invalid date: ${s}`);
        return new Date(t);
      },
      now = d(i.asOf),
      sn = {};
    i.assets.forEach((a) => (sn[a.serial] ||= []).push(a.tag));
    const rows = i.assets.map((a) => {
      const p = d(a.purchased),
        w = new Date(p);
      w.setMonth(w.getMonth() + a.warrantyMonths);
      const age = (now - p) / (365.25 * 864e5),
        rep = new Date(p);
      rep.setFullYear(rep.getFullYear() + a.lifeYears);
      return {
        tag: a.tag,
        ageYears: round(age, 2),
        warranty:
          w >= now
            ? `active until ${w.toISOString().slice(0, 10)}`
            : `expired ${w.toISOString().slice(0, 10)}`,
        bookValue: round(Math.max(0, a.cost * (1 - Math.min(age, a.lifeYears) / a.lifeYears)), 2),
        annualDepreciation: round(a.cost / a.lifeYears, 2),
        replaceBy: rep.toISOString().slice(0, 10),
        replacementOverdue: rep < now,
        assigned: a.assignedTo || null,
      };
    });
    return {
      assets: rows,
      totalBookValue: round(sum(rows.map((r) => r.bookValue)), 2),
      duplicateSerials: Object.entries(sn)
        .filter(([, t]) => t.length > 1)
        .map(([s, t]) => ({ serial: s, tags: t })),
      unassigned: rows.filter((r) => !r.assigned).map((r) => r.tag),
      dueForReplacement: rows.filter((r) => r.replacementOverdue).map((r) => r.tag),
    };
  },
});
