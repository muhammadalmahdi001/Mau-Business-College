import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// Gompertz-Makeham mortality with SYNTHETIC parameters for teaching: not a published life table.
export default svc({
  id: "INS-105",
  lab: "INSLAB",
  title: "Life insurance & annuity pricing from a mortality law",
  summary:
    "Builds a survival curve from a parametric Gompertz-Makeham mortality law (synthetic parameters), then prices term, whole-life and endowment assurances and a life annuity by present values, with net and loaded premiums.",
  fields: [
    f("age", "number", 35),
    f("termYears", "number", 20),
    f("sumAssured", "number", 2000000),
    f("interestPct", "number", 7),
    f("annuityAge", "number", 60),
    f("annuityPerYear", "number", 120000),
    f("loadingPct", "number", 20),
    f("A", "number", 0.0007),
    f("B", "number", 0.00004),
    f("c", "number", 1.1, "Gompertz growth: mortality rises ~c per year of age"),
    f("maxAge", "number", 110),
  ],
  run(i) {
    need(i.age >= 0 && i.age < i.maxAge && i.c > 1 && i.interestPct > -50, "age<maxAge, c>1");
    const v = 1 / (1 + i.interestPct / 100),
      px = (x) => Math.exp(-(i.A + (i.B * i.c ** x * (i.c - 1)) / Math.log(i.c))),
      surv = (x0, t) => {
        let p = 1;
        for (let k = 0; k < t; k++) {
          if (x0 + k >= i.maxAge) return 0;
          p *= px(x0 + k);
        }
        return p;
      },
      term = (x, n) => {
        let a = 0,
          an = 0;
        for (let k = 0; k < n; k++) {
          const kp = surv(x, k),
            q = 1 - px(x + k);
          a += v ** (k + 1) * kp * q;
          an += v ** k * kp;
        }
        return { A: a, annuityDue: an };
      },
      t = term(i.age, i.termYears),
      tp = surv(i.age, i.termYears),
      endow = t.A + v ** i.termYears * tp,
      whole = term(i.age, i.maxAge - i.age),
      ann = (() => {
        let a = 0;
        for (let k = 0; k < i.maxAge - i.annuityAge; k++) a += v ** k * surv(i.annuityAge, k);
        return a;
      })(),
      L = 1 + i.loadingPct / 100;
    return {
      assumptions:
        "Gompertz-Makeham synthetic mortality: for teaching only, not a basis for real pricing",
      survivalProbabilities: Object.fromEntries(
        [10, 20, 30, 40].map((k) => [`from ${i.age}, survive ${k}y`, round(surv(i.age, k), 4)]),
      ),
      term: {
        netSinglePremiumPerUnit: round(t.A, 5),
        netAnnualPremium: round((i.sumAssured * t.A) / t.annuityDue, 0),
        loadedAnnualPremium: round(((i.sumAssured * t.A) / t.annuityDue) * L, 0),
        probabilityOfDeathInTermPct: round((1 - tp) * 100, 2),
      },
      endowment: {
        netAnnualPremium: round((i.sumAssured * endow) / t.annuityDue, 0),
        loadedAnnualPremium: round(((i.sumAssured * endow) / t.annuityDue) * L, 0),
      },
      wholeLife: {
        netAnnualPremium: round((i.sumAssured * whole.A) / whole.annuityDue, 0),
        loadedAnnualPremium: round(((i.sumAssured * whole.A) / whole.annuityDue) * L, 0),
      },
      lifeAnnuity: {
        annuityDueFactor: round(ann, 3),
        singlePremiumNet: round(ann * i.annuityPerYear, 0),
        singlePremiumLoaded: round(ann * i.annuityPerYear * L, 0),
        expectedPaymentYears: round(
          ann * 0 +
            (() => {
              let s = 0;
              for (let k = 0; k < i.maxAge - i.annuityAge; k++) s += surv(i.annuityAge, k + 1);
              return s;
            })(),
          1,
        ),
      },
    };
  },
});
