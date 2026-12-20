import { defineService, ensure } from "../../core/service";
const FORM = /^[=+\-@\t\r]/;
/** Result export contains FINAL decisions only; recommendations are excluded and counted so no provisional outcome can leak into an official file. */
export default defineService<
  {
    decisions: Array<{
      learnerRef: string;
      unitCode: string;
      outcome: string;
      status: "recommended" | "final" | "corrected";
      decidedOn: string;
    }>;
    supersededIds?: string[];
    format: "csv";
    includeHeader?: boolean;
  },
  { csv: string; rows: number; excludedProvisional: number }
>(
  {
    code: "POE-DEC-019",
    name: "Support authorised result-export workflows",
    roles: ["registrar", "qa_officer", "institution_admin"],
  },
  ({ decisions, includeHeader = true }) => {
    const finals = decisions.filter((d) => d.status !== "recommended");
    ensure(finals.length > 0, "no final decisions to export");
    const latest = new Map<string, (typeof finals)[number]>();
    for (const d of [...finals].sort((a, b) => a.decidedOn.localeCompare(b.decidedOn)))
      latest.set(`${d.learnerRef}|${d.unitCode}`, d);
    const cell = (v: string) => {
      const s = FORM.test(v) ? `'${v}` : v;
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [...latest.values()].sort(
      (a, b) => a.learnerRef.localeCompare(b.learnerRef) || a.unitCode.localeCompare(b.unitCode),
    );
    const lines = rows.map((r) =>
      [r.learnerRef, r.unitCode, r.outcome, r.decidedOn].map(cell).join(","),
    );
    return {
      csv:
        [...(includeHeader ? ["learner_ref,unit_code,outcome,decided_on"] : []), ...lines].join(
          "\r\n",
        ) + "\r\n",
      rows: rows.length,
      excludedProvisional: decisions.length - finals.length,
    };
  },
);
