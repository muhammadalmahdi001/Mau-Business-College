// Layer 2 control plane: per-VLAN spanning tree (802.1D/802.1w election rules) and broadcast-domain discovery.
// Election follows the standard: lowest bridge id (priority + VLAN id, then MAC) becomes root; every other bridge picks the
// port with the lowest root path cost (ties: sender bridge id, sender port id, own port id); on every segment the side that
// offers the best path to the root is designated; whatever is left blocks. Disabled STP leaves every port forwarding, which is
// exactly how learners get a real broadcast storm.
import { compareIf, macFor } from "./addr.mjs";
import { isSwitch, linkIndex, ifaceUp, portCarriesVlan } from "./topology.mjs";

export const portCost = (speedMbps) =>
  speedMbps >= 10000 ? 2 : speedMbps >= 1000 ? 4 : speedMbps >= 100 ? 19 : 100;

export const bridgeMac = (topo, devId) => macFor(topo.scope, devId, "bridge");

const bridgeIdOf = (topo, d, vlan) => ({
  priority: (d.stp.priority[vlan] ?? 32768) + vlan,
  mac: bridgeMac(topo, d.id),
});
const cmpBridge = (a, b) =>
  a.priority !== b.priority ? a.priority - b.priority : a.mac < b.mac ? -1 : a.mac > b.mac ? 1 : 0;
export const bridgeIdText = (b) => `${b.priority}.${b.mac}`;

const stpRuns = (d, vlan) => d.stp.enabled && !(d.stp.disabledVlans || []).includes(vlan);

// Switch ports (not SVIs) that currently carry the VLAN and are physically up.
const activePorts = (topo, d, vlan, idx) =>
  Object.values(d.interfaces).filter(
    (p) => !/^(Vlan|Loopback)/.test(p.name) && portCarriesVlan(p, vlan) && ifaceUp(topo, d, p, idx),
  );

export const allVlans = (topo) => {
  const set = new Set();
  for (const d of Object.values(topo.devices))
    if (isSwitch(d)) for (const v of Object.keys(d.vlans)) set.add(Number(v));
  return [...set].sort((a, b) => a - b);
};

const portNumberOf = (d, ifc) =>
  Object.keys(d.interfaces)
    .filter((n) => !/^(Vlan|Loopback)/.test(n))
    .sort(compareIf)
    .indexOf(ifc) + 1;

export const computeStp = (topo) => {
  const idx = linkIndex(topo);
  const switches = Object.values(topo.devices).filter(isSwitch);
  const out = { vlans: {}, ports: {}, perSwitch: {}, loops: [] };
  const vlans = allVlans(topo);

  for (const vlan of vlans) {
    const members = switches.filter((d) => d.vlans[vlan]);
    if (!members.length) continue;
    // adjacency between switch ports of this VLAN
    const edges = [];
    for (const l of topo.links) {
      if (!l.up) continue;
      const da = topo.devices[l.a.dev];
      const db = topo.devices[l.b.dev];
      if (!da || !db || !isSwitch(da) || !isSwitch(db)) continue;
      if (!da.vlans[vlan] || !db.vlans[vlan]) continue;
      const pa = da.interfaces[l.a.ifc];
      const pb = db.interfaces[l.b.ifc];
      if (!portCarriesVlan(pa, vlan) || !portCarriesVlan(pb, vlan)) continue;
      if (!ifaceUp(topo, da, pa, idx) || !ifaceUp(topo, db, pb, idx)) continue;
      edges.push({ a: { d: da, p: pa }, b: { d: db, p: pb }, link: l });
    }

    // Group members into connected components (separate STP domains converge on their own root).
    const comp = new Map();
    const seenDev = new Set();
    const adj = new Map(members.map((d) => [d.id, []]));
    for (const e of edges) {
      adj.get(e.a.d.id)?.push(e.b.d.id);
      adj.get(e.b.d.id)?.push(e.a.d.id);
    }
    let compNo = 0;
    for (const d of members) {
      if (seenDev.has(d.id)) continue;
      const stack = [d.id];
      seenDev.add(d.id);
      while (stack.length) {
        const cur = stack.pop();
        comp.set(cur, compNo);
        for (const n of adj.get(cur) || [])
          if (!seenDev.has(n)) {
            seenDev.add(n);
            stack.push(n);
          }
      }
      compNo++;
    }

    const instance = { vlan, domains: [], bridges: {} };
    for (let c = 0; c < compNo; c++) {
      const dom = members.filter((d) => comp.get(d.id) === c);
      const running = dom.filter((d) => stpRuns(d, vlan));
      const candidates = running.length ? running : dom;
      const root = candidates.reduce((best, d) =>
        cmpBridge(bridgeIdOf(topo, d, vlan), bridgeIdOf(topo, best, vlan)) < 0 ? d : best,
      );
      const rootId = bridgeIdOf(topo, root, vlan);
      const info = new Map(
        dom.map((d) => [
          d.id,
          { d, cost: d === root ? 0 : Infinity, rootPort: null, via: null, done: false },
        ]),
      );

      // Dijkstra over bridges, cost counted on receiving ports, with the standard tie-break vector.
      for (let step = 0; step < dom.length; step++) {
        let pick = null;
        for (const v of info.values())
          if (!v.done && v.cost < Infinity && (!pick || v.cost < pick.cost)) pick = v;
        if (!pick) break;
        pick.done = true;
        for (const e of edges) {
          for (const [near, far] of [
            [e.a, e.b],
            [e.b, e.a],
          ]) {
            if (near.d.id !== pick.d.id || comp.get(far.d.id) !== c || !stpRuns(far.d, vlan))
              continue;
            if (!stpRuns(near.d, vlan) && near.d !== root) continue;
            const fi = info.get(far.d.id);
            if (fi.done) continue;
            const cost = pick.cost + portCost(far.p.speedMbps);
            const vec = [
              cost,
              bridgeIdOf(topo, near.d, vlan),
              portNumberOf(near.d, near.p.name),
              portNumberOf(far.d, far.p.name),
            ];
            const better =
              !fi.via ||
              vec[0] < fi.via[0] ||
              (vec[0] === fi.via[0] &&
                (cmpBridge(vec[1], fi.via[1]) < 0 ||
                  (cmpBridge(vec[1], fi.via[1]) === 0 &&
                    (vec[2] < fi.via[2] || (vec[2] === fi.via[2] && vec[3] < fi.via[3])))));
            if (better) {
              fi.cost = cost;
              fi.via = vec;
              fi.rootPort = far.p.name;
            }
          }
        }
      }

      const domainInfo = {
        root: root.id,
        rootBridgeId: bridgeIdText(rootId),
        bridges: dom.map((d) => d.id),
      };
      instance.domains.push(domainInfo);
      for (const d of dom) {
        const i = info.get(d.id);
        instance.bridges[d.id] = {
          rootPathCost: i.cost === Infinity ? null : i.cost,
          rootPort: i.rootPort,
          isRoot: d === root,
          bridgeId: bridgeIdText(bridgeIdOf(topo, d, vlan)),
          stp: stpRuns(d, vlan),
        };
      }

      // Port roles
      const role = new Map();
      const setRole = (d, p, r, state) => {
        role.set(`${d.id}|${p.name}`, { role: r, state });
      };
      for (const d of dom) {
        const running2 = stpRuns(d, vlan);
        for (const p of activePorts(topo, d, vlan, idx)) {
          const peer = idx.get(`${d.id}|${p.name}`)?.peer;
          const peerDev = peer && topo.devices[peer.dev];
          const toSwitch =
            peerDev &&
            isSwitch(peerDev) &&
            peerDev.vlans[vlan] &&
            portCarriesVlan(peerDev.interfaces[peer.ifc], vlan);
          if (!running2) setRole(d, p, "disabled-stp", "forwarding");
          else if (!toSwitch) setRole(d, p, "designated", "forwarding"); // edge port
        }
      }
      for (const e of edges) {
        if (comp.get(e.a.d.id) !== c) continue;
        const sides = [e.a, e.b];
        const ids = sides.map((s) => info.get(s.d.id));
        if (!stpRuns(e.a.d, vlan) || !stpRuns(e.b.d, vlan)) {
          for (const s of sides) setRole(s.d, s.p, "disabled-stp", "forwarding");
          continue;
        }
        const offer = sides.map((s, k) => ({
          cost: ids[k].cost - (ids[k].rootPort === s.p.name ? portCost(s.p.speedMbps) : 0),
          bridge: bridgeIdOf(topo, s.d, vlan),
          port: portNumberOf(s.d, s.p.name),
        }));
        // A bridge advertises its own root path cost; the root advertises 0.
        for (let k = 0; k < 2; k++) offer[k].cost = ids[k].cost;
        const winner =
          offer[0].cost !== offer[1].cost
            ? offer[0].cost < offer[1].cost
              ? 0
              : 1
            : cmpBridge(offer[0].bridge, offer[1].bridge) !== 0
              ? cmpBridge(offer[0].bridge, offer[1].bridge) < 0
                ? 0
                : 1
              : offer[0].port <= offer[1].port
                ? 0
                : 1;
        sides.forEach((s, k) => {
          if (ids[k].rootPort === s.p.name && ids[k].d !== root)
            setRole(s.d, s.p, "root", "forwarding");
          else if (k === winner) setRole(s.d, s.p, "designated", "forwarding");
          else setRole(s.d, s.p, "alternate", "blocking");
        });
      }
      for (const [k, v] of role) out.ports[`${vlan}|${k}`] = v;
    }
    out.vlans[vlan] = instance;
  }

  for (const d of switches) {
    const perVlan = {};
    for (const vlan of Object.keys(out.vlans)) {
      const b = out.vlans[vlan].bridges[d.id];
      if (!b) continue;
      const ports = Object.keys(d.interfaces)
        .filter((n) => out.ports[`${vlan}|${d.id}|${n}`])
        .sort(compareIf)
        .map((n) => ({
          ifc: n,
          ...out.ports[`${vlan}|${d.id}|${n}`],
          cost: portCost(d.interfaces[n].speedMbps),
          portfast: d.interfaces[n].portfast,
        }));
      perVlan[vlan] = { ...b, ports };
    }
    out.perSwitch[d.id] = perVlan;
  }
  return out;
};

// forwarding | blocking | none. Ports not part of any instance (access port in another VLAN) are "none".
export const stpState = (stp, devId, ifc, vlan) =>
  stp.ports[`${vlan}|${devId}|${ifc}`]?.state ?? "none";

// ---------------------------------------------------------------- how long until a port forwards after link-up

export const stpConvergence = (d, p) => {
  const mode = d.stp.mode;
  if (!d.stp.enabled) return { ms: 0, why: "spanning tree disabled" };
  if (p.portfast) return { ms: 0, why: "PortFast: edge port forwards immediately" };
  if (mode === "rapid-pvst")
    return { ms: 1000, why: "Rapid PVST+: point-to-point proposal/agreement (about a second)" };
  return { ms: 30000, why: "classic 802.1D: 15 s listening + 15 s learning" };
};

// ---------------------------------------------------------------- broadcast domains

// Which untagged/tagged VLAN do frames from an L3 interface (or host NIC) use on the cable it is plugged into?
export const endpointVlan = (topo, d, ifcName, idx = linkIndex(topo)) => {
  const i = d.interfaces[ifcName];
  if (isSwitch(d) && /^Vlan/.test(ifcName))
    return { vlan: Number(ifcName.slice(4)), tagged: false, svi: true };
  const phys = ifcName.includes(".") ? d.interfaces[ifcName.split(".")[0]] : i;
  const hit = idx.get(`${d.id}|${phys.name}`);
  if (!hit) return null;
  const peerDev = topo.devices[hit.peer.dev];
  const peerPort = peerDev?.interfaces[hit.peer.ifc];
  if (!peerPort) return null;
  const sub = i.encap;
  if (peerDev && isSwitch(peerDev)) {
    if (sub !== null && sub !== undefined) return { vlan: sub, tagged: true };
    if (peerPort.mode === "access") return { vlan: peerPort.accessVlan, tagged: false };
    return { vlan: peerPort.nativeVlan, tagged: false };
  }
  return { vlan: sub ?? 0, tagged: sub !== null && sub !== undefined };
};

// All L3/host endpoints on the same broadcast domain as (devId, ifcName), honouring VLANs, trunks, STP blocking and link state.
export const broadcastDomain = (topo, stp, devId, ifcName) => {
  const idx = linkIndex(topo);
  const start = topo.devices[devId];
  const startIfc = start.interfaces[ifcName];
  const members = [];
  const seenPorts = new Set();
  const seenEndpoints = new Set();
  const addEndpoint = (dev, ifc) => {
    const k = `${dev.id}|${ifc}`;
    if (seenEndpoints.has(k)) return;
    seenEndpoints.add(k);
    members.push({ dev: dev.id, ifc });
  };

  const walkSwitch = (sw, inPort, vlan) => {
    const key = `${sw.id}|${inPort}|${vlan}`;
    if (seenPorts.has(key)) return;
    seenPorts.add(key);
    // SVI of this VLAN is part of the domain
    const svi = sw.interfaces[`Vlan${vlan}`];
    if (svi && ifaceUp(topo, sw, svi, idx)) addEndpoint(sw, svi.name);
    for (const p of activePorts(topo, sw, vlan, idx)) {
      if (p.name === inPort) continue;
      if (stp && stpState(stp, sw.id, p.name, vlan) === "blocking") continue;
      const hit = idx.get(`${sw.id}|${p.name}`);
      if (!hit) continue;
      const peerDev = topo.devices[hit.peer.dev];
      const peerPort = peerDev?.interfaces[hit.peer.ifc];
      if (!peerPort || peerPort.shutdown) continue;
      if (isSwitch(peerDev)) {
        if (!portCarriesVlan(peerPort, vlan) || !peerDev.vlans[vlan]) continue;
        if (stp && stpState(stp, peerDev.id, peerPort.name, vlan) === "blocking") continue;
        walkSwitch(peerDev, peerPort.name, vlan);
      } else {
        attach(peerDev, peerPort, vlan, p);
      }
    }
  };

  // A non-switch device's interface is on `vlan` if the cable lands on the right kind of port.
  const attach = (dev, port, vlan, swPort) => {
    if (dev.kind === "router" || dev.kind === "firewall" || (dev.kind === "l3switch" && false)) {
      const physName = port.name;
      // main interface (untagged) joins when the switch port is access in `vlan` or a trunk whose native VLAN is `vlan`
      const untaggedVlan = swPort.mode === "access" ? swPort.accessVlan : swPort.nativeVlan;
      if (port.ip !== null && port.encap === null && untaggedVlan === vlan)
        addEndpoint(dev, physName);
      for (const sub of Object.values(dev.interfaces))
        if (
          sub.name.startsWith(`${physName}.`) &&
          sub.encap === vlan &&
          ifaceUp(topo, dev, sub, idx)
        )
          addEndpoint(dev, sub.name);
    } else {
      const untaggedVlan = swPort.mode === "access" ? swPort.accessVlan : swPort.nativeVlan;
      if (untaggedVlan === vlan) addEndpoint(dev, port.name);
    }
  };

  const info = endpointVlan(topo, start, ifcName, idx);
  if (!info) {
    addEndpoint(start, ifcName);
    return members;
  }
  addEndpoint(start, ifcName);
  if (info.svi) {
    walkSwitch(start, null, info.vlan);
    return members;
  }
  const phys = startIfc.name.includes(".")
    ? start.interfaces[startIfc.name.split(".")[0]]
    : startIfc;
  const hit = idx.get(`${start.id}|${phys.name}`);
  if (!hit) return members;
  const peerDev = topo.devices[hit.peer.dev];
  const peerPort = peerDev.interfaces[hit.peer.ifc];
  if (peerPort.shutdown || !hit.link.up) return members;
  if (isSwitch(peerDev)) {
    if (!peerDev.vlans[info.vlan]) return members;
    if (!portCarriesVlan(peerPort, info.vlan) && !(peerPort.mode === "trunk" && info.tagged))
      return members;
    walkSwitch(peerDev, peerPort.name, info.vlan);
  } else {
    // direct cable between two routed devices
    const otherSubs = Object.values(peerDev.interfaces).filter(
      (o) => o.name === peerPort.name || o.name.startsWith(`${peerPort.name}.`),
    );
    for (const o of otherSubs)
      if ((o.encap ?? 0) === (startIfc.encap ?? 0) && ifaceUp(topo, peerDev, o, idx))
        addEndpoint(peerDev, o.name);
  }
  return members;
};

// ---------------------------------------------------------------- loop detection for learners

// With spanning tree disabled somewhere, is there a physical L2 cycle in the VLAN? Returns the cycle's devices.
export const findForwardingLoops = (topo, stp) => {
  const loops = [];
  for (const vlan of allVlans(topo)) {
    const adj = new Map();
    const idx = linkIndex(topo);
    for (const l of topo.links) {
      if (!l.up) continue;
      const da = topo.devices[l.a.dev];
      const db = topo.devices[l.b.dev];
      if (!isSwitch(da) || !isSwitch(db) || !da.vlans[vlan] || !db.vlans[vlan]) continue;
      const pa = da.interfaces[l.a.ifc];
      const pb = db.interfaces[l.b.ifc];
      if (
        !portCarriesVlan(pa, vlan) ||
        !portCarriesVlan(pb, vlan) ||
        !ifaceUp(topo, da, pa, idx) ||
        !ifaceUp(topo, db, pb, idx)
      )
        continue;
      if (
        stpState(stp, da.id, pa.name, vlan) === "blocking" ||
        stpState(stp, db.id, pb.name, vlan) === "blocking"
      )
        continue;
      if (!adj.has(da.id)) adj.set(da.id, []);
      if (!adj.has(db.id)) adj.set(db.id, []);
      adj.get(da.id).push({ to: db.id, link: l.id });
      adj.get(db.id).push({ to: da.id, link: l.id });
    }
    // union-find cycle detection over forwarding edges
    const parent = new Map([...adj.keys()].map((k) => [k, k]));
    const find = (x) => {
      while (parent.get(x) !== x) {
        parent.set(x, parent.get(parent.get(x)));
        x = parent.get(x);
      }
      return x;
    };
    const seen = new Set();
    for (const [a, list] of adj) {
      for (const { to, link } of list) {
        if (seen.has(link)) continue;
        seen.add(link);
        const ra = find(a);
        const rb = find(to);
        if (ra === rb) loops.push({ vlan, link, between: [a, to] });
        else parent.set(ra, rb);
      }
    }
  }
  return loops;
};
