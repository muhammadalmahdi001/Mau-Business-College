import { defineService, ensure } from "../../core/service";
import { parseCsv } from "../../core/csv";
export default defineService<
  {
    csv: string;
    schema: Array<{
      column: string;
      type: "string" | "number" | "date" | "boolean";
      required?: boolean;
      pattern?: string;
    }>;
    maxRows?: number;
  },
  {
    rows: Array<Record<string, string | number | boolean>>;
    errors: Array<{ line: number; column: string; message: string }>;
  }
>(
  {
    code: "POE-INT-016",
    name: "Support validated CSV and spreadsheet imports",
    roles: ["programme_coordinator", "registrar", "qa_officer", "institution_admin"],
    covers: ["POE-MAP-026"],
  },
  ({ csv, schema, maxRows = 5000 }) => {
    const t = parseCsv(csv);
    ensure(t.length >= 2, "no data rows");
    ensure(t.length - 1 <= maxRows, `too many rows (max ${maxRows})`);
    const h = t[0].map((x) => x.trim());
    const miss = schema.filter((s) => !h.includes(s.column)).map((s) => s.column);
    ensure(!miss.length, `missing columns: ${miss.join(", ")}`);
    const rows: Array<Record<string, string | number | boolean>> = [];
    const errors: Array<{ line: number; column: string; message: string }> = [];
    t.slice(1).forEach((r, i) => {
      const o: Record<string, string | number | boolean> = {};
      let bad = false;
      for (const s of schema) {
        const v = (r[h.indexOf(s.column)] ?? "").trim();
        if (!v) {
          if (s.required) {
            errors.push({ line: i + 2, column: s.column, message: "required" });
            bad = true;
          }
          continue;
        }
        if (s.type === "number") {
          if (isNaN(Number(v))) {
            errors.push({ line: i + 2, column: s.column, message: "not a number" });
            bad = true;
          } else o[s.column] = Number(v);
        } else if (s.type === "date") {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v).getTime())) {
            errors.push({ line: i + 2, column: s.column, message: "date must be YYYY-MM-DD" });
            bad = true;
          } else o[s.column] = v;
        } else if (s.type === "boolean") {
          if (!/^(true|false)$/i.test(v)) {
            errors.push({ line: i + 2, column: s.column, message: "boolean expected" });
            bad = true;
          } else o[s.column] = v.toLowerCase() === "true";
        } else {
          if (s.pattern && !new RegExp(s.pattern).test(v)) {
            errors.push({ line: i + 2, column: s.column, message: `does not match ${s.pattern}` });
            bad = true;
          } else o[s.column] = v;
        }
      }
      if (!bad) rows.push(o);
    });
    return { rows, errors };
  },
);
