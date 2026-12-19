import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
const med = (a) => {
  const s = [...a].sort((x, y) => x - y),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export default svc({
  id: "AIL-207",
  lab: "AILAB",
  title:
    "Time-series anomaly detection: rolling z-score, MAD & EWMA control chart scored against labels",
  summary:
    "Generates (or accepts) a series with labelled anomalies and level shifts, runs three detectors (rolling z-score, rolling median/MAD, EWMA control limits), and reports precision, recall and F1 for each, the detection delay on the level shift and the false alarms per 1,000 points so learners can choose a detector and threshold with evidence.",
  fields: [
    f("series", "json", []),
    f("labels", "json", []),
    f("window", "number", 30),
    f("threshold", "number", 3.5),
    f("ewmaLambda", "number", 0.2),
    f("seed", "text", "ts-1"),
  ],
  run(i) {
    let y = i.series,
      lab = i.labels;
    if (!Array.isArray(y) || !y.length) {
      const r = rng(i.seed);
      y = Array.from({ length: 400 }, (_, t) => 50 + 0.5 * Math.sin(t / 25) + r.norm());
      lab = Array(400).fill(0);
      for (const t of [90, 150, 260, 330]) {
        y[t] += 12 * (r() < 0.5 ? 1 : -1);
        lab[t] = 1;
      }
      for (let t = 300; t < 400; t++) y[t] += 8;
    }
    need(
      y.length >= i.window * 2 &&
        y.every(Number.isFinite) &&
        lab.length === y.length &&
        i.window >= 5 &&
        i.threshold > 0 &&
        i.ewmaLambda > 0 &&
        i.ewmaLambda <= 1,
      "series >= 2x window, labels same length, window >= 5",
    );
    const n = y.length,
      W = i.window,
      shiftFrom = !i.series.length ? 300 : 0;
    const z = Array(n).fill(0),
      m = Array(n).fill(0),
      e = Array(n).fill(0);
    for (let t = W; t < n; t++) {
      const w = y.slice(t - W, t),
        mu = w.reduce((a, b) => a + b) / W,
        sd = Math.sqrt(w.reduce((a, b) => a + (b - mu) ** 2, 0) / (W - 1)) || 1e-9;
      z[t] = Math.abs(y[t] - mu) / sd > i.threshold ? 1 : 0;
      const md = med(w),
        mad = med(w.map((v) => Math.abs(v - md))) * 1.4826 || 1e-9;
      m[t] = Math.abs(y[t] - md) / mad > i.threshold ? 1 : 0;
    }
    const res = Array(n).fill(0);
    for (let t = W; t < n; t++) res[t] = y[t] - med(y.slice(t - W, t));
    const rb = res.slice(W, 2 * W),
      rm = rb.reduce((a, b) => a + b) / W,
      sd0 = Math.sqrt(rb.reduce((a, b) => a + (b - rm) ** 2, 0) / (W - 1)) || 1e-9,
      lam = i.ewmaLambda,
      lim = i.threshold * sd0 * Math.sqrt(lam / (2 - lam));
    let ew = 0;
    for (let t = W; t < n; t++) {
      ew = lam * res[t] + (1 - lam) * ew;
      e[t] = Math.abs(ew) > lim ? 1 : 0;
    }
    const score = (p) => {
      let tp = 0,
        fp = 0,
        fn = 0,
        echo = 0;
      for (let t = W; t < n; t++) {
        if (p[t] && lab[t]) tp++;
        else if (p[t] && !lab[t]) {
          if (lab.slice(Math.max(0, t - 8), t).some((x) => x)) echo++;
          else if (!(shiftFrom && t >= shiftFrom)) fp++;
        } else if (!p[t] && lab[t]) fn++;
      }
      const pr = tp + fp ? tp / (tp + fp) : 0,
        rc = tp + fn ? tp / (tp + fn) : 0;
      return {
        truePositives: tp,
        falseAlarms: fp,
        missed: fn,
        precision: round(pr, 3),
        recall: round(rc, 3),
        f1: round(pr + rc ? (2 * pr * rc) / (pr + rc) : 0, 3),
        echoAlarmsAfterAnAnomaly: echo,
        falseAlarmsPer1000: round((fp / (n - W)) * 1000, 1),
        alarmsTotal: p.reduce((a, b) => a + b, 0),
      };
    };
    const shift =
      y.length >= 400 && !i.series.length
        ? {
            firstAlarmAfterShift: {
              "z-score": z.slice(300).indexOf(1),
              MAD: m.slice(300).indexOf(1),
              EWMA: e.slice(300).indexOf(1),
            },
            note: "index = steps after the level shift at t=300 (-1 = never detected)",
          }
        : null;
    return {
      points: n,
      anomaliesLabelled: lab.reduce((a, b) => a + b, 0),
      detectors: { rollingZScore: score(z), rollingMadZ: score(m), ewmaControlChart: score(e) },
      levelShift: shift,
      advice:
        "Spike detectors (z, MAD) find single outliers but adapt to a sustained shift; EWMA catches small persistent shifts but alarms for many steps after a spike. A strong seasonal cycle makes every detector that uses a short baseline alarm on the slope: remove seasonality first. Tune the threshold on labelled history, then monitor false alarms per day.",
    };
  },
});
