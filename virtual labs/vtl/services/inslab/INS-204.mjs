import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { solve } from "../../core/stats.mjs";
const pois = (l, k) => {
  let p = Math.exp(-l);
  for (let j = 1; j <= k; j++) p *= l / j;
  return p;
};
export default svc({
  id: "INS-204",
  lab: "INSLAB",
  title: "Bonus-malus (no-claims discount) system as a Markov chain: stationary premium & fairness",
  summary:
    "Models a no-claims-discount scale: every claim-free year moves a policyholder down one level, each claim moves them up a set number of levels. Builds the transition matrix for a Poisson claim frequency, solves the stationary distribution, the average premium relative to base and the years to climb back, and tests whether the system stays revenue-neutral.",
  fields: [
    f("premiumFactorsPct", "json", [100, 90, 80, 70, 60, 50]),
    f("upLevelsPerClaim", "number", 2),
    f("claimFrequency", "number", 0.12),
    f("startLevel", "number", 0),
  ],
  run(i) {
    const F = i.premiumFactorsPct,
      n = F.length;
    need(
      n >= 3 &&
        n <= 20 &&
        F.every((x, k) => x > 0 && (!k || x <= F[k - 1])) &&
        Number.isInteger(i.upLevelsPerClaim) &&
        i.upLevelsPerClaim >= 1 &&
        i.claimFrequency > 0 &&
        i.claimFrequency < 2 &&
        Number.isInteger(i.startLevel) &&
        i.startLevel >= 0 &&
        i.startLevel < n,
      "premium factors non-increasing (level 0 = worst), up >= 1, frequency in (0,2)",
    );
    const P = Array.from({ length: n }, () => Array(n).fill(0));
    for (let s = 0; s < n; s++) {
      P[s][Math.min(n - 1, s + 1)] += pois(i.claimFrequency, 0);
      let rest = 1 - pois(i.claimFrequency, 0);
      for (let k = 1; k <= 25; k++) {
        const pk = pois(i.claimFrequency, k);
        P[s][Math.max(0, s + 1 - 0 - 1 - 0 + 0)] += 0;
        rest -= pk;
        const to = Math.max(0, Math.min(n - 1, s - k * i.upLevelsPerClaim));
        P[s][to] += pk;
      }
      P[s][0] += Math.max(0, rest);
    }
    // Level index: n-1 = best (lowest premium). Claim-free: move toward n-1; claims: move toward 0.
    for (let s = 0; s < n; s++) {
      P[s].fill(0);
      P[s][Math.min(n - 1, s + 1)] += pois(i.claimFrequency, 0);
      let used = pois(i.claimFrequency, 0);
      for (let k = 1; k <= 30; k++) {
        const pk = pois(i.claimFrequency, k);
        used += pk;
        P[s][Math.max(0, s - k * i.upLevelsPerClaim)] += pk;
      }
      P[s][0] += Math.max(0, 1 - used);
    }
    const A = Array.from({ length: n }, (_, r) =>
        r === n - 1 ? Array(n).fill(1) : P.map((row, a) => row[r] - (a === r ? 1 : 0)),
      ),
      pi = solve(
        A,
        Array.from({ length: n }, (_, r) => (r === n - 1 ? 1 : 0)),
      ),
      avg = pi.reduce((s, p, k) => s + p * F[k], 0);
    let v = Array(n).fill(0);
    v[i.startLevel] = 1;
    const path = [];
    for (let y = 1; y <= 10; y++) {
      v = v.map((_, j) => v.reduce((t, x, a) => t + x * P[a][j], 0));
      path.push({
        year: y,
        expectedPremiumPct: round(
          v.reduce((s, p, k) => s + p * F[k], 0),
          2,
        ),
      });
    }
    return {
      levels: F.map((p, k) => ({
        level: k,
        premiumPct: p,
        stationaryShare: round(pi[k] * 100, 2),
      })),
      stationaryAveragePremiumPct: round(avg, 2),
      revenueNeutralityGapPct: round(avg - 100, 2),
      reading:
        avg < 100
          ? `Average premium is ${round(100 - avg, 1)}% below base: base premiums must be raised by about ${round((100 / avg - 1) * 100, 1)}% for the scheme to stay revenue-neutral.`
          : "Average premium at or above base.",
      yearsToReachBestLevelFromWorst: n - 1,
      expectedPremiumFromStartLevel: path,
      probabilityClaimFreeYear: round(pois(i.claimFrequency, 0) * 100, 2),
      note: "Bonus-malus rewards good risk but also encourages policyholders to absorb small claims themselves (hunger for bonus), which lowers reported frequency.",
    };
  },
});
