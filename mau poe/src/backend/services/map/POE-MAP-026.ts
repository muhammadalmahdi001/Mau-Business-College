import { defineService, ensure } from "../../core/service";
import { parseCsv } from "../../core/csv";
export interface Row {
  unitCode: string;
  criterionCode: string;
  description: string;
  required: boolean;
  line: number;
}
export default defineService<
  { csv: string },
  { rows: Row[]; errors: Array<{ line: number; message: string }> }
>(
  {
    code: "POE-MAP-026",
    name: "Support mapping imports from validated CSV or spreadsheet templates",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ csv }) => {
    const t = parseCsv(csv);
    ensure(t.length >= 2, "CSV needs a header and at least one row");
    const h = t[0].map((x) => x.trim().toLowerCase());
    const need = ["unit_code", "criterion_code", "description", "required"];
    const miss = need.filter((n) => !h.includes(n));
    ensure(!miss.length, `missing columns: ${miss.join(", ")}`);
    const ix = Object.fromEntries(need.map((n) => [n, h.indexOf(n)]));
    const rows: Row[] = [];
    const errors: Array<{ line: number; message: string }> = [];
    t.slice(1).forEach((r, i) => {
      const line = i + 2;
      const u = r[ix.unit_code]?.trim();
      const c = r[ix.criterion_code]?.trim();
      const rq = r[ix.required]?.trim().toLowerCase();
      if (!u || !c)
        return void errors.push({ line, message: "unit_code and criterion_code are required" });
      if (!["true", "false", "yes", "no", "1", "0"].includes(rq))
        return void errors.push({ line, message: "required must be true/false" });
      rows.push({
        unitCode: u,
        criterionCode: c,
        description: r[ix.description]?.trim() ?? "",
        required: ["true", "yes", "1"].includes(rq),
        line,
      });
    });
    return { rows, errors };
  },
);
