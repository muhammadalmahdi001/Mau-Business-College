import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
const hw = (y, m, a, b, g) => {
  const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
  let L = mean(y.slice(0, m)),
    Tr = (mean(y.slice(m, 2 * m)) - mean(y.slice(0, m))) / m;
  const S = y.slice(0, m).map((v) => v - L),
    fit = [];
  let sse = 0;
  for (let t = 0; t < y.length; t++) {
    const s = S[t % m],
      pred = L + Tr + s;
    if (t >= m) {
      fit[t] = pred;
      sse += (y[t] - pred) ** 2;
    }
    const Ln = a * (y[t] - s) + (1 - a) * (L + Tr);
    Tr = b * (Ln - L) + (1 - b) * Tr;
    S[t % m] = g * (y[t] - Ln) + (1 - g) * s;
    L = Ln;
  }
  return { L, Tr, S, fit, sse };
};
export default svc({
  id: "STL-205",
  lab: "STATLAB",
  title: "Holt-Winters additive forecasting: parameter search, holdout accuracy vs seasonal-naive",
  summary:
    "Fits triple exponential smoothing (level, trend, additive seasonality) by grid-searching alpha, beta, gamma to minimise one-step squared error, forecasts ahead, and judges it honestly by a holdout of the last full season against the seasonal-naive forecast.",
  fields: [
    f(
      "series",
      "json",
      [
        112, 118, 132, 129, 121, 135, 148, 148, 136, 119, 104, 118, 115, 126, 141, 135, 125, 149,
        170, 170, 158, 133, 114, 140, 145, 150, 178, 163, 172, 178, 199, 199, 184, 162, 146, 166,
      ],
    ),
    f("seasonLength", "number", 12),
    f("horizon", "number", 6),
  ],
  run(i) {
    const y = i.series,
      m = i.seasonLength;
    need(
      Array.isArray(y) &&
        y.every(Number.isFinite) &&
        Number.isInteger(m) &&
        m >= 2 &&
        y.length >= 3 * m &&
        i.horizon >= 1 &&
        i.horizon <= 3 * m,
      `need >= 3 seasons (${3 * m} points), horizon 1-${3 * m}`,
    );
    const grid = [0.1, 0.3, 0.5, 0.7, 0.9],
      best = (data) => {
        let b = null;
        for (const a of grid)
          for (const be of [0.01, 0.05, 0.1, 0.3])
            for (const g of grid) {
              const r = hw(data, m, a, be, g);
              if (!b || r.sse < b.r.sse) b = { a, be, g, r };
            }
        return b;
      };
    const train = y.slice(0, y.length - m),
      hold = y.slice(-m),
      bt = best(train),
      fc = (r, h) =>
        Array.from({ length: h }, (_, k) => r.L + (k + 1) * r.Tr + r.S[(train.length + k) % m]),
      pred = fc(bt.r, m),
      naive = train.slice(-m),
      mae = (p) => hold.reduce((s, v, k) => s + Math.abs(v - p[k]), 0) / m;
    const full = best(y),
      ff = Array.from(
        { length: i.horizon },
        (_, k) => full.r.L + (k + 1) * full.r.Tr + full.r.S[(y.length + k) % m],
      ),
      xs = [...y.map((_, k) => `t${k + 1}`), ...ff.map((_, k) => `f${k + 1}`)];
    return {
      observations: y.length,
      seasonLength: m,
      parametersChosen: { alpha: full.a, beta: full.be, gamma: full.g },
      oneStepSse: round(full.r.sse, 1),
      holdout: {
        seasonHeldOut: hold,
        holtWintersForecast: pred.map((v) => round(v, 1)),
        seasonalNaiveForecast: naive,
        maeHoltWinters: round(mae(pred), 2),
        maeSeasonalNaive: round(mae(naive), 2),
        holtWintersBeatsNaive: mae(pred) < mae(naive),
      },
      forecast: ff.map((v, k) => ({ step: k + 1, value: round(v, 1) })),
      finalLevel: round(full.r.L, 2),
      finalTrendPerPeriod: round(full.r.Tr, 3),
      seasonalIndices: full.r.S.map((v) => round(v, 2)),
      note: "A forecast earns trust only by beating the naive benchmark out of sample. With multiplicative seasonality (swings grow with level) use the multiplicative form or model the logarithm.",
      svg: lineChart({
        title: "History and forecast",
        xs,
        series: [
          { name: "actual", values: [...y, ...Array(ff.length).fill(NaN)] },
          { name: "forecast", values: [...Array(y.length - 1).fill(NaN), y.at(-1), ...ff] },
        ],
      }),
    };
  },
});
