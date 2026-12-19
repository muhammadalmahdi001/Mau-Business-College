import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const LV = ["Public", "Internal", "Confidential", "Restricted"];
export default svc({
  id: "RM-203",
  lab: "RMLAB",
  title:
    "Records access decision: classification, clearance, need-to-know & compartments (Bell-LaPadula style)",
  summary:
    "Decides whether a person may read or write a record by comparing the classification with the person's clearance (no read up), requiring membership of every compartment (need-to-know), applying the no-write-down rule that stops leakage and checking record-specific exceptions such as legal hold or an expired authorisation, and explains each denial.",
  fields: [
    f("records", "json", [
      { id: "R-1", classification: "Internal", compartments: [] },
      { id: "R-2", classification: "Confidential", compartments: ["HR"] },
      { id: "R-3", classification: "Restricted", compartments: ["HR", "LEGAL"] },
      { id: "R-4", classification: "Public", compartments: [], legalHold: true },
    ]),
    f("users", "json", [
      { name: "Registrar clerk", clearance: "Internal", compartments: [], expires: "2027-01-01" },
      {
        name: "HR officer",
        clearance: "Confidential",
        compartments: ["HR"],
        expires: "2026-06-30",
      },
      {
        name: "Principal",
        clearance: "Restricted",
        compartments: ["HR", "LEGAL"],
        expires: "2027-12-31",
      },
    ]),
    f("asOf", "text", "2026-10-30"),
  ],
  run(i) {
    const asOf = new Date(i.asOf + "T00:00:00Z");
    need(!isNaN(asOf) && i.records.length && i.users.length, "asOf, records and users required");
    for (const r of i.records)
      need(LV.includes(r.classification), `${r.id}: classification must be one of ${LV.join("/")}`);
    for (const u of i.users)
      need(LV.includes(u.clearance), `${u.name}: clearance must be one of ${LV.join("/")}`);
    const matrix = [];
    for (const u of i.users)
      for (const r of i.records) {
        const cl = LV.indexOf(u.clearance),
          rl = LV.indexOf(r.classification),
          missing = (r.compartments || []).filter((c) => !(u.compartments || []).includes(c)),
          expired = u.expires && new Date(u.expires + "T00:00:00Z") < asOf,
          why = [];
        if (expired) why.push(`authorisation expired ${u.expires}`);
        if (cl < rl) why.push(`clearance ${u.clearance} is below ${r.classification} (no read up)`);
        if (missing.length)
          why.push(`no need-to-know: missing compartment(s) ${missing.join(", ")}`);
        const read = !why.length,
          write = read && cl === rl && !r.legalHold;
        matrix.push({
          user: u.name,
          record: r.id,
          classification: r.classification,
          read: read ? "ALLOW" : "DENY",
          write: write ? "ALLOW" : "DENY",
          reasons: [
            ...why,
            ...(read && cl > rl
              ? [
                  "write denied: cannot write down (would leak higher-level information into a lower-level record)",
                ]
              : []),
            ...(r.legalHold && read
              ? ["write denied: record is under legal hold (read-only)"]
              : []),
          ],
        });
      }
    return {
      levels: LV,
      decisions: matrix,
      summary: {
        reads: matrix.filter((m) => m.read === "ALLOW").length,
        denials: matrix.filter((m) => m.read === "DENY").length,
      },
      expiredAuthorisations: i.users
        .filter((u) => u.expires && new Date(u.expires + "T00:00:00Z") < asOf)
        .map((u) => u.name),
      note: "Clearance alone is never enough: need-to-know compartments stop a high-clearance user browsing unrelated files. Log every decision (allow and deny) for audit.",
    };
  },
});
