import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "ICTL-205",
  lab: "ICTL",
  title:
    "Virtual-machine placement: first-fit-decreasing bin packing with overcommit and N+1 failover check",
  summary:
    "Packs virtual machines onto hosts by first-fit-decreasing on CPU and RAM with configurable CPU overcommit (RAM is never overcommitted), reports per-host utilisation and unplaced VMs, and tests N+1 resilience by simulating the loss of each host and trying to re-place its VMs on the survivors.",
  fields: [
    f("hosts", "json", [
      { name: "host-1", cores: 32, ramGb: 256 },
      { name: "host-2", cores: 32, ramGb: 256 },
      { name: "host-3", cores: 16, ramGb: 128 },
    ]),
    f("vms", "json", [
      { name: "portal-web", vcpu: 8, ramGb: 32 },
      { name: "portal-db", vcpu: 8, ramGb: 64 },
      { name: "moodle", vcpu: 8, ramGb: 48 },
      { name: "exam-server", vcpu: 16, ramGb: 64 },
      { name: "backup", vcpu: 4, ramGb: 16 },
      { name: "labs-vdi", vcpu: 32, ramGb: 128 },
      { name: "monitoring", vcpu: 4, ramGb: 16 },
      { name: "mail", vcpu: 4, ramGb: 24 },
    ]),
    f("cpuOvercommit", "number", 2),
    f("maxUtilPct", "number", 85),
  ],
  run(i) {
    need(
      i.hosts.length >= 1 &&
        i.vms.length >= 1 &&
        i.cpuOvercommit >= 1 &&
        i.cpuOvercommit <= 8 &&
        i.maxUtilPct > 10 &&
        i.maxUtilPct <= 100 &&
        i.vms.every((v) => v.vcpu > 0 && v.ramGb > 0) &&
        i.hosts.every((h) => h.cores > 0 && h.ramGb > 0),
      "check hosts and vms",
    );
    const cap = (h) => ({
        cpu: h.cores * i.cpuOvercommit * (i.maxUtilPct / 100),
        ram: h.ramGb * (i.maxUtilPct / 100),
      }),
      pack = (H, V) => {
        const used = H.map(() => ({ cpu: 0, ram: 0, vms: [] })),
          left = [];
        for (const v of [...V].sort((a, b) => b.ramGb - a.ramGb || b.vcpu - a.vcpu)) {
          const k = H.findIndex(
            (h, q) => used[q].cpu + v.vcpu <= cap(h).cpu && used[q].ram + v.ramGb <= cap(h).ram,
          );
          if (k < 0) left.push(v.name);
          else {
            used[k].cpu += v.vcpu;
            used[k].ram += v.ramGb;
            used[k].vms.push(v.name);
          }
        }
        return { used, left };
      },
      P = pack(i.hosts, i.vms),
      fail = i.hosts.map((h, k) => {
        const H2 = i.hosts.filter((_, q) => q !== k),
          moved = P.used[k].vms.map((n) => i.vms.find((v) => v.name === n)),
          stay = H2.map((hh) => P.used[i.hosts.indexOf(hh)]),
          used = stay.map((u) => ({ ...u, vms: [...u.vms] })),
          left = [];
        for (const v of moved.sort((a, b) => b.ramGb - a.ramGb)) {
          const q = H2.findIndex(
            (hh, z) => used[z].cpu + v.vcpu <= cap(hh).cpu && used[z].ram + v.ramGb <= cap(hh).ram,
          );
          if (q < 0) left.push(v.name);
          else {
            used[q].cpu += v.vcpu;
            used[q].ram += v.ramGb;
          }
        }
        return {
          ifHostFails: h.name,
          vmsAffected: moved.length,
          canRestartAll: !left.length,
          cannotPlace: left,
        };
      });
    return {
      placement: i.hosts.map((h, k) => ({
        host: h.name,
        vms: P.used[k].vms,
        vcpuAllocated: P.used[k].cpu,
        vcpuCapacityAtLimit: round(cap(h).cpu, 1),
        ramAllocatedGb: P.used[k].ram,
        ramCapacityAtLimitGb: round(cap(h).ram, 1),
        ramUtilPct: round((P.used[k].ram / h.ramGb) * 100, 1),
        cpuOvercommitRatio: round(P.used[k].cpu / h.cores, 2),
      })),
      unplacedVms: P.left,
      allPlaced: !P.left.length,
      nPlusOne: fail,
      survivesAnySingleHostFailure: fail.every((x) => x.canRestartAll),
      advice:
        !P.left.length && fail.every((x) => x.canRestartAll)
          ? "Capacity covers all VMs and any single host failure."
          : "Not resilient: add host capacity, reduce VM sizes, or accept that some services stay down during a host failure.",
      note: "RAM is the hard limit in practice: CPU can be overcommitted for bursty workloads, but ballooning and swapping RAM degrades every VM on the host.",
    };
  },
});
