import { defineService, ensure } from "../../core/service";
import { parseCsv } from "../../core/csv";
export default defineService<
  {
    csv: string;
    expectedColumns: Array<{ name: string; type: "number" | "text" | "date" }>;
    maxRows?: number;
  },
  {
    valid: boolean;
    rowCount: number;
    problems: string[];
    formulaLikeCells: number;
    numericSummary: Record<string, { min: number; max: number; sum: number }>;
  }
>(
  {
    code: "POE-EVID-005",
    name: "Upload spreadsheets and structured data",
    roles: ["student", "trainer", "internal_assessor"],
  },
  ({ csv, expectedColumns, maxRows = 10000 }) => {
    const t = parseCsv(csv);
    ensure(t.length >= 1, "empty file");
    const h = t[0].map((x) => x.trim());
    const p: string[] = [];
    for (const c of expectedColumns) if (!h.includes(c.name)) p.push(`missing column ${c.name}`);
    const rows = t.slice(1);
    if (rows.length > maxRows) p.push(`more than ${maxRows} rows`);
    let formula = 0;
    const sum: Record<string, { min: number; max: number; sum: number }> = {};
    rows.forEach((r, i) => {
      if (r.length !== h.length) p.push(`row ${i + 2}: ${r.length} cells, expected ${h.length}`);
      for (const c of expectedColumns) {
        const v = (r[h.indexOf(c.name)] ?? "").trim();
        if (/^[=+\-@]/.test(v) && c.type !== "number") formula++;
        if (c.type === "number" && v !== "") {
          if (isNaN(Number(v))) p.push(`row ${i + 2}: ${c.name} is not numeric`);
          else {
            const s = (sum[c.name] ??= { min: Infinity, max: -Infinity, sum: 0 });
            s.min = Math.min(s.min, Number(v));
            s.max = Math.max(s.max, Number(v));
            s.sum += Number(v);
          }
        }
        if (c.type === "date" && v && isNaN(Date.parse(v)))
          p.push(`row ${i + 2}: ${c.name} is not a date`);
      }
    });
    return {
      valid: !p.length,
      rowCount: rows.length,
      problems: p.slice(0, 50),
      formulaLikeCells: formula,
      numericSummary: sum,
    };
  },
);
