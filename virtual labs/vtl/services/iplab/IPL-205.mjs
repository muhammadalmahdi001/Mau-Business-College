import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
const fspl = (dKm, fMHz) => 20 * Math.log10(dKm) + 20 * Math.log10(fMHz) + 32.44;
export default svc({
  id: "IPL-205",
  lab: "IPLAB",
  title:
    "Wireless link budget: EIRP, free-space & indoor path loss, fade margin and range per data rate",
  summary:
    "Computes EIRP, received signal strength with free-space or log-distance indoor loss (exponent and wall losses), the fade margin against each receiver sensitivity and the maximum range for every data rate, plus an SVG of RSSI against distance.",
  fields: [
    f("freqMHz", "number", 2437),
    f("txPowerDbm", "number", 20),
    f("txGainDbi", "number", 3),
    f("cableLossDb", "number", 1),
    f("rxGainDbi", "number", 0),
    f("distanceM", "number", 100),
    f("model", "text", "free-space", "model", ["free-space", "indoor"]),
    f("pathLossExponent", "number", 3.0),
    f("walls", "number", 2),
    f("wallLossDb", "number", 5),
    f("requiredFadeMarginDb", "number", 10),
    f("rates", "json", [
      { rate: "54 Mbps", sensDbm: -74 },
      { rate: "24 Mbps", sensDbm: -81 },
      { rate: "11 Mbps", sensDbm: -87 },
      { rate: "1 Mbps", sensDbm: -94 },
    ]),
  ],
  run(i) {
    need(
      i.freqMHz > 100 &&
        i.distanceM > 0 &&
        i.pathLossExponent >= 1.5 &&
        i.pathLossExponent <= 6 &&
        Array.isArray(i.rates) &&
        i.rates.length,
      "check freq, distance, exponent (1.5-6) and rates",
    );
    const eirp = i.txPowerDbm - i.cableLossDb + i.txGainDbi,
      pl = (d) =>
        i.model === "free-space"
          ? fspl(d / 1000, i.freqMHz)
          : fspl(0.001, i.freqMHz) +
            10 * i.pathLossExponent * Math.log10(Math.max(d, 1)) +
            i.walls * i.wallLossDb,
      rssi = (d) => eirp + i.rxGainDbi - pl(d);
    const rangeFor = (sens) => {
      const budget = eirp + i.rxGainDbi - sens - i.requiredFadeMarginDb;
      if (i.model === "free-space")
        return 1000 * 10 ** ((budget - 32.44 - 20 * Math.log10(i.freqMHz)) / 20);
      const base = fspl(0.001, i.freqMHz) + i.walls * i.wallLossDb;
      return 10 ** ((budget - base) / (10 * i.pathLossExponent));
    };
    const r0 = rssi(i.distanceM),
      rows = i.rates.map((x) => ({
        rate: x.rate,
        sensitivityDbm: x.sensDbm,
        fadeMarginAtDistanceDb: round(r0 - x.sensDbm, 1),
        usableAtDistance: r0 - x.sensDbm >= i.requiredFadeMarginDb,
        maxRangeM: round(rangeFor(x.sensDbm), 1),
      })),
      ds = [1, 5, 10, 20, 50, 100, 150, 200, 300, 500].filter(
        (d) => d <= Math.max(500, i.distanceM),
      );
    return {
      eirpDbm: round(eirp, 1),
      pathLossAtDistanceDb: round(pl(i.distanceM), 2),
      rssiAtDistanceDbm: round(r0, 1),
      fsplAtDistanceDb: round(fspl(i.distanceM / 1000, i.freqMHz), 2),
      bestUsableRate:
        rows.find((r) => r.usableAtDistance)?.rate || "none: link unusable at this distance",
      rates: rows,
      note: "EIRP limits are regulated (check the national regulator for the band); real indoor exponents are 2.7-4.",
      svg: lineChart({
        title: "RSSI (dBm) vs distance (m)",
        xs: ds,
        series: [{ name: "RSSI", values: ds.map((d) => round(rssi(d), 1)) }],
      }),
    };
  },
});
