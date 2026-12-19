import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, rng, VErr } from "../../core/util.mjs";
import { sd, median, quantile, ols, pearson } from "../../core/stats.mjs";
export default svc({
  id: "AIL-004",
  lab: "AILAB",
  title: "Missing-value treatment workbench",
  summary:
    "Profiles missing data per column and applies a chosen strategy (mean/median/mode/constant/drop) with before/after statistics and a warning when imputation would distort the distribution.",
  fields: [
    f(
      "csv",
      "area",
      "age,income,region\n23,28000,north\n35,,south\n41,61000,\n29,34000,north\n,80000,south\n31,39000,north\n45,?,south",
    ),
    f("numericStrategy", "text", "median", "mean | median | drop"),
    f("categoricalStrategy", "text", "mode", "mode | unknown | drop"),
  ],
  run(i) {
    const { head, rows } = csv(i.csv),
      miss = (v) => ["", "NA", "N/A", "null", "?", "NaN"].includes(String(v).trim()),
      cols = head.map((h, k) => {
        const vals = rows.map((r) => r[k] ?? ""),
          present = vals.filter((v) => !miss(v)),
          numeric = present.length > 0 && present.every((v) => !isNaN(Number(v)));
        return {
          name: h,
          k,
          numeric,
          missing: vals.length - present.length,
          pct: round(((vals.length - present.length) / vals.length) * 100, 1),
          present,
        };
      });
    const fill = {},
      report = [];
    for (const c of cols) {
      if (!c.missing) continue;
      let v;
      if (c.numeric) {
        const n = c.present.map(Number);
        need(
          ["mean", "median", "drop"].includes(i.numericStrategy),
          "numericStrategy: mean|median|drop",
        );
        v =
          i.numericStrategy === "mean"
            ? mean(n)
            : i.numericStrategy === "median"
              ? median(n)
              : null;
        if (v !== null)
          report.push({
            column: c.name,
            strategy: i.numericStrategy,
            fillValue: round(v, 2),
            sdBefore: round(sd(n), 2),
            sdAfter: round(sd([...n, ...Array(c.missing).fill(v)]), 2),
            warning: c.pct > 30 ? "More than 30% missing: imputation may bias results" : undefined,
          });
      } else {
        need(
          ["mode", "unknown", "drop"].includes(i.categoricalStrategy),
          "categoricalStrategy: mode|unknown|drop",
        );
        if (i.categoricalStrategy === "mode") {
          const cnt = {};
          c.present.forEach((x) => (cnt[x] = (cnt[x] || 0) + 1));
          v = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
        } else if (i.categoricalStrategy === "unknown") v = "unknown";
        else v = null;
        if (v !== null)
          report.push({ column: c.name, strategy: i.categoricalStrategy, fillValue: v });
      }
      fill[c.name] = v;
    }
    const out = rows
      .filter((r) => !cols.some((c) => miss(r[c.k] ?? "") && fill[c.name] === null))
      .map((r) => r.map((v, k) => (miss(v ?? "") ? fill[head[k]] : v)));
    return {
      profile: cols.map(({ present, k, ...c }) => c),
      actions: report,
      rowsBefore: rows.length,
      rowsAfter: out.length,
      cleanedCsv: [head.join(","), ...out.map((r) => r.join(","))].join("\n"),
    };
  },
});
