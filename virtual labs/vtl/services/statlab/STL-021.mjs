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
  id: "STL-021",
  lab: "STATLAB",
  title: "Forecast method comparison with error measures",
  summary:
    "Holds out the last h points and compares naive, moving-average, simple exponential smoothing (alpha optimised) and Holt linear trend by MAE, RMSE and MAPE; recommends one and forecasts ahead.",
  fields: [
    f(
      "series",
      "json",
      [
        112, 118, 132, 129, 121, 135, 148, 148, 136, 119, 104, 118, 115, 126, 141, 135, 125, 149,
        170, 170,
      ],
    ),
    f("holdout", "number", 4),
    f("window", "number", 3),
  ],
  run(i) {
    const y = nums(i.series),
      h = Math.trunc(i.holdout);
    need(h >= 1 && y.length - h >= 6, "series too short for this holdout");
    const train = y.slice(0, y.length - h),
      test = y.slice(-h),
      ses = (tr, al) => {
        let l = tr[0];
        for (const v of tr.slice(1)) l = al * v + (1 - al) * l;
        return l;
      },
      holt = (tr, al, be, hh) => {
        let l = tr[0],
          t = tr[1] - tr[0];
        for (const v of tr.slice(1)) {
          const pl = l;
          l = al * v + (1 - al) * (l + t);
          t = be * (l - pl) + (1 - be) * t;
        }
        return Array.from({ length: hh }, (_, k) => l + (k + 1) * t);
      },
      errs = (fc) => ({
        MAE: round(mean(test.map((v, k) => Math.abs(v - fc[k]))), 3),
        RMSE: round(Math.sqrt(mean(test.map((v, k) => (v - fc[k]) ** 2))), 3),
        MAPE: round(mean(test.map((v, k) => Math.abs((v - fc[k]) / v))) * 100, 2),
      });
    let ba = 0.1,
      bm = Infinity;
    for (let a = 0.05; a <= 0.95; a += 0.05) {
      let l = train[0],
        e = 0;
      for (const v of train.slice(1)) {
        e += (v - l) ** 2;
        l = a * v + (1 - a) * l;
      }
      if (e < bm) {
        bm = e;
        ba = a;
      }
    }
    let hb = [0.5, 0.2],
      hm = Infinity;
    for (let a = 0.1; a <= 0.9; a += 0.2)
      for (let b = 0.1; b <= 0.9; b += 0.2) {
        const pred = [];
        for (let k = 6; k < train.length; k++) pred.push(holt(train.slice(0, k), a, b, 1)[0]);
        const e = mean(pred.map((p, k) => (train[k + 6] - p) ** 2));
        if (e < hm) {
          hm = e;
          hb = [a, b];
        }
      }
    const M = [
      { method: "Naive (last value)", fc: Array(h).fill(train.at(-1)), nx: y.at(-1) },
      {
        method: `Moving average (${i.window})`,
        fc: Array(h).fill(mean(train.slice(-i.window))),
        nx: mean(y.slice(-i.window)),
      },
      { method: `SES (alpha=${round(ba, 2)})`, fc: Array(h).fill(ses(train, ba)), nx: ses(y, ba) },
      {
        method: `Holt (alpha=${round(hb[0], 2)}, beta=${round(hb[1], 2)})`,
        fc: holt(train, hb[0], hb[1], h),
        nx: holt(y, hb[0], hb[1], 1)[0],
      },
    ]
      .map((m) => ({
        method: m.method,
        forecast: m.fc.map((v) => round(v, 1)),
        ...errs(m.fc),
        nx: m.nx,
      }))
      .sort((a, b) => a.RMSE - b.RMSE);
    return {
      holdoutActual: test,
      ranking: M.map(({ nx, ...r }) => r),
      recommended: M[0].method,
      nextPeriodForecast: round(M[0].nx, 1),
      caution:
        "Errors from a short holdout are noisy; re-evaluate with rolling origin where possible.",
    };
  },
});
