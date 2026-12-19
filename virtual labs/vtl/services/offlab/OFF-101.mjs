import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "OFF-101",
  lab: "OFFLAB",
  title: "Mail-merge engine with field validation & conditional blocks",
  summary:
    "Merges a template with {{field}} placeholders, {{#if field}}...{{/if}} conditional blocks and formatters (upper, money, date) against a recipient table, reporting missing fields, unused columns and malformed rows before producing every letter.",
  fields: [
    f(
      "template",
      "area",
      "Dear {{title}} {{surname|upper}},\n\nYour fee balance is {{balance|money}}.{{#if overdue}} This account is OVERDUE: please pay by {{due|date}}.{{/if}}\n\nRegards,\nFinance Office",
    ),
    f("records", "json", [
      { title: "Mr", surname: "Otieno", balance: 15500, overdue: true, due: "2026-12-15" },
      { title: "Ms", surname: "Wanjiku", balance: 0, overdue: false, due: "" },
      { surname: "Kamau", balance: "abc", overdue: true },
    ]),
  ],
  run(i) {
    need(Array.isArray(i.records) && i.records.length, "records required");
    const fields = [
        ...new Set([...i.template.matchAll(/\{\{\s*(?:#if\s+)?([a-zA-Z_]\w*)/g)].map((m) => m[1])),
      ],
      fmt = {
        upper: (v) => String(v).toUpperCase(),
        lower: (v) => String(v).toLowerCase(),
        money: (v) => {
          need(Number.isFinite(+v), "not a number");
          return `KES ${(+v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        },
        date: (v) => {
          const d = new Date(v);
          need(!Number.isNaN(+d), "bad date");
          return d.toISOString().slice(0, 10);
        },
      };
    const used = new Set(),
      out = [],
      issues = [];
    i.records.forEach((r, k) => {
      try {
        let t = i.template.replace(/\{\{#if\s+(\w+)\s*\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, c, body) =>
          r[c] ? body : "",
        );
        t = t.replace(/\{\{\s*(\w+)(?:\|(\w+))?\s*\}\}/g, (_, n, fm) => {
          used.add(n);
          if (r[n] === undefined || r[n] === "") throw new Error(`missing field "${n}"`);
          if (fm && !fmt[fm]) throw new Error(`unknown formatter "${fm}"`);
          return fm ? fmt[fm](r[n]) : String(r[n]);
        });
        out.push({ row: k + 1, status: "OK", text: t });
      } catch (e) {
        issues.push({ row: k + 1, error: e.message });
        out.push({ row: k + 1, status: "FAILED", error: e.message });
      }
    });
    const cols = [...new Set(i.records.flatMap((r) => Object.keys(r)))];
    return {
      templateFields: fields,
      generated: out.filter((o) => o.status === "OK").length,
      failed: issues.length,
      issues,
      unusedColumns: cols.filter((c) => !fields.includes(c)),
      letters: out,
      advice: issues.length
        ? "Fix the failed rows before printing: never send letters with blank or wrong merged fields."
        : "All rows merged cleanly.",
    };
  },
});
