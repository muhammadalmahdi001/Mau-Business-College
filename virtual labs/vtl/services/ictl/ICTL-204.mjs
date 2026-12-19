import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "ICTL-204",
  lab: "ICTL",
  title:
    "ICT total cost of ownership: purchase, energy, support, downtime & resale over the device lifecycle",
  summary:
    "Compares hardware options by total cost of ownership over their useful life: purchase, installation, electricity (kW x hours x tariff), annual support, expected downtime cost from failure rate, disposal or resale value and the cost of money (discounting), giving cost per user-year and showing when a cheaper-to-buy option stops being cheaper.",
  fields: [
    f("years", "number", 5),
    f("discountPct", "number", 10),
    f("tariffPerKwh", "number", 25),
    f("hoursPerDay", "number", 9),
    f("daysPerYear", "number", 250),
    f("downtimeCostPerHour", "number", 500),
    f("options", "json", [
      {
        name: "Budget desktop",
        unitCost: 55000,
        units: 30,
        watts: 120,
        supportPctPerYear: 8,
        failuresPerUnitYear: 0.25,
        hoursToFix: 8,
        resalePct: 5,
        life: 4,
      },
      {
        name: "Business desktop",
        unitCost: 78000,
        units: 30,
        watts: 65,
        supportPctPerYear: 5,
        failuresPerUnitYear: 0.1,
        hoursToFix: 4,
        resalePct: 15,
        life: 6,
      },
      {
        name: "Thin client + server share",
        unitCost: 42000,
        units: 30,
        watts: 18,
        supportPctPerYear: 6,
        failuresPerUnitYear: 0.05,
        hoursToFix: 2,
        resalePct: 10,
        life: 7,
        serverShare: 650000,
      },
    ]),
  ],
  run(i) {
    need(
      i.years >= 1 &&
        i.years <= 15 &&
        i.discountPct >= 0 &&
        i.tariffPerKwh >= 0 &&
        i.hoursPerDay > 0 &&
        i.hoursPerDay <= 24 &&
        i.options.length >= 2,
      "years 1-15; at least two options",
    );
    const r = i.discountPct / 100,
      df = (t) => 1 / (1 + r) ** t,
      res = i.options
        .map((o) => {
          need(
            o.unitCost > 0 && o.units >= 1 && o.life >= 1,
            `${o.name}: unitCost, units, life required`,
          );
          const capex = o.unitCost * o.units + (o.serverShare || 0),
            kwh = (o.watts * i.hoursPerDay * i.daysPerYear * o.units) / 1000,
            energy = kwh * i.tariffPerKwh,
            support = (capex * o.supportPctPerYear) / 100,
            down = o.failuresPerUnitYear * o.units * o.hoursToFix * i.downtimeCostPerHour;
          let pv = capex,
            nom = capex;
          const yearly = [];
          let replacements = 0;
          for (let t = 1; t <= i.years; t++) {
            let c = energy + support + down;
            if (t % o.life === 0 && t < i.years) {
              c += capex - (capex * o.resalePct) / 100;
              replacements++;
            }
            yearly.push(round(c, 0));
            pv += c * df(t);
            nom += c;
          }
          const salvage = ((capex * o.resalePct) / 100) * df(i.years);
          pv -= salvage;
          nom -= (capex * o.resalePct) / 100;
          return {
            option: o.name,
            upfront: round(capex, 0),
            annualEnergy: round(energy, 0),
            annualSupport: round(support, 0),
            annualDowntime: round(down, 0),
            replacementsWithinHorizon: replacements,
            nominalTco: round(nom, 0),
            presentValueTco: round(pv, 0),
            costPerUserYear: round(pv / (o.units * i.years), 0),
            energyShareOfRunningCostPct: round((energy / (energy + support + down)) * 100, 1),
          };
        })
        .sort((a, b) => a.presentValueTco - b.presentValueTco);
    return {
      horizonYears: i.years,
      ranking: res,
      cheapestOverLife: res[0].option,
      cheapestToBuy: [...res].sort((a, b) => a.upfront - b.upfront)[0].option,
      purchasePriceMisleads:
        [...res].sort((a, b) => a.upfront - b.upfront)[0].option !== res[0].option,
      extraOverCheapestPct: res.slice(1).map((x) => ({
        option: x.option,
        pct: round(
          ((x.presentValueTco - res[0].presentValueTco) / res[0].presentValueTco) * 100,
          1,
        ),
      })),
      note: "Include the cost of staff time, licences, training and data-security incidents for a full picture. Sensitivity: rerun with different downtime cost and tariff before deciding.",
    };
  },
});
