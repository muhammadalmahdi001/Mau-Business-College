import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const STD = [650, 1000, 1500, 2200, 3000, 5000, 6000, 10000, 15000, 20000];
export default svc({
  id: "ICTL-108",
  lab: "ICTL",
  title: "UPS & battery sizing calculator",
  summary:
    "Sizes a UPS from the load schedule (watts, power factor, growth margin), converts to VA, selects the next standard rating, and computes battery runtime or the battery Ah needed for a target runtime including inverter efficiency and depth of discharge.",
  fields: [
    f("loads", "json", [
      { name: "Server", watts: 450, pf: 0.9, qty: 2 },
      { name: "Core switch", watts: 150, pf: 0.95, qty: 1 },
      { name: "Router/firewall", watts: 60, pf: 0.95, qty: 1 },
      { name: "Workstation", watts: 180, pf: 0.8, qty: 4 },
    ]),
    f("growthPct", "number", 25),
    f("targetRuntimeMin", "number", 30),
    f("batteryVolts", "number", 48),
    f("batteryAh", "number", 40),
    f("inverterEfficiency", "number", 0.9),
    f("depthOfDischarge", "number", 0.8),
    f("ratedPf", "number", 0.9, "UPS output power factor"),
  ],
  run(i) {
    need(Array.isArray(i.loads) && i.loads.length, "loads required");
    for (const l of i.loads)
      need(
        l.watts > 0 && l.pf > 0 && l.pf <= 1 && l.qty >= 1,
        `${l.name}: watts>0, 0<pf<=1, qty>=1`,
      );
    need(
      i.inverterEfficiency > 0 &&
        i.inverterEfficiency <= 1 &&
        i.depthOfDischarge > 0 &&
        i.depthOfDischarge <= 1,
      "efficiency and DoD must be in (0,1]",
    );
    const W = i.loads.reduce((s, l) => s + l.watts * l.qty, 0),
      VA = i.loads.reduce((s, l) => s + (l.watts * l.qty) / l.pf, 0),
      VAg = VA * (1 + i.growthPct / 100),
      Wg = W * (1 + i.growthPct / 100),
      pick = STD.find((v) => v >= VAg && v * i.ratedPf >= Wg),
      whBank = i.batteryVolts * i.batteryAh,
      usable = whBank * i.depthOfDischarge * i.inverterEfficiency,
      runMin = (usable / W) * 60,
      needWh = (W * (i.targetRuntimeMin / 60)) / (i.depthOfDischarge * i.inverterEfficiency),
      needAh = needWh / i.batteryVolts;
    return {
      connectedWatts: round(W, 0),
      connectedVA: round(VA, 0),
      withGrowthVA: round(VAg, 0),
      withGrowthWatts: round(Wg, 0),
      loadPowerFactor: round(W / VA, 2),
      recommendedUpsVA: pick || "above 20 kVA: use a modular/three-phase UPS",
      upsLoadPctAtNow: pick ? round((VA / pick) * 100, 0) : null,
      runtimeWithBatteryMin: round(runMin, 1),
      batteryNeededForTargetAh: round(needAh, 1),
      targetMet: runMin >= i.targetRuntimeMin,
      advice:
        runMin < i.targetRuntimeMin
          ? `Add ${round(needAh - i.batteryAh, 1)} Ah at ${i.batteryVolts} V or shed non-critical load.`
          : "Battery bank meets the runtime target (new batteries; derate ~20% for age and temperature).",
      note: "Size on BOTH VA and watts; keep steady load under ~80% of the rating; runtime curves are non-linear at high load so verify with the vendor runtime chart.",
    };
  },
});
