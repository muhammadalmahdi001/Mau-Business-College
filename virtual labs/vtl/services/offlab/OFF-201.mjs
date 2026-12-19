import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const AGG = {
  sum: (v) => v.reduce((a, b) => a + b, 0),
  avg: (v) => v.reduce((a, b) => a + b, 0) / v.length,
  min: (v) => Math.min(...v),
  max: (v) => Math.max(...v),
  count: (v) => v.length,
  median: (v) => {
    const s = [...v].sort((a, b) => a - b),
      m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  },
};
export default svc({
  id: "OFF-201",
  lab: "OFFLAB",
  title: "Pivot-table engine: group by rows and columns, aggregate, subtotals & percent of total",
  summary:
    "Builds a pivot table from flat records: choose a row field, an optional column field, a value field and an aggregate (sum, average, count, min, max, median), with row and column totals, grand total, percent-of-total, a filter expression by field and a sorted view, as a spreadsheet pivot does.",
  fields: [
    f("records", "json", [
      { dept: "ICT", quarter: "Q1", item: "Laptops", amount: 450000 },
      { dept: "ICT", quarter: "Q2", item: "Routers", amount: 180000 },
      { dept: "Finance", quarter: "Q1", item: "Software", amount: 220000 },
      { dept: "Finance", quarter: "Q2", item: "Laptops", amount: 300000 },
      { dept: "Library", quarter: "Q1", item: "Books", amount: 90000 },
      { dept: "Library", quarter: "Q2", item: "Books", amount: 120000 },
      { dept: "ICT", quarter: "Q2", item: "Laptops", amount: 150000 },
    ]),
    f("rowField", "text", "dept"),
    f("colField", "text", "quarter"),
    f("valueField", "text", "amount"),
    f("aggregate", "text", "sum", "aggregate", ["sum", "avg", "count", "min", "max", "median"]),
    f("filterField", "text", ""),
    f("filterEquals", "text", ""),
    f("sortBy", "text", "total-desc", "sort", ["key", "total-desc", "total-asc"]),
  ],
  run(i) {
    need(
      Array.isArray(i.records) && i.records.length >= 1 && AGG[i.aggregate],
      "records[] and a valid aggregate",
    );
    let R = i.records;
    if (i.filterField) R = R.filter((r) => String(r[i.filterField]) === i.filterEquals);
    need(R.length, "filter removed every record");
    need(
      R.every(
        (r) =>
          i.rowField in r &&
          (!i.colField || i.colField in r) &&
          (i.aggregate === "count" || Number.isFinite(+r[i.valueField])),
      ),
      `every record needs "${i.rowField}"${i.colField ? `, "${i.colField}"` : ""} and a numeric "${i.valueField}"`,
    );
    const rows = [...new Set(R.map((r) => r[i.rowField]))],
      cols = i.colField ? [...new Set(R.map((r) => r[i.colField]))].sort() : ["(all)"],
      agg = (sub) => (sub.length ? AGG[i.aggregate](sub.map((r) => +r[i.valueField] || 0)) : null),
      cell = (rv, cv) =>
        agg(R.filter((r) => r[i.rowField] === rv && (!i.colField || r[i.colField] === cv))),
      grand = agg(R);
    let T = rows.map((rv) => ({
      key: rv,
      cells: cols.map((cv) => cell(rv, cv)),
      total: agg(R.filter((r) => r[i.rowField] === rv)),
    }));
    T =
      i.sortBy === "key"
        ? T.sort((a, b) => String(a.key).localeCompare(String(b.key)))
        : T.sort((a, b) => (i.sortBy === "total-asc" ? a.total - b.total : b.total - a.total));
    return {
      recordsUsed: R.length,
      aggregate: i.aggregate,
      columns: cols,
      rows: T.map((t) => ({
        [i.rowField]: t.key,
        ...Object.fromEntries(
          cols.map((c, k) => [c, t.cells[k] === null ? null : round(t.cells[k], 2)]),
        ),
        TOTAL: round(t.total, 2),
        pctOfGrandTotal: i.aggregate === "sum" ? round((t.total / grand) * 100, 1) : null,
      })),
      columnTotals: Object.fromEntries(
        cols.map((c) => [c, round(agg(R.filter((r) => !i.colField || r[i.colField] === c)), 2)]),
      ),
      grandTotal: round(grand, 2),
      emptyCells: T.reduce((s, t) => s + t.cells.filter((c) => c === null).length, 0),
      note: "Grand total of an average or median is computed over all records, not the average of the row averages.",
    };
  },
});
