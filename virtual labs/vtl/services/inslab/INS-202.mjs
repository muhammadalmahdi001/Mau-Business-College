import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
export default svc({
  id: "INS-202",
  lab: "INSLAB",
  title:
    "Ruin theory: Cramér-Lundberg surplus process, exact ruin probability, Lundberg bound & simulation",
  summary:
    "Models an insurer's surplus (initial capital plus premium income minus Poisson claims with exponential sizes), computes the exact ruin probability, the adjustment coefficient and Lundberg exponential bound, checks them against a seeded Monte-Carlo simulation of finite-horizon ruin and shows how much capital or loading is needed for a target ruin probability.",
  fields: [
    f("initialCapital", "number", 50),
    f("claimRatePerYear", "number", 10),
    f("meanClaim", "number", 10),
    f("premiumLoadingPct", "number", 20),
    f("horizonYears", "number", 20),
    f("paths", "number", 4000),
    f("targetRuinPct", "number", 1),
    f("seed", "text", "ruin-1"),
  ],
  run(i) {
    need(
      i.initialCapital >= 0 &&
        i.claimRatePerYear > 0 &&
        i.meanClaim > 0 &&
        i.premiumLoadingPct > 0 &&
        i.horizonYears > 0 &&
        i.paths >= 200 &&
        i.paths <= 50000 &&
        i.targetRuinPct > 0 &&
        i.targetRuinPct < 100,
      "check ranges (loading must be > 0 or ruin is certain)",
    );
    const lam = i.claimRatePerYear,
      mu = i.meanClaim,
      th = i.premiumLoadingPct / 100,
      c = lam * mu * (1 + th),
      R = 1 / mu - lam / c,
      psi = (u) => (1 / (1 + th)) * Math.exp(-(th / (mu * (1 + th))) * u),
      r = rng(i.seed);
    let ruined = 0,
      tsum = 0;
    for (let k = 0; k < i.paths; k++) {
      let t = 0,
        u = i.initialCapital;
      for (;;) {
        const dt = -Math.log(1 - r()) / lam;
        t += dt;
        if (t > i.horizonYears) break;
        u += c * dt - -mu * Math.log(1 - r());
        if (u < 0) {
          ruined++;
          tsum += t;
          break;
        }
      }
    }
    const target = i.targetRuinPct / 100,
      uNeed = Math.max(0, -Math.log(target * (1 + th)) * ((mu * (1 + th)) / th)),
      thNeed = (() => {
        let lo = 0.001,
          hi = 20;
        for (let k = 0; k < 80; k++) {
          const m = (lo + hi) / 2;
          (1 / (1 + m)) * Math.exp(-(m / (mu * (1 + m))) * i.initialCapital) > target
            ? (lo = m)
            : (hi = m);
        }
        return hi;
      })();
    return {
      premiumIncomePerYear: round(c, 2),
      expectedClaimsPerYear: round(lam * mu, 2),
      adjustmentCoefficientR: +R.toPrecision(5),
      exactUltimateRuinProbabilityPct: round(psi(i.initialCapital) * 100, 3),
      lundbergBoundPct: round(Math.exp(-R * i.initialCapital) * 100, 3),
      simulatedFiniteHorizonRuinPct: round((ruined / i.paths) * 100, 2),
      simulatedStdErrPct: round(
        Math.sqrt(((ruined / i.paths) * (1 - ruined / i.paths)) / i.paths) * 100,
        2,
      ),
      meanYearsToRuinWhenRuined: ruined ? round(tsum / ruined, 2) : null,
      capitalNeededForTargetRuin: round(uNeed, 2),
      loadingNeededForTargetRuinPct: round(thNeed * 100, 2),
      reading:
        "Finite-horizon ruin is below the ultimate ruin probability (psi), which is below the Lundberg bound exp(-R u). More capital and more loading both cut ruin exponentially; zero or negative loading means ruin is certain.",
    };
  },
});
