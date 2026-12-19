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
  id: "STL-020",
  lab: "STATLAB",
  title: "Index numbers (Laspeyres, Paasche, Fisher)",
  summary:
    "Price and quantity indices for a basket: simple aggregate, mean of price relatives, Laspeyres, Paasche, Fisher ideal; plus deflating a nominal value to real terms.",
  fields: [
    f("items", "json", [
      { name: "Maize flour", p0: 120, q0: 10, p1: 150, q1: 9 },
      { name: "Cooking oil", p0: 300, q0: 3, p1: 380, q1: 3 },
      { name: "Sugar", p0: 140, q0: 5, p1: 160, q1: 6 },
    ]),
    f("nominalValue", "number", 50000),
  ],
  run(i) {
    const I = i.items;
    need(
      I.length >= 1 && I.every((x) => x.p0 > 0 && x.p1 > 0 && x.q0 >= 0 && x.q1 >= 0),
      "prices must be > 0, quantities >= 0",
    );
    const l = (sum(I.map((x) => x.p1 * x.q0)) / sum(I.map((x) => x.p0 * x.q0))) * 100,
      p = (sum(I.map((x) => x.p1 * x.q1)) / sum(I.map((x) => x.p0 * x.q1))) * 100,
      fi = Math.sqrt(l * p),
      lq = (sum(I.map((x) => x.q1 * x.p0)) / sum(I.map((x) => x.q0 * x.p0))) * 100;
    return {
      simpleAggregate: round((sum(I.map((x) => x.p1)) / sum(I.map((x) => x.p0))) * 100, 2),
      meanPriceRelatives: round(mean(I.map((x) => (x.p1 / x.p0) * 100)), 2),
      laspeyres: round(l, 2),
      paasche: round(p, 2),
      fisher: round(fi, 2),
      laspeyresQuantity: round(lq, 2),
      inflationPctLaspeyres: round(l - 100, 2),
      priceRelatives: I.map((x) => ({ item: x.name, relative: round((x.p1 / x.p0) * 100, 1) })),
      realValueInBasePrices: round((i.nominalValue / l) * 100, 2),
      note: "Laspeyres uses base-year quantities (tends to overstate); Paasche uses current quantities (tends to understate); Fisher is their geometric mean.",
    };
  },
});
