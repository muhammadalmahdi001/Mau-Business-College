import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "INS-205",
  lab: "INSLAB",
  title: "Life-policy net premium & prospective reserve: term and endowment, by policy year",
  summary:
    "Computes the net level annual premium for a term or endowment assurance (benefit paid at end of year of death) from mortality and interest, then the prospective policy reserve at each duration as the present value of future benefits minus future premiums, with a check that the reserve starts at zero and ends at zero (term) or the sum assured (endowment).",
  fields: [
    f("product", "text", "term", "product", ["term", "endowment"]),
    f("age", "number", 35),
    f("termYears", "number", 20),
    f("sumAssured", "number", 1000000),
    f("interestPct", "number", 5),
    f("A", "number", 0.0005),
    f("B", "number", 0.00007),
    f("c", "number", 1.1),
  ],
  run(i) {
    need(
      i.age >= 0 &&
        i.age <= 100 &&
        Number.isInteger(i.termYears) &&
        i.termYears >= 1 &&
        i.age + i.termYears <= 110 &&
        i.sumAssured > 0 &&
        i.interestPct >= 0 &&
        i.c > 1 &&
        i.B > 0,
      "age+term <= 110, c>1, B>0",
    );
    const v = 1 / (1 + i.interestPct / 100),
      lc = Math.log(i.c),
      q = (x) => 1 - Math.exp(-(i.A + (i.B * i.c ** x * (i.c - 1)) / lc)),
      n = i.termYears,
      endow = i.product === "endowment";
    const val = (t) => {
        let surv = 1,
          A = 0,
          a = 0;
        const m = n - t;
        for (let k = 0; k < m; k++) {
          const x = i.age + t + k;
          a += surv * v ** k;
          A += surv * q(x) * v ** (k + 1);
          surv *= 1 - q(x);
        }
        if (endow) A += surv * v ** m;
        return { A, a };
      },
      v0 = val(0),
      P = (i.sumAssured * v0.A) / v0.a;
    const rows = [];
    for (let t = 0; t <= n; t++) {
      const x = t === n ? { A: endow ? 1 : 0, a: 0 } : val(t);
      rows.push({
        year: t,
        age: i.age + t,
        reservePerPolicy: round(i.sumAssured * x.A - P * x.a, 2),
        reservePctOfSumAssured: round(((i.sumAssured * x.A - P * x.a) / i.sumAssured) * 100, 2),
      });
    }
    return {
      product: i.product,
      netAnnualPremium: round(P, 2),
      premiumRatePerThousand: round((P / i.sumAssured) * 1000, 3),
      presentValueBenefits: round(i.sumAssured * v0.A, 2),
      annuityDueFactor: round(v0.a, 4),
      reserves: rows,
      startReserveZero: Math.abs(rows[0].reservePerPolicy) < 0.01,
      endReserve: rows.at(-1).reservePerPolicy,
      peakReserve: rows.reduce((b, r) => (r.reservePerPolicy > b.reservePerPolicy ? r : b))
        .reservePerPolicy,
      note: "Net premium excludes expenses, profit and lapses; office premium adds loadings. The reserve is the liability the insurer must hold so that future premiums plus reserve fund the benefits.",
    };
  },
});
