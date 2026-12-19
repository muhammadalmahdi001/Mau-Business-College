import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha } from "../../core/util.mjs";
export default svc({
  id: "RM-010",
  lab: "RMLAB",
  title: "Retention schedule application & disposal review",
  summary:
    "Applies a retention schedule to a records inventory: computes disposal-eligibility dates from the trigger event, blocks records under legal hold, and produces a disposal list requiring authorisation.",
  fields: [
    f("asOf", "text", "2026-10-24"),
    f("schedule", "json", [
      { series: "Finance/Invoices", years: 7, disposition: "destroy" },
      { series: "HR/Personnel", years: 10, disposition: "review" },
      { series: "Admin/Circulars", years: 2, disposition: "destroy" },
      { series: "Council/Minutes", years: 0, disposition: "archive-permanent" },
    ]),
    f("records", "json", [
      { id: "R1", series: "Finance/Invoices", closed: "2018-12-31" },
      { id: "R2", series: "Admin/Circulars", closed: "2023-06-01" },
      { id: "R3", series: "Finance/Invoices", closed: "2017-03-01", legalHold: true },
      { id: "R4", series: "Council/Minutes", closed: "2010-01-01" },
      { id: "R5", series: "Unknown/Series", closed: "2015-01-01" },
      { id: "R6", series: "HR/Personnel", closed: "2015-02-01" },
    ]),
  ],
  run(i) {
    const now = Date.parse(i.asOf),
      S = Object.fromEntries(i.schedule.map((s) => [s.series, s]));
    const rows = i.records.map((r) => {
      const s = S[r.series];
      if (!s)
        return {
          id: r.id,
          status: "NO SCHEDULE",
          action: "Appraise and add the series to the retention schedule before any disposal",
        };
      const due = new Date(r.closed);
      due.setFullYear(due.getFullYear() + s.years);
      const iso = due.toISOString().slice(0, 10);
      if (r.legalHold)
        return {
          id: r.id,
          series: r.series,
          eligibleFrom: iso,
          status: "HOLD",
          action: "Do not dispose: legal hold. Release requires counsel written approval",
        };
      if (s.disposition === "archive-permanent")
        return {
          id: r.id,
          series: r.series,
          status: "TRANSFER TO ARCHIVE",
          action: "Permanent retention: accession to the archive (RM-012)",
        };
      return due <= now
        ? {
            id: r.id,
            series: r.series,
            eligibleFrom: iso,
            status: s.disposition === "destroy" ? "DISPOSAL ELIGIBLE" : "REVIEW DUE",
            action:
              s.disposition === "destroy"
                ? "List on disposal authorisation form; destruction certificate required"
                : "Appraise for archival value",
          }
        : {
            id: r.id,
            series: r.series,
            eligibleFrom: iso,
            status: "RETAIN",
            daysRemaining: Math.ceil((due - now) / 864e5),
          };
    });
    return {
      records: rows,
      disposalAuthorisationList: rows
        .filter((r) => r.status === "DISPOSAL ELIGIBLE")
        .map((r) => r.id),
      onHold: rows.filter((r) => r.status === "HOLD").map((r) => r.id),
      unscheduled: rows.filter((r) => r.status === "NO SCHEDULE").map((r) => r.id),
      rule: "No record is destroyed without schedule + no hold + documented authorisation.",
      banner: "Synthetic records",
    };
  },
});
