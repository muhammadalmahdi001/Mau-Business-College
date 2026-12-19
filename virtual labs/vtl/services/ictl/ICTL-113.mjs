import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// Cloud cost model: on-demand vs reserved break-even, storage, egress with free tier. All prices are learner INPUTS (illustrative defaults).
export default svc({
  id: "ICTL-113",
  lab: "ICTL",
  title: "Cloud cost model: on-demand vs reserved, storage and egress",
  summary:
    "Prices a deployment from instance hours, storage and data egress using supplied rates, finds each instance's reserved-vs-on-demand break-even utilisation and recommends a purchasing option with the 12-month saving.",
  fields: [
    f("instances", "json", [
      { name: "web", onDemandPerHour: 0.096, reservedEffectivePerHour: 0.06, hoursPerMonth: 730 },
      {
        name: "batch",
        onDemandPerHour: 0.192,
        reservedEffectivePerHour: 0.121,
        hoursPerMonth: 160,
      },
      { name: "db", onDemandPerHour: 0.384, reservedEffectivePerHour: 0.24, hoursPerMonth: 730 },
    ]),
    f("storageGb", "json", { hot: 500, cold: 4000 }),
    f("storagePricePerGbMonth", "json", { hot: 0.1, cold: 0.01 }),
    f("egressGb", "number", 1500),
    f("egressFreeGb", "number", 100),
    f("egressPricePerGb", "number", 0.09),
    f("usdToLocal", "number", 130, "exchange rate (assumption)"),
  ],
  run(i) {
    need(i.instances.length, "instances required");
    const rows = i.instances.map((x) => {
        need(
          x.onDemandPerHour > 0 &&
            x.reservedEffectivePerHour > 0 &&
            x.hoursPerMonth >= 0 &&
            x.hoursPerMonth <= 744,
          `${x.name}: rates>0, hours 0-744`,
        );
        const be = x.reservedEffectivePerHour / x.onDemandPerHour,
          util = x.hoursPerMonth / 730,
          od = x.onDemandPerHour * x.hoursPerMonth,
          rs = x.reservedEffectivePerHour * 730,
          best = od <= rs ? "on-demand" : "reserved";
        return {
          instance: x.name,
          utilisationPct: round(util * 100, 1),
          breakEvenUtilisationPct: round(be * 100, 1),
          onDemandMonthly: round(od, 2),
          reservedMonthly: round(rs, 2),
          recommend: best,
          saving12m: round(Math.abs(od - rs) * 12, 2),
          why:
            best === "reserved"
              ? `runs ${round(util * 100, 0)}% of the time, above the ${round(be * 100, 0)}% break-even`
              : `runs only ${round(util * 100, 0)}% of the time, below the ${round(be * 100, 0)}% break-even: reservation would waste money`,
        };
      }),
      compute = rows.reduce((s, r) => s + Math.min(r.onDemandMonthly, r.reservedMonthly), 0),
      storage = Object.entries(i.storageGb).reduce((s, [k, g]) => {
        need(i.storagePricePerGbMonth[k] !== undefined, `no price for tier ${k}`);
        return s + g * i.storagePricePerGbMonth[k];
      }, 0),
      egress = Math.max(0, i.egressGb - i.egressFreeGb) * i.egressPricePerGb,
      total = compute + storage + egress;
    return {
      instances: rows,
      monthly: {
        compute: round(compute, 2),
        storage: round(storage, 2),
        egress: round(egress, 2),
        totalUsd: round(total, 2),
        totalLocal: round(total * i.usdToLocal, 0),
      },
      annualUsd: round(total * 12, 2),
      biggestCostDriver: Object.entries({ compute, storage, egress }).sort(
        (a, b) => b[1] - a[1],
      )[0][0],
      tip: "Reservations only pay when utilisation exceeds break-even; egress and cross-region traffic are common surprise costs. Rates here are examples: use your provider's current price list.",
    };
  },
});
