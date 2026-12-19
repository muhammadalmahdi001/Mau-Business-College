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
  id: "IPL-014",
  lab: "IPLAB",
  title: "LAN planning workbench",
  summary:
    "Sizes a LAN from room data: drops, spare ports, switches, patch panels, cable lengths (90 m permanent-link check) and cable drum count.",
  fields: [
    f("rooms", "json", [
      { name: "Lab 1", workstations: 30, printers: 1, aps: 1, distM: 35 },
      { name: "Office", workstations: 8, printers: 1, aps: 1, distM: 62 },
      { name: "Library", workstations: 12, printers: 0, aps: 2, distM: 94 },
    ]),
    f("sparePct", "number", 20),
    f("switchPorts", "number", 24),
    f("uplinksPerSwitch", "number", 2),
    f("slackM", "number", 3),
  ],
  run(i) {
    need(i.sparePct >= 0 && i.sparePct <= 100, "sparePct 0-100");
    const rows = i.rooms.map((r) => {
      const drops = r.workstations * 1 + r.printers + r.aps;
      const len = r.distM * 1.1 + 2 * i.slackM;
      return {
        room: r.name,
        drops,
        cableEachM: round(len, 1),
        cableTotalM: round(len * drops, 1),
        permanentLinkOk: r.distM + i.slackM <= 90,
        note:
          r.distM + i.slackM > 90
            ? "Exceeds 90 m permanent link: add an IDF/switch closer to the room or use fibre"
            : undefined,
      };
    });
    const drops = sum(rows.map((r) => r.drops)),
      withSpare = Math.ceil(drops * (1 + i.sparePct / 100)),
      perSw = i.switchPorts - i.uplinksPerSwitch,
      switches = Math.ceil(withSpare / perSw),
      cable = sum(rows.map((r) => r.cableTotalM));
    return {
      rooms: rows,
      totalDrops: drops,
      portsWithSpare: withSpare,
      switchesNeeded: switches,
      patchPanels24: Math.ceil(withSpare / 24),
      cableTotalM: round(cable, 1),
      cableTotalWithWastage10pctM: round(cable * 1.1, 1),
      cable305mBoxes: Math.ceil((cable * 1.1) / 305),
      usableDropsPerSwitch: perSw,
      warnings: rows.filter((r) => !r.permanentLinkOk).map((r) => `${r.room}: ${r.note}`),
    };
  },
});
