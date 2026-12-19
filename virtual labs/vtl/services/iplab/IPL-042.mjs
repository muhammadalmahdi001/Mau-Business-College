import { svc, f } from "../../core/define.mjs";
import {
  need,
  ip2n,
  n2ip,
  maskOf,
  maskLen,
  parseCidr,
  inNet,
  cidrStr,
  round,
  sum,
  rng,
  sha,
  VErr,
} from "../../core/util.mjs";
export default svc({
  id: "IPL-042",
  lab: "IPLAB",
  title: "Capacity planning",
  summary:
    "Projects compound host/traffic growth against switch ports and uplink capacity; finds the month each resource saturates and sizes the upgrade with headroom.",
  fields: [
    f("hosts", "number", 180),
    f("portsTotal", "number", 240),
    f("growthPctPerMonth", "number", 3),
    f("trafficMbps", "number", 420),
    f("trafficGrowthPctPerMonth", "number", 4),
    f("uplinkMbps", "number", 1000),
    f("thresholdPct", "number", 80),
    f("horizonMonths", "number", 36),
  ],
  run(i) {
    need(i.horizonMonths >= 1 && i.horizonMonths <= 120, "horizon 1-120 months");
    const tl = [];
    let portMonth = null,
      upMonth = null,
      portWarn = null,
      upWarn = null;
    for (let m = 0; m <= i.horizonMonths; m++) {
      const h = i.hosts * (1 + i.growthPctPerMonth / 100) ** m,
        t = i.trafficMbps * (1 + i.trafficGrowthPctPerMonth / 100) ** m,
        pu = (h / i.portsTotal) * 100,
        uu = (t / i.uplinkMbps) * 100;
      if (portWarn === null && pu >= i.thresholdPct) portWarn = m;
      if (upWarn === null && uu >= i.thresholdPct) upWarn = m;
      if (portMonth === null && pu >= 100) portMonth = m;
      if (upMonth === null && uu >= 100) upMonth = m;
      if (m % 6 === 0 || m === i.horizonMonths)
        tl.push({
          month: m,
          hosts: Math.ceil(h),
          portUtilPct: round(pu, 1),
          trafficMbps: round(t, 0),
          uplinkUtilPct: round(uu, 1),
        });
    }
    const hF = i.hosts * (1 + i.growthPctPerMonth / 100) ** i.horizonMonths,
      tF = i.trafficMbps * (1 + i.trafficGrowthPctPerMonth / 100) ** i.horizonMonths;
    return {
      timeline: tl,
      portsWarnAtMonth: portWarn,
      portsExhaustedAtMonth: portMonth,
      uplinkWarnAtMonth: upWarn,
      uplinkSaturatedAtMonth: upMonth,
      recommendation: {
        extraPorts24: Math.max(0, Math.ceil((hF / (i.thresholdPct / 100) - i.portsTotal) / 24)),
        uplinkNeededMbps: Math.ceil(tF / (i.thresholdPct / 100) / 100) * 100,
        standardUplinkTier:
          [1000, 2500, 10000, 25000, 40000, 100000].find((x) => x >= tF / (i.thresholdPct / 100)) ||
          "beyond 100G: redesign",
      },
    };
  },
});
