// First-hop redundancy (HSRP semantics). Routers that share a LAN and a group number back one virtual gateway address:
// the active router owns the virtual IP and virtual MAC (00:00:0c:07:ac:GG), answers ARP for the virtual IP and forwards the
// hosts' traffic; the standby takes over when the active router loses its LAN interface or, with tracking, an uplink.
//
// Election: highest effective priority wins (priority minus the decrement of every tracked interface that is down), the
// highest interface address breaks ties. Without "preempt" an active router that is still eligible keeps the role even when
// another router has a higher priority, which is exactly the behaviour that surprises learners, so it is modelled.
import { n2ip, need, nerr } from "./addr.mjs";
import { ifaceUp, linkIndex } from "./topology.mjs";
import { broadcastDomain } from "./l2.mjs";
import { participatesInRouting } from "./routing.mjs";

export const virtualMac = (group) =>
  `00:00:0c:07:ac:${(group & 255).toString(16).padStart(2, "0")}`;

export const effectivePriority = (topo, d, i, idx) => {
  let p = i.fhrp.priority;
  for (const t of i.fhrp.track || []) {
    const tracked = d.interfaces[t.ifc];
    if (!tracked || !ifaceUp(topo, d, tracked, idx)) p -= t.decrement;
  }
  return Math.max(0, p);
};

const keyOf = (d, i) => `${d.id}|${i.name}`;

// Returns {roles: Map("dev|ifc" -> role info), groups: [...], active: {groupKey -> "dev|ifc"}}. `previous` is the persisted
// map of the last known active router per group (used for the no-preempt rule and to detect takeovers).
export const computeFhrp = (topo, stp, previous = {}) => {
  const idx = linkIndex(topo);
  const members = [];
  for (const d of Object.values(topo.devices)) {
    if (!participatesInRouting(d)) continue;
    for (const i of Object.values(d.interfaces)) {
      if (!i.fhrp || i.ip === null) continue;
      members.push({ d, i, up: ifaceUp(topo, d, i, idx) });
    }
  }
  const seen = new Set();
  const groups = [];
  const roles = new Map();
  const active = {};
  for (const m of members) {
    const k0 = keyOf(m.d, m.i);
    if (seen.has(k0)) continue;
    const domain = new Set(
      broadcastDomain(topo, stp, m.d.id, m.i.name).map((x) => `${x.dev}|${x.ifc}`),
    );
    domain.add(k0);
    const peers = members.filter(
      (o) =>
        domain.has(keyOf(o.d, o.i)) &&
        o.i.fhrp.group === m.i.fhrp.group &&
        o.i.fhrp.vip === m.i.fhrp.vip,
    );
    for (const p of peers) seen.add(keyOf(p.d, p.i));
    const group = m.i.fhrp.group;
    const gkey = `${n2ip(m.i.fhrp.vip)}#${group}`;
    const eligible = peers
      .filter((p) => p.up)
      .map((p) => ({ ...p, eff: effectivePriority(topo, p.d, p.i, idx) }));
    eligible.sort((a, b) => b.eff - a.eff || b.i.ip - a.i.ip);
    let winner = eligible[0] || null;
    const prev = previous[gkey];
    const keep = prev ? eligible.find((e) => keyOf(e.d, e.i) === prev) : null;
    // the challenger only takes over when IT has preempt enabled (as in HSRP); otherwise the incumbent keeps the role
    if (keep && winner && keep !== winner && !winner.i.fhrp.preempt && keep.eff > 0) winner = keep;
    const standby = eligible.find((e) => e !== winner) || null;
    for (const p of peers) {
      const k = keyOf(p.d, p.i);
      const e = eligible.find((x) => x === p || keyOf(x.d, x.i) === k);
      const role = !p.up
        ? "init"
        : winner && keyOf(winner.d, winner.i) === k
          ? "active"
          : standby && keyOf(standby.d, standby.i) === k
            ? "standby"
            : "listen";
      roles.set(k, {
        role,
        group,
        vip: m.i.fhrp.vip,
        vmac: virtualMac(group),
        priority: p.i.fhrp.priority,
        effectivePriority: e ? e.eff : effectivePriority(topo, p.d, p.i, idx),
        preempt: p.i.fhrp.preempt,
        gkey,
        activeDevice: winner ? winner.d.id : null,
        standbyDevice: standby ? standby.d.id : null,
      });
    }
    if (winner) active[gkey] = keyOf(winner.d, winner.i);
    groups.push({
      key: gkey,
      group,
      vip: n2ip(m.i.fhrp.vip),
      vmac: virtualMac(group),
      active: winner ? `${winner.d.id} ${winner.i.name}` : null,
      standby: standby ? `${standby.d.id} ${standby.i.name}` : null,
      members: peers.map((p) => ({
        device: p.d.id,
        interface: p.i.name,
        state: roles.get(keyOf(p.d, p.i)).role,
        priority: p.i.fhrp.priority,
        effective: roles.get(keyOf(p.d, p.i)).effectivePriority,
        preempt: p.i.fhrp.preempt,
      })),
    });
  }
  return { roles, groups, active };
};

export const setFhrp = (iface, group, patch) => {
  need(
    Number.isInteger(group) && group >= 0 && group <= 255,
    "standby group must be between 0 and 255",
  );
  if (iface.fhrp && iface.fhrp.group !== group)
    throw nerr("This simulator supports one standby group per interface");
  iface.fhrp = {
    group,
    vip: null,
    priority: 100,
    preempt: false,
    track: [],
    ...(iface.fhrp || {}),
    ...patch,
  };
  return iface.fhrp;
};

export const showStandby = (dev, roles) => {
  const rows = [];
  for (const i of Object.values(dev.interfaces)) {
    if (!i.fhrp) continue;
    const r = roles.get(`${dev.id}|${i.name}`);
    rows.push(
      `${i.name.padEnd(22)} Grp ${String(i.fhrp.group).padEnd(3)} Pri ${String(r?.effectivePriority ?? i.fhrp.priority).padEnd(4)} ${i.fhrp.preempt ? "P" : " "} ${(r?.role ?? "init").padEnd(8)} active ${r?.activeDevice ?? "unknown"}  standby ${r?.standbyDevice ?? "unknown"}  virtual IP ${i.fhrp.vip === null ? "unset" : n2ip(i.fhrp.vip)}`,
    );
  }
  return rows.join("\n");
};
