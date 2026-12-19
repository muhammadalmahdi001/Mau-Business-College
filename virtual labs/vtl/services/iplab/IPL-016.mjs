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
  id: "IPL-016",
  lab: "IPLAB",
  title: "Structured cabling schedule generator",
  summary:
    "Assigns outlets to patch-panel ports, produces labels, colour codes, PoE flags and detects duplicate outlet IDs and over-capacity racks.",
  fields: [
    f("outlets", "json", [
      { id: "L1-01", room: "Lab 1", type: "data" },
      { id: "L1-02", room: "Lab 1", type: "data" },
      { id: "L1-AP", room: "Lab 1", type: "ap" },
      { id: "OF-01", room: "Office", type: "voice" },
      { id: "L1-01", room: "Lab 1", type: "data" },
    ]),
    f("panelPorts", "number", 24),
    f("panels", "number", 1),
    f("rack", "text", "MDF-A"),
  ],
  run(i) {
    const col = { data: "blue", voice: "white", ap: "orange", cctv: "green" },
      seen = new Set(),
      sched = [],
      errors = [];
    let n = 0;
    for (const o of i.outlets) {
      if (seen.has(o.id)) {
        errors.push(`Duplicate outlet ID ${o.id}`);
        continue;
      }
      seen.add(o.id);
      need(col[o.type], `Unknown outlet type ${o.type}`);
      if (n >= i.panelPorts * i.panels) {
        errors.push(`Rack ${i.rack} full: ${o.id} has no panel port`);
        continue;
      }
      const panel = Math.floor(n / i.panelPorts) + 1,
        port = (n % i.panelPorts) + 1;
      sched.push({
        outlet: o.id,
        room: o.room,
        type: o.type,
        panelPort: `${i.rack}-PP${panel}-${String(port).padStart(2, "0")}`,
        outletLabel: `${o.room.replace(/\W/g, "").toUpperCase()}/${o.id}`,
        cable: `Cat6 ${col[o.type]}`,
        poe: o.type === "ap",
        switchPortHint: o.type === "ap" ? "PoE+ port" : "standard",
      });
      n++;
    }
    return { schedule: sched, portsUsed: n, portsFree: i.panelPorts * i.panels - n, errors };
  },
});
