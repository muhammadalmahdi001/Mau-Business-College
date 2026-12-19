import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// PoE budgeting: class-based worst-case allocation vs measured draw, priority-based shedding when oversubscribed.
const CLASS = { 0: 15.4, 1: 4, 2: 7, 3: 15.4, 4: 30, 5: 45, 6: 60, 7: 75, 8: 90 }; // allocated W at the PSE per 802.3af/at/bt class (PD receives less)
export default svc({
  id: "IPL-113",
  lab: "IPLAB",
  title: "PoE power-budget planner with priority shedding",
  summary:
    "Allocates a switch PoE budget to powered devices by IEEE class (worst case) and by measured draw, flags oversubscription, and shows which low-priority devices would be denied power first.",
  fields: [
    f("budgetW", "number", 370),
    f("devices", "json", [
      { name: "AP-1", class: 4, count: 6, priority: 1, measuredW: 18 },
      { name: "IP phone", class: 2, count: 24, priority: 1, measuredW: 4.5 },
      { name: "CCTV PTZ", class: 4, count: 8, priority: 2, measuredW: 24 },
      { name: "Door controller", class: 3, count: 4, priority: 1, measuredW: 6 },
      { name: "Wall display", class: 6, count: 3, priority: 3, measuredW: 38 },
    ]),
    f("headroomPct", "number", 20),
    f("portCount", "number", 48),
  ],
  run(i) {
    const D = i.devices.map((d) => {
        need(CLASS[d.class] !== undefined, `${d.name}: invalid PoE class ${d.class} (0-8)`);
        need(d.count > 0 && d.priority >= 1, `${d.name}: count>0, priority>=1`);
        return {
          ...d,
          alloc: CLASS[d.class] * d.count,
          meas: (d.measuredW ?? CLASS[d.class]) * d.count,
        };
      }),
      worst = D.reduce((s, d) => s + d.alloc, 0),
      meas = D.reduce((s, d) => s + d.meas, 0),
      ports = D.reduce((s, d) => s + d.count, 0),
      usable = i.budgetW * (1 - i.headroomPct / 100);
    let left = i.budgetW,
      denied = [];
    for (const d of [...D].sort((a, b) => a.priority - b.priority)) {
      let ok = 0;
      for (let k = 0; k < d.count; k++) {
        if (left >= CLASS[d.class]) {
          left -= CLASS[d.class];
          ok++;
        }
      }
      if (ok < d.count)
        denied.push({ device: d.name, poweredUnits: ok, deniedUnits: d.count - ok });
    }
    return {
      portsNeeded: ports,
      portsAvailable: i.portCount,
      portShortfall: Math.max(0, ports - i.portCount),
      classBasedWorstCaseW: round(worst, 1),
      measuredW: round(meas, 1),
      budgetW: i.budgetW,
      usableAfterHeadroomW: round(usable, 1),
      classBasedFits: worst <= i.budgetW,
      measuredFitsWithHeadroom: meas <= usable,
      deniedWhenOversubscribed: denied,
      verdict:
        meas > i.budgetW
          ? "FAIL: even measured draw exceeds budget"
          : worst > i.budgetW
            ? "RISK: static class allocation exceeds budget; use LLDP power negotiation or a bigger PSU"
            : "PASS",
      note: "Switch allocates by class at the PSE; real PD draw is lower. PSE-side numbers shown. Check the vendor datasheet for per-port and total limits.",
    };
  },
});
