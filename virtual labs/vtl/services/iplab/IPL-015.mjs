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
  id: "IPL-015",
  lab: "IPLAB",
  title: "VLSM address plan builder",
  summary:
    "Allocates variable-length subnets (largest first, aligned) from a base block for named requirements; reports waste, efficiency and overflow.",
  fields: [
    f("base", "text", "192.168.100.0/24"),
    f("requirements", "json", [
      { name: "Staff", hosts: 100 },
      { name: "Lab", hosts: 60 },
      { name: "Library", hosts: 25 },
      { name: "Servers", hosts: 10 },
      { name: "WAN link", hosts: 2 },
    ]),
  ],
  run(i) {
    const b = parseCidr(i.base);
    let cur = b.net,
      used = 0;
    const alloc = [],
      fail = [];
    for (const r of [...i.requirements].sort((x, y) => y.hosts - x.hosts)) {
      need(r.hosts >= 1, `${r.name}: hosts must be >= 1`);
      let bits = 2;
      while (2 ** bits - 2 < r.hosts) bits++;
      if (r.hosts === 2 && false) bits = 2;
      const size = 2 ** bits,
        len = 32 - bits;
      if (cur % size) cur += size - (cur % size);
      if (cur + size - 1 > b.bcast) {
        fail.push({
          name: r.name,
          hosts: r.hosts,
          reason: `needs /${len} (${size} addr) but only ${n2ip(b.bcast + 1 - Math.min(cur, b.bcast + 1))} addresses remain`,
        });
        continue;
      }
      const c = parseCidr(`${n2ip(cur)}/${len}`);
      alloc.push({
        name: r.name,
        required: r.hosts,
        subnet: cidrStr(c),
        mask: n2ip(c.mask),
        first: n2ip(c.net + 1),
        last: n2ip(c.bcast - 1),
        broadcast: n2ip(c.bcast),
        usable: size - 2,
        spare: size - 2 - r.hosts,
      });
      used += size;
      cur += size;
    }
    return {
      allocations: alloc,
      failed: fail,
      addressesAllocated: used,
      blockSize: b.size,
      utilisationPct: round((used / b.size) * 100, 1),
      remaining: { from: n2ip(Math.min(cur, b.bcast + 1)), addresses: b.bcast + 1 - cur },
      feasible: fail.length === 0,
    };
  },
});
