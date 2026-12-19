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
  id: "STL-019",
  lab: "STATLAB",
  title: "Time-series decomposition & seasonal forecast",
  summary:
    "Centred moving-average trend, additive seasonal indices, deseasonalised series, linear trend and a seasonally adjusted forecast for the next periods.",
  fields: [
    f("series", "json", [20, 32, 41, 24, 23, 36, 46, 27, 26, 40, 50, 30, 29, 43, 55, 33]),
    f("period", "number", 4),
    f("forecastAhead", "number", 4),
  ],
  run(i) {
    const y = nums(i.series),
      m = Math.trunc(i.period),
      n = y.length;
    need(m >= 2 && n >= 2 * m, "need at least two full seasons");
    const w = (k) =>
        m % 2 === 0
          ? (sum(y.slice(k - m / 2 + 1, k + m / 2)) + (y[k - m / 2] + y[k + m / 2]) / 2) / m
          : mean(y.slice(k - (m - 1) / 2, k + (m - 1) / 2 + 1)),
      h = Math.floor(m / 2),
      trend = y.map((_, k) => (k >= h && k < n - h ? w(k) : null)),
      dt = y.map((v, k) => (trend[k] === null ? null : v - trend[k])),
      raw = Array.from({ length: m }, (_, s) => {
        const v = dt.filter((d, k) => d !== null && k % m === s);
        return v.length ? mean(v) : 0;
      }),
      adj = mean(raw),
      seas = raw.map((v) => v - adj),
      ds = y.map((v, k) => v - seas[k % m]),
      t = ds.map((_, k) => k + 1),
      mt = mean(t),
      md = mean(ds),
      b = sum(t.map((v, k) => (v - mt) * (ds[k] - md))) / sum(t.map((v) => (v - mt) ** 2)),
      a = md - b * mt;
    return {
      period: m,
      trendMA: trend.map((v) => (v === null ? null : round(v, 2))),
      seasonalIndices: seas.map((v, s) => ({ position: s + 1, index: round(v, 3) })),
      seasonalIndicesSumToZero: Math.abs(sum(seas)) < 1e-9,
      deseasonalised: ds.map((v) => round(v, 2)),
      trendLine: `deseasonalised = ${round(a, 3)} + ${round(b, 3)}·t`,
      forecast: Array.from({ length: i.forecastAhead }, (_, j) => {
        const tt = n + j + 1;
        return { t: tt, forecast: round(a + b * tt + seas[(tt - 1) % m], 2) };
      }),
      method: "Classical additive decomposition",
    };
  },
});
