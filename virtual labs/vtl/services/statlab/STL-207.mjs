import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { ncdf, lgamma } from "../../core/stats.mjs";
const lb = (n, k, p) =>
  lgamma(n + 1) -
  lgamma(k + 1) -
  lgamma(n - k + 1) +
  (k ? k * Math.log(p) : 0) +
  (n - k ? (n - k) * Math.log(1 - p) : 0);
const pm = (n, k, p) => (p === 0 ? +(k === 0) : p === 1 ? +(k === n) : Math.exp(lb(n, k, p)));
const ppm = (l, k) => Math.exp(k * Math.log(l) - l - lgamma(k + 1));
export default svc({
  id: "STL-207",
  lab: "STATLAB",
  title: "Binomial exact vs Poisson & normal approximations: tail errors and validity rules",
  summary:
    "Computes exact binomial probabilities P(X = k) and P(X <= k), compares them with the Poisson and the continuity-corrected normal approximations over a range of k, reports the maximum absolute error of each and states which approximation the textbook conditions allow.",
  fields: [f("n", "number", 40), f("p", "number", 0.1), f("k", "number", 6)],
  run(i) {
    need(
      Number.isInteger(i.n) &&
        i.n >= 1 &&
        i.n <= 5000 &&
        i.p > 0 &&
        i.p < 1 &&
        Number.isInteger(i.k) &&
        i.k >= 0 &&
        i.k <= i.n,
      "integer n 1-5000, 0<p<1, 0<=k<=n",
    );
    const mu = i.n * i.p,
      sd = Math.sqrt(i.n * i.p * (1 - i.p)),
      lam = mu,
      cdf = (k) => {
        let s = 0;
        for (let j = 0; j <= k; j++) s += pm(i.n, j, i.p);
        return Math.min(1, s);
      },
      pcdf = (k) => {
        let s = 0;
        for (let j = 0; j <= k; j++) s += ppm(lam, j);
        return Math.min(1, s);
      },
      ncd = (k) => ncdf((k + 0.5 - mu) / sd);
    let eP = 0,
      eN = 0,
      eP2 = 0,
      eN2 = 0;
    const lo = Math.max(0, Math.floor(mu - 4 * sd)),
      hi = Math.min(i.n, Math.ceil(mu + 4 * sd)),
      rows = [];
    for (let k = lo; k <= hi; k++) {
      const ex = cdf(k),
        ap = pcdf(k),
        an = ncd(k);
      eP = Math.max(eP, Math.abs(ex - ap));
      eN = Math.max(eN, Math.abs(ex - an));
      eP2 = Math.max(eP2, Math.abs(pm(i.n, k, i.p) - ppm(lam, k)));
      eN2 = Math.max(
        eN2,
        Math.abs(pm(i.n, k, i.p) - (ncdf((k + 0.5 - mu) / sd) - ncdf((k - 0.5 - mu) / sd))),
      );
      if (k >= i.k - 2 && k <= i.k + 2)
        rows.push({
          k,
          exactPmf: round(pm(i.n, k, i.p), 5),
          exactCdf: round(ex, 5),
          poissonCdf: round(ap, 5),
          normalCdf: round(an, 5),
        });
    }
    const okN = mu >= 5 && i.n * (1 - i.p) >= 5,
      okP = i.n >= 20 && i.p <= 0.05;
    return {
      mean: round(mu, 4),
      sd: round(sd, 4),
      atK: {
        k: i.k,
        exactPmf: round(pm(i.n, i.k, i.p), 6),
        exactCdf: round(cdf(i.k), 6),
        exactUpperTail: round(1 - cdf(i.k - 1), 6),
        poissonCdf: round(pcdf(i.k), 6),
        normalWithContinuityCdf: round(ncd(i.k), 6),
        normalWithoutContinuityCdf: round(ncdf((i.k - mu) / sd), 6),
      },
      nearK: rows,
      maxAbsCdfError: { poisson: +eP.toPrecision(3), normal: +eN.toPrecision(3) },
      maxAbsPmfError: { poisson: +eP2.toPrecision(3), normal: +eN2.toPrecision(3) },
      rulesOfThumb: {
        normalOk: okN,
        normalRule: "np >= 5 and n(1-p) >= 5",
        poissonOk: okP,
        poissonRule: "n >= 20 and p <= 0.05",
        recommendation:
          okN && okP
            ? "both allowed: normal if np is large, Poisson if p is tiny"
            : okN
              ? "use the normal approximation"
              : okP
                ? "use the Poisson approximation"
                : "use the exact binomial: neither approximation is safe",
      },
      note: "Always apply the continuity correction (k + 0.5) when approximating a discrete distribution by the normal.",
    };
  },
});
