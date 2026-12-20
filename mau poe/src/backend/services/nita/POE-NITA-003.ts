import { defineService, ensure } from "../../core/service";
import { parseCsv } from "../../core/csv";
export default defineService<
  { csv: string },
  {
    packs: Array<{
      trade: string;
      qpCode: string;
      version: string;
      units: Array<{ code: string; title: string }>;
      sourceReference: string;
    }>;
    errors: Array<{ line: number; message: string }>;
  }
>(
  {
    code: "POE-NITA-003",
    name: "Support qualification-pack imports from validated official sources",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ csv }) => {
    const t = parseCsv(csv);
    ensure(t.length >= 2, "no data rows");
    const h = t[0].map((x) => x.trim().toLowerCase());
    const need = ["trade", "qp_code", "qp_version", "unit_code", "unit_title", "source_reference"];
    const miss = need.filter((n) => !h.includes(n));
    ensure(!miss.length, `missing columns: ${miss.join(", ")}`);
    const ix = (n: string) => h.indexOf(n);
    const errors: Array<{ line: number; message: string }> = [];
    const map = new Map<string, any>();
    const seen = new Set<string>();
    t.slice(1).forEach((r, i) => {
      const line = i + 2;
      const v = (n: string) => (r[ix(n)] ?? "").trim();
      if (need.some((n) => !v(n)))
        return void errors.push({
          line,
          message: "all columns are required (including source_reference)",
        });
      if (!/^\d+(\.\d+)*$/.test(v("qp_version")))
        return void errors.push({ line, message: "qp_version must be numeric like 1 or 2.1" });
      const k = `${v("qp_code")}@${v("qp_version")}`;
      const uk = `${k}|${v("unit_code")}`;
      if (seen.has(uk))
        return void errors.push({ line, message: `duplicate unit ${v("unit_code")} in ${k}` });
      seen.add(uk);
      const e = map.get(k) ?? {
        trade: v("trade"),
        qpCode: v("qp_code"),
        version: v("qp_version"),
        units: [],
        sourceReference: v("source_reference"),
      };
      if (e.trade !== v("trade") || e.sourceReference !== v("source_reference"))
        errors.push({ line, message: `inconsistent trade/source within ${k}` });
      e.units.push({ code: v("unit_code"), title: v("unit_title") });
      map.set(k, e);
    });
    return { packs: [...map.values()], errors };
  },
);
