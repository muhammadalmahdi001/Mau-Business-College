import { defineService } from "../../core/service";
const FORMULA = /^[=+\-@\t\r]/;
/** CSV export with RFC-4180 quoting and spreadsheet formula-injection neutralisation. */
export default defineService<
  {
    columns: Array<{ key: string; label: string }>;
    rows: Array<Record<string, string | number | boolean | null | undefined>>;
    includeBom?: boolean;
  },
  { csv: string; rowCount: number; neutralised: number }
>(
  {
    code: "POE-REP-021",
    name: "Support authorised CSV exports",
    roles: [
      "qa_officer",
      "registrar",
      "programme_coordinator",
      "institution_admin",
      "internal_verifier",
      "auditor",
    ],
    covers: ["POE-REP-022", "POE-SEC-018", "POE-REP-028"],
  },
  ({ columns, rows, includeBom }) => {
    let neut = 0;
    const cell = (v: unknown) => {
      let s = v === null || v === undefined ? "" : String(v);
      if (typeof v === "string" && FORMULA.test(s)) {
        s = "'" + s;
        neut++;
      }
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [
      columns.map((c) => cell(c.label)).join(","),
      ...rows.map((r) => columns.map((c) => cell(r[c.key])).join(",")),
    ];
    return {
      csv: (includeBom ? "\uFEFF" : "") + lines.join("\r\n") + "\r\n",
      rowCount: rows.length,
      neutralised: neut,
    };
  },
);
