import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, rng, VErr } from "../../core/util.mjs";
import { sd, median, quantile, ols, pearson } from "../../core/stats.mjs";
export default svc({
  id: "AIL-007",
  lab: "AILAB",
  title: "Train / validation / test split designer",
  summary:
    "Seeded (reproducible) stratified split of a dataset; verifies class balance in each partition and detects duplicate-row leakage across splits.",
  fields: [
    f(
      "csv",
      "area",
      "age,income,tenure,churn\n23,28000,1,yes\n35,52000,8,no\n41,61000,12,no\n29,34000,2,yes\n52,80000,20,no\n31,39000,3,yes\n45,70000,15,no\n27,30000,1,yes\n38,55000,9,no\n24,26000,2,yes\n49,76000,18,no\n33,41000,4,yes\n55,85000,22,no\n26,29000,1,yes\n42,64000,13,no\n30,36000,2,yes",
    ),
    f("target", "text", "churn"),
    f("trainPct", "number", 60),
    f("valPct", "number", 20),
    f("seed", "text", "42"),
  ],
  run(i) {
    const { head, rows } = csv(i.csv),
      t = head.indexOf(i.target);
    need(t >= 0, `target column "${i.target}" not found`);
    const testPct = 100 - i.trainPct - i.valPct;
    need(
      i.trainPct > 0 && i.valPct >= 0 && testPct > 0,
      "percentages must leave a positive test share",
    );
    const r = rng(i.seed),
      groups = {};
    rows.forEach((row, k) => (groups[row[t]] ||= []).push(k));
    const split = { train: [], validation: [], test: [] };
    for (const idx of Object.values(groups)) {
      const s = [...idx].sort(() => r() - 0.5),
        nt = Math.round((s.length * i.trainPct) / 100),
        nv = Math.round((s.length * i.valPct) / 100);
      split.train.push(...s.slice(0, nt));
      split.validation.push(...s.slice(nt, nt + nv));
      split.test.push(...s.slice(nt + nv));
    }
    const dist = (ix) =>
        Object.fromEntries(
          Object.keys(groups).map((g) => [g, ix.filter((k) => rows[k][t] === g).length]),
        ),
      key = (k) => rows[k].join("|"),
      trainKeys = new Set(split.train.map(key)),
      leak = [...split.validation, ...split.test].filter((k) => trainKeys.has(key(k)));
    return {
      sizes: {
        train: split.train.length,
        validation: split.validation.length,
        test: split.test.length,
      },
      classBalance: {
        overall: dist(rows.map((_, k) => k)),
        train: dist(split.train),
        validation: dist(split.validation),
        test: dist(split.test),
      },
      leakage: {
        duplicateRowsAcrossSplits: leak.length,
        rows: leak.map((k) => k + 2),
        warning: leak.length
          ? "Identical rows appear in train and evaluation data: metrics will be inflated"
          : undefined,
      },
      indices: {
        train: split.train.sort((a, b) => a - b),
        validation: split.validation.sort((a, b) => a - b),
        test: split.test.sort((a, b) => a - b),
      },
      reproducibilityHash: sha(JSON.stringify(split)).slice(0, 12),
    };
  },
});
