import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "INS-201",
  lab: "INSLAB",
  title:
    "Life table builder: qx, lx, dx, life expectancy & survival probabilities (Gompertz-Makeham or supplied qx)",
  summary:
    "Builds a full life table from either supplied one-year death probabilities or a Gompertz-Makeham force of mortality (exact integration over each year), derives survivors lx, deaths dx, curtate and complete expectation of life, the median age at death and arbitrary survival and deferred-death probabilities.",
  fields: [
    f("model", "text", "gompertz", "source", ["gompertz", "supplied"]),
    f("A", "number", 0.0005),
    f("B", "number", 0.00007),
    f("c", "number", 1.1),
    f("suppliedQx", "json", []),
    f("radix", "number", 100000),
    f("ageFrom", "number", 30),
    f("ageTo", "number", 40),
  ],
  run(i) {
    need(
      i.radix >= 100 && i.ageFrom >= 0 && i.ageTo > i.ageFrom && i.ageTo <= 120,
      "radix >= 100, 0 <= ageFrom < ageTo <= 120",
    );
    let q;
    if (i.model === "supplied") {
      q = i.suppliedQx;
      need(
        Array.isArray(q) && q.length >= 2 && q.every((x) => x >= 0 && x <= 1) && q.at(-1) === 1,
        "supplied qx: probabilities, last must be 1 (everyone dies eventually)",
      );
    } else {
      need(i.A >= 0 && i.B > 0 && i.c > 1, "A>=0, B>0, c>1");
      const lc = Math.log(i.c);
      q = [];
      for (let x = 0; x < 121; x++) {
        const H = i.A + (i.B * i.c ** x * (i.c - 1)) / lc;
        q.push(Math.min(1, 1 - Math.exp(-H)));
        if (q[x] >= 1 || x === 120) {
          q[x] = 1;
          break;
        }
      }
      q[q.length - 1] = 1;
    }
    const l = [i.radix];
    for (let x = 0; x < q.length; x++) l.push(l[x] * (1 - q[x]));
    const d = q.map((qq, x) => l[x] * qq),
      w = q.length,
      ex = (x) => {
        let s = 0;
        for (let t = x + 1; t <= w; t++) s += l[t] / l[x];
        return s;
      },
      ecomp = (x) => ex(x) + 0.5,
      p = (x, n) => (x + n > w ? 0 : l[x + n] / l[x]),
      med = (() => {
        for (let x = 0; x <= w; x++) if (l[x] <= i.radix / 2) return x;
        return w;
      })();
    const rows = [];
    for (let x = i.ageFrom; x <= Math.min(i.ageTo, w - 1); x++)
      rows.push({
        age: x,
        qx: round(q[x], 6),
        lx: round(l[x], 1),
        dx: round(d[x], 1),
        curtateExpectation: round(ex(x), 2),
        completeExpectation: round(ecomp(x), 2),
      });
    return {
      omega: w,
      table: rows,
      lifeExpectancyAtBirth: round(ecomp(0), 2),
      medianAgeAtDeath: med,
      probabilities: {
        survive10YearsFromFrom: round(p(i.ageFrom, 10), 5),
        dieWithin10YearsFromFrom: round(1 - p(i.ageFrom, 10), 5),
        deferred: `P(alive at ${i.ageFrom + 10}, dead by ${i.ageFrom + 20}) = ${round(p(i.ageFrom, 10) * (1 - p(i.ageFrom + 10, 10)), 5)}`,
      },
      identityCheck: round(
        rows.length ? l[i.ageFrom] - l[Math.min(i.ageFrom + 1, w)] - d[i.ageFrom] : 0,
        8,
      ),
      note: "lx(x+1) = lx(x) x (1-qx); dx = lx - lx+1. Population tables differ by sex, period and cohort; improvement in mortality makes period tables understate future longevity.",
    };
  },
});
