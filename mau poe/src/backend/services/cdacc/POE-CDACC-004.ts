import { defineService, ensure } from "../../core/service";
import { parseCsv } from "../../core/csv";
export default defineService<
  { csv: string; knownQualificationCodes?: string[] },
  {
    units: Array<{
      unitCode: string;
      title: string;
      qualificationCode: string;
      version: string;
      sourceReference: string;
    }>;
    errors: Array<{ line: number; message: string }>;
  }
>(
  {
    code: "POE-CDACC-004",
    name: "Import approved curriculum and unit metadata",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ csv, knownQualificationCodes }) => {
    const t = parseCsv(csv);
    ensure(t.length >= 2, "no data rows");
    const h = t[0].map((x) => x.trim().toLowerCase());
    const need = ["unit_code", "unit_title", "qualification_code", "version", "source_reference"];
    const miss = need.filter((n) => !h.includes(n));
    ensure(!miss.length, `missing columns: ${miss.join(", ")}`);
    const errors: Array<{ line: number; message: string }> = [];
    const units: any[] = [];
    const seen = new Set<string>();
    t.slice(1).forEach((r, i) => {
      const line = i + 2;
      const v = (n: string) => (r[h.indexOf(n)] ?? "").trim();
      if (need.some((n) => !v(n)))
        return void errors.push({ line, message: "all columns required" });
      if (knownQualificationCodes && !knownQualificationCodes.includes(v("qualification_code")))
        return void errors.push({
          line,
          message: `unknown qualification ${v("qualification_code")}`,
        });
      const k = `${v("qualification_code")}|${v("unit_code")}|${v("version")}`;
      if (seen.has(k)) return void errors.push({ line, message: "duplicate unit/version" });
      seen.add(k);
      units.push({
        unitCode: v("unit_code"),
        title: v("unit_title"),
        qualificationCode: v("qualification_code"),
        version: v("version"),
        sourceReference: v("source_reference"),
      });
    });
    return { units, errors };
  },
);
