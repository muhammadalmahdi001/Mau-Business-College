import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
import * as S from "../../core/stats.mjs";
const {
  mean,
  sd,
  variance,
  median,
  quantile,
  nums,
  tcdf,
  tinv,
  ncdf,
  ninv,
  lgamma,
  chi2sf,
  ibeta,
  ols,
  pearson,
  rank,
} = S;
export default svc({
  id: "STL-005",
  lab: "STATLAB",
  title: "Frequency distribution builder",
  summary:
    "Builds a grouped frequency table (Sturges or chosen class count): class limits, midpoints, frequency, relative and cumulative frequency, with modal class.",
  fields: [
    f("data", "json", [12, 15, 11, 18, 20, 14, 15, 22, 17, 15, 13, 19, 16, 25, 14]),
    f("classes", "number", 0, "0 = Sturges"),
  ],
  run(i) {
    const d = nums(i.data),
      n = d.length,
      k = i.classes > 0 ? Math.trunc(i.classes) : Math.ceil(1 + Math.log2(n)),
      lo = Math.min(...d),
      hi = Math.max(...d),
      w = Math.max(1, Math.ceil((hi - lo + 1) / k));
    let cum = 0;
    const rows = Array.from({ length: k }, (_, j) => {
      const a = lo + j * w,
        b = a + w - 1,
        fr = d.filter((x) => x >= a && x <= b).length;
      cum += fr;
      return {
        class: `${a}-${b}`,
        midpoint: (a + b) / 2,
        frequency: fr,
        relative: round(fr / n, 3),
        cumulative: cum,
        cumulativePct: round((cum / n) * 100, 1),
      };
    });
    const top = rows.reduce((a, b) => (b.frequency > a.frequency ? b : a));
    return {
      n,
      range: hi - lo,
      classCount: k,
      classWidth: w,
      table: rows,
      modalClass: top.class,
      groupedMean: round(sum(rows.map((r) => r.midpoint * r.frequency)) / n, 2),
      checkSum: sum(rows.map((r) => r.frequency)) === n,
    };
  },
});
