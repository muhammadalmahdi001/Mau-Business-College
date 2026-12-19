import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// Reliability block diagram: series/parallel availability, nines, downtime per year, SLA verdict.
const calc = (n, path = "root") => {
  need(n && typeof n === "object", `${path}: node must be an object`);
  if (n.type === "comp") {
    let a = n.availability;
    if (a === undefined) {
      need(
        n.mtbfHours > 0 && n.mttrHours >= 0,
        `${path}: give availability or mtbfHours+mttrHours`,
      );
      a = n.mtbfHours / (n.mtbfHours + n.mttrHours);
    }
    need(a >= 0 && a <= 1, `${path}: availability must be 0..1`);
    return { name: n.name || path, a };
  }
  need(
    ["series", "parallel"].includes(n.type) && Array.isArray(n.items) && n.items.length,
    `${path}: type must be comp|series|parallel with items`,
  );
  const kids = n.items.map((x, k) => calc(x, `${path}.${k}`)),
    a =
      n.type === "series"
        ? kids.reduce((p, k) => p * k.a, 1)
        : 1 - kids.reduce((p, k) => p * (1 - k.a), 1);
  return { name: n.name || `${n.type}(${kids.map((k) => k.name).join(",")})`, a, kids };
};
export default svc({
  id: "IPL-111",
  lab: "IPLAB",
  title: "Availability & SLA calculator (series/parallel reliability blocks)",
  summary:
    "Evaluates a nested series/parallel design from component availability or MTBF/MTTR, reports system availability, nines, yearly downtime and whether the SLA target is met, and ranks the weakest series element.",
  fields: [
    f("design", "json", {
      type: "series",
      items: [
        { type: "comp", name: "ISP link A", availability: 0.995 },
        {
          type: "parallel",
          name: "Core switch pair",
          items: [
            { type: "comp", name: "Core1", mtbfHours: 50000, mttrHours: 8 },
            { type: "comp", name: "Core2", mtbfHours: 50000, mttrHours: 8 },
          ],
        },
        { type: "comp", name: "Firewall", availability: 0.9995 },
      ],
    }),
    f("slaTargetPct", "number", 99.9),
  ],
  run(i) {
    const r = calc(i.design),
      down = (1 - r.a) * 525960,
      nines = r.a >= 1 ? Infinity : -Math.log10(1 - r.a),
      weakest = r.kids ? [...r.kids].sort((a, b) => a.a - b.a)[0] : r;
    const walk = (x, d = 0) => [
      { block: "  ".repeat(d) + x.name, availabilityPct: round(x.a * 100, 5) },
      ...(x.kids || []).flatMap((k) => walk(k, d + 1)),
    ];
    return {
      systemAvailabilityPct: round(r.a * 100, 5),
      nines: round(nines, 2),
      downtimeMinutesPerYear: round(down, 1),
      downtimeHoursPerYear: round(down / 60, 2),
      slaTargetPct: i.slaTargetPct,
      slaMet: r.a * 100 >= i.slaTargetPct,
      allowedDowntimeMinutesPerYear: round((1 - i.slaTargetPct / 100) * 525960, 1),
      weakestTopLevelBlock: weakest.name,
      breakdown: walk(r),
      advice:
        "Series chains multiply (always worse than the weakest part); parallel redundancy improves availability only if failover itself works and failures are independent.",
    };
  },
});
