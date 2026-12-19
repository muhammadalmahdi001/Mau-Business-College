// Control plane: builds every device's routing table from the topology and its configuration.
//   connected / local  from interfaces that are up/up
//   static             with next-hop recursion and floating (administrative-distance) routes
//   RIPv2              synchronous Bellman-Ford rounds with split horizon, hop limit 15, redistribution
//   OSPF               adjacency checks (area, timers, subnet, network type, duplicate router id), DR/BDR election, router/network
//                      LSA graph, Dijkstra per area with equal-cost paths, inter-area summaries through ABRs, E2 external routes
// The result is deterministic: the same topology always converges to the same tables, and every protocol decision that a
// learner might wonder about (why is there no adjacency? why was this route not chosen?) is recorded in the diagnostics.
import { n2ip, networkOf, inSubnet, broadcastOf, cidrText, wildMatch, ip2n } from "./addr.mjs";
import { isHost, isSwitch, linkIndex, ifaceUp } from "./topology.mjs";
import { broadcastDomain } from "./l2.mjs";

export const AD = { C: 0, L: 0, S: 1, O: 110, "O IA": 110, "O E1": 110, "O E2": 110, R: 120 };
const RIP_INFINITY = 16;
const OSPF_REF_MBPS = 100;

// ---------------------------------------------------------------- RIB container

export class Rib {
  constructor() {
    this.routes = new Map();
    this.byLen = new Map();
  }

  key(net, len) {
    return `${net}/${len}`;
  }

  get(net, len) {
    return this.routes.get(this.key(net, len));
  }

  set(route) {
    this.routes.set(this.key(route.net, route.len), route);
    if (!this.byLen.has(route.len)) this.byLen.set(route.len, new Map());
    this.byLen.get(route.len).set(route.net, route);
  }

  delete(net, len) {
    this.routes.delete(this.key(net, len));
    this.byLen.get(len)?.delete(net);
  }

  lookup(ip) {
    for (let len = 32; len >= 0; len--) {
      const m = this.byLen.get(len);
      if (!m) continue;
      const r = m.get(networkOf(ip, len));
      if (r) return r;
    }
    return null;
  }

  all() {
    return [...this.routes.values()].sort((a, b) => a.net - b.net || a.len - b.len);
  }
}

// ---------------------------------------------------------------- helpers

const l3Interfaces = (topo, d, idx) =>
  Object.values(d.interfaces).filter(
    (i) => i.ip !== null && i.len !== null && ifaceUp(topo, d, i, idx),
  );

export const participatesInRouting = (d) =>
  d.kind === "router" || d.kind === "firewall" || (d.kind === "l3switch" && d.ipRouting);

export const ospfCost = (i) => {
  if (i.ospfCost) return i.ospfCost;
  if (/^Loopback/.test(i.name)) return 1;
  const kbps = i.bandwidthKbps || i.speedMbps * 1000;
  return Math.max(1, Math.floor((OSPF_REF_MBPS * 1000) / kbps));
};

export const ospfRouterId = (topo, d) => {
  if (!d.ospf) return null;
  if (d.ospf.routerId !== null && d.ospf.routerId !== undefined) return d.ospf.routerId;
  const idx = linkIndex(topo);
  const ifs = l3Interfaces(topo, d, idx);
  const loops = ifs.filter((i) => /^Loopback/.test(i.name));
  const pool = loops.length ? loops : ifs;
  return pool.length ? Math.max(...pool.map((i) => i.ip)) : 0;
};

const classfulNet = (ip) => {
  const a = ip >>> 24;
  if (a < 128) return { net: (ip & 0xff000000) >>> 0, len: 8 };
  if (a < 192) return { net: (ip & 0xffff0000) >>> 0, len: 16 };
  return { net: (ip & 0xffffff00) >>> 0, len: 24 };
};

const ospfAreaFor = (d, i) => {
  if (!d.ospf) return null;
  for (const n of d.ospf.networks) if (wildMatch(i.ip, n.base, n.wild)) return n.area;
  return null;
};

const ripEnabled = (d, i) => {
  if (!d.rip) return false;
  const c = classfulNet(i.ip);
  return d.rip.networks.some((n) => n.net === c.net);
};

// ---------------------------------------------------------------- static route resolution

const resolveStatic = (topo, d, rib, route, idx, depth = 0) => {
  if (route.iface) {
    const i = d.interfaces[route.iface];
    if (!i || !ifaceUp(topo, d, i, idx)) return null;
    return [{ ip: route.nextHop, ifc: i.name, direct: route.nextHop === null }];
  }
  if (depth > 3) return null;
  // connected subnet containing the next hop?
  for (const i of l3Interfaces(topo, d, idx)) {
    if (inSubnet(route.nextHop, i.ip, i.len) && route.nextHop !== i.ip)
      return [{ ip: route.nextHop, ifc: i.name }];
  }
  // recursive: via another route (never itself)
  const via = rib.lookup(route.nextHop);
  if (via && !(via.net === route.net && via.len === route.len) && via.code !== "L")
    return via.hops.map((h) => ({ ip: h.ip ?? route.nextHop, ifc: h.ifc }));
  return null;
};

// ---------------------------------------------------------------- RIP

const computeRip = (topo, idx, stp, ribs, diag) => {
  const routers = Object.values(topo.devices).filter((d) => d.rip && participatesInRouting(d));
  const out = { rounds: 0, converged: true, neighbors: {}, updates: [] };
  if (!routers.length) return out;
  const state = new Map();
  const domains = new Map();
  const dom = (d, i) => {
    const k = `${d.id}|${i.name}`;
    if (!domains.has(k)) domains.set(k, broadcastDomain(topo, stp, d.id, i.name));
    return domains.get(k);
  };

  for (const d of routers) {
    const table = new Map();
    for (const i of l3Interfaces(topo, d, idx)) {
      if (!ripEnabled(d, i)) continue;
      table.set(`${networkOf(i.ip, i.len)}/${i.len}`, {
        net: networkOf(i.ip, i.len),
        len: i.len,
        metric: 0,
        hop: null,
        ifc: i.name,
        from: null,
        local: true,
      });
    }
    for (const [k, red] of Object.entries(d.rip.redistribute || {})) {
      if (!red) continue;
      const seed = d.rip.redistribute[`${k}Metric`] ?? 1;
      const rib = ribs.get(d.id);
      for (const r of rib.all()) {
        const match =
          (k === "static" && (r.code === "S" || r.code === "S*")) ||
          (k === "connected" && r.code === "C") ||
          (k === "ospf" && r.code.startsWith("O"));
        if (!match || table.has(`${r.net}/${r.len}`)) continue;
        table.set(`${r.net}/${r.len}`, {
          net: r.net,
          len: r.len,
          metric: seed,
          hop: null,
          ifc: r.hops[0]?.ifc ?? null,
          from: null,
          local: true,
          redistributed: k,
        });
      }
    }
    if (d.rip.defaultOriginate)
      table.set("0/0", {
        net: 0,
        len: 0,
        metric: 1,
        hop: null,
        ifc: null,
        from: null,
        local: true,
        redistributed: "default",
      });
    state.set(d.id, { d, table });
  }

  // neighbour relationships, discovered through the L2 broadcast domain of every enabled, non-passive interface
  const links = [];
  for (const d of routers) {
    for (const i of l3Interfaces(topo, d, idx)) {
      if (!ripEnabled(d, i)) continue;
      const members = dom(d, i);
      for (const m of members) {
        if (m.dev === d.id && m.ifc === i.name) continue;
        const od = topo.devices[m.dev];
        const oi = od.interfaces[m.ifc];
        if (!od.rip || !ripEnabled(od, oi) || !participatesInRouting(od)) continue;
        if (oi.len !== i.len || networkOf(oi.ip, oi.len) !== networkOf(i.ip, i.len)) {
          diag.push({
            proto: "rip",
            severity: "warn",
            device: d.id,
            message: `${d.id} ${i.name} and ${od.id} ${oi.name} share a segment but are in different subnets (${cidrText(networkOf(i.ip, i.len), i.len)} vs ${cidrText(networkOf(oi.ip, oi.len), oi.len)}): no RIP exchange`,
          });
          continue;
        }
        if (d.rip.version !== od.rip.version)
          diag.push({
            proto: "rip",
            severity: "warn",
            device: d.id,
            message: `RIP version mismatch between ${d.id} (v${d.rip.version}) and ${od.id} (v${od.rip.version})`,
          });
        links.push({ from: d.id, fromIfc: i.name, to: od.id, toIfc: oi.name, toIp: i.ip });
      }
      const nb = links
        .filter((l) => l.from === d.id && l.fromIfc === i.name)
        .map((l) => `${l.to} (${n2ip(topo.devices[l.to].interfaces[l.toIfc].ip)})`);
      (out.neighbors[d.id] ||= []).push({
        ifc: i.name,
        passive: d.rip.passive.includes(i.name),
        neighbors: nb,
      });
    }
  }

  const MAX_ROUNDS = 60;
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    let changed = false;
    const snapshot = new Map(
      [...state].map(([id, s]) => [id, new Map([...s.table].map(([k, v]) => [k, { ...v }]))]),
    );
    for (const l of links) {
      const sender = state.get(l.to);
      const receiver = state.get(l.from);
      if (!sender || !receiver) continue;
      // `l.from` receives on fromIfc what `l.to` sends out of toIfc
      if (sender.d.rip.passive.includes(l.toIfc)) continue;
      const sendIp = sender.d.interfaces[l.toIfc].ip;
      const recvIfc = receiver.d.interfaces[l.fromIfc];
      for (const e of snapshot.get(l.to).values()) {
        if (e.ifc === l.toIfc && !e.local) continue; // split horizon
        let net = e.net;
        let len = e.len;
        if (sender.d.rip.autoSummary) {
          const c = classfulNet(e.net);
          if (!inSubnet(sendIp, c.net, c.len) && len > c.len) {
            net = c.net;
            len = c.len;
          }
        }
        const metric = Math.min(RIP_INFINITY, e.metric + 1);
        const key = `${net}/${len}`;
        const cur = receiver.table.get(key);
        if (cur && cur.local) continue;
        if (metric >= RIP_INFINITY) {
          if (cur && cur.from === l.to && cur.hop === sendIp) {
            receiver.table.delete(key);
            changed = true;
          }
          continue;
        }
        if (
          !cur ||
          metric < cur.metric ||
          (cur.from === l.to && cur.hop === sendIp && metric !== cur.metric)
        ) {
          if (!cur || cur.metric !== metric || cur.hop !== sendIp) {
            receiver.table.set(key, {
              net,
              len,
              metric,
              hop: sendIp,
              ifc: recvIfc.name,
              from: l.to,
              local: false,
            });
            changed = true;
          }
        } else if (cur && metric === cur.metric && cur.hop !== sendIp) {
          cur.alt = cur.alt || [];
          if (!cur.alt.some((a) => a.hop === sendIp)) {
            cur.alt.push({ hop: sendIp, ifc: recvIfc.name, from: l.to });
            changed = true;
          }
        }
      }
    }
    out.rounds = round;
    if (!changed) break;
    if (round === MAX_ROUNDS) {
      out.converged = false;
      diag.push({
        proto: "rip",
        severity: "error",
        message: `RIP did not converge within ${MAX_ROUNDS} rounds`,
      });
    }
  }
  out.tables = state;
  return out;
};

// ---------------------------------------------------------------- OSPF

const buildOspf = (topo, idx, stp, diag) => {
  const routers = Object.values(topo.devices).filter((d) => d.ospf && participatesInRouting(d));
  const result = {
    routers: {},
    neighbors: {},
    segments: [],
    areas: new Map(),
    spf: {},
    problems: [],
    routes: new Map(),
    lsdb: {},
  };
  if (!routers.length) return result;

  const rid = new Map();
  for (const d of routers) rid.set(d.id, ospfRouterId(topo, d));
  const ridSeen = new Map();
  for (const [id, r] of rid) {
    if (ridSeen.has(r)) {
      const msg = `Duplicate OSPF router id ${n2ip(r)} on ${ridSeen.get(r)} and ${id}: neighbours will not reach FULL`;
      diag.push({ proto: "ospf", severity: "error", device: id, message: msg });
      result.problems.push({
        kind: "duplicate-router-id",
        devices: [ridSeen.get(r), id],
        message: msg,
      });
    }
    ridSeen.set(r, id);
  }

  // enabled interfaces
  const enabled = new Map();
  for (const d of routers) {
    for (const i of l3Interfaces(topo, d, idx)) {
      const area = ospfAreaFor(d, i);
      if (area === null) continue;
      enabled.set(`${d.id}|${i.name}`, {
        d,
        i,
        area,
        passive: d.ospf.passive.includes(i.name) || /^Loopback/.test(i.name),
        cost: ospfCost(i),
      });
    }
  }

  // adjacencies per segment
  const segments = new Map();
  const adjPairs = new Set();
  const segKey = (e) => `${e.area}|${networkOf(e.i.ip, e.i.len)}/${e.i.len}`;
  for (const [key, e] of enabled) {
    if (e.passive) continue;
    const members = broadcastDomain(topo, stp, e.d.id, e.i.name);
    for (const m of members) {
      if (m.dev === e.d.id && m.ifc === e.i.name) continue;
      const o = enabled.get(`${m.dev}|${m.ifc}`);
      if (!o || o.passive) continue;
      const pk = [key, `${m.dev}|${m.ifc}`].sort().join("~");
      if (adjPairs.has(pk)) continue;
      adjPairs.add(pk);
      const why = [];
      if (o.area !== e.area) why.push(`area mismatch (${e.area} vs ${o.area})`);
      if (e.i.ospfHello !== o.i.ospfHello)
        why.push(`hello interval mismatch (${e.i.ospfHello}s vs ${o.i.ospfHello}s)`);
      if (e.i.ospfDead !== o.i.ospfDead)
        why.push(`dead interval mismatch (${e.i.ospfDead}s vs ${o.i.ospfDead}s)`);
      if (e.i.len !== o.i.len || networkOf(e.i.ip, e.i.len) !== networkOf(o.i.ip, o.i.len))
        why.push(
          `subnet mismatch (${cidrText(networkOf(e.i.ip, e.i.len), e.i.len)} vs ${cidrText(networkOf(o.i.ip, o.i.len), o.i.len)})`,
        );
      if (e.i.ospfNetworkType !== o.i.ospfNetworkType)
        why.push(`network type mismatch (${e.i.ospfNetworkType} vs ${o.i.ospfNetworkType})`);
      if (e.i.mtu !== o.i.mtu)
        why.push(`MTU mismatch (${e.i.mtu} vs ${o.i.mtu}): stuck in EXSTART`);
      if (rid.get(e.d.id) === rid.get(o.d.id)) why.push("duplicate router id");
      if (why.length) {
        const msg = `${e.d.id} ${e.i.name} and ${o.d.id} ${o.i.name} do not form an adjacency: ${why.join("; ")}`;
        diag.push({ proto: "ospf", severity: "warn", device: e.d.id, message: msg });
        result.problems.push({
          kind: "no-adjacency",
          devices: [e.d.id, o.d.id],
          reasons: why,
          message: msg,
        });
        continue;
      }
      const sk = segKey(e);
      if (!segments.has(sk))
        segments.set(sk, {
          key: sk,
          area: e.area,
          net: networkOf(e.i.ip, e.i.len),
          len: e.i.len,
          members: new Map(),
        });
      const seg = segments.get(sk);
      seg.members.set(key, e);
      seg.members.set(`${m.dev}|${m.ifc}`, o);
    }
  }

  // DR / BDR election and neighbour tables
  for (const seg of segments.values()) {
    const list = [...seg.members.values()];
    const type = list[0].i.ospfNetworkType;
    seg.networkType = type;
    seg.p2p = type === "point-to-point" || (list.length === 2 && type !== "broadcast");
    if (!seg.p2p) {
      const cands = list
        .filter((e) => e.i.ospfPriority > 0)
        .sort((a, b) => b.i.ospfPriority - a.i.ospfPriority || rid.get(b.d.id) - rid.get(a.d.id));
      seg.dr = cands[0] || null;
      seg.bdr = cands[1] || null;
    }
    for (const e of list) {
      const arr = (result.neighbors[e.d.id] ||= []);
      for (const o of list) {
        if (o === e) continue;
        let role = "-";
        if (!seg.p2p) role = o === seg.dr ? "DR" : o === seg.bdr ? "BDR" : "DROTHER";
        arr.push({
          neighborId: n2ip(rid.get(o.d.id)),
          neighborDevice: o.d.id,
          priority: o.i.ospfPriority,
          state: seg.p2p
            ? "FULL/-"
            : e === seg.dr || e === seg.bdr || o === seg.dr || o === seg.bdr
              ? `FULL/${role}`
              : `2WAY/${role}`,
          address: o.i.ip,
          ifc: e.i.name,
          area: e.area,
        });
      }
    }
  }
  result.segments = [...segments.values()].map((s) => ({
    area: s.area,
    prefix: cidrText(s.net, s.len),
    networkType: s.networkType,
    members: [...s.members.values()].map((e) => `${e.d.id} ${e.i.name}`),
    dr: s.dr ? `${s.dr.d.id} (${n2ip(rid.get(s.dr.d.id))})` : null,
    bdr: s.bdr ? `${s.bdr.d.id} (${n2ip(rid.get(s.bdr.d.id))})` : null,
  }));

  // area graphs: vertices are routers ("r:id") and transit networks ("n:key"); stubs hang off routers
  const areaGraph = new Map();
  const graphOf = (a) => {
    if (!areaGraph.has(a))
      areaGraph.set(a, { edges: new Map(), stubs: new Map(), routers: new Set() });
    return areaGraph.get(a);
  };
  const addEdge = (g, u, v, cost, meta) => {
    if (!g.edges.has(u)) g.edges.set(u, []);
    g.edges.get(u).push({ to: v, cost, ...meta });
  };
  for (const e of enabled.values()) {
    const g = graphOf(e.area);
    g.routers.add(`r:${e.d.id}`);
    const prefix = { net: networkOf(e.i.ip, e.i.len), len: e.i.len };
    const stub = g.stubs.get(`r:${e.d.id}`) || [];
    // a prefix is a stub unless it is an adjacency segment (then it is represented by the transit vertex or p2p edge)
    const seg = [...segments.values()].find((s) => s.members.has(`${e.d.id}|${e.i.name}`));
    if (!seg || seg.p2p) stub.push({ ...prefix, cost: e.cost, ifc: e.i.name });
    g.stubs.set(`r:${e.d.id}`, stub);
  }
  for (const seg of segments.values()) {
    const g = graphOf(seg.area);
    const members = [...seg.members.values()];
    if (seg.p2p) {
      for (const a of members)
        for (const b of members)
          if (a !== b)
            addEdge(g, `r:${a.d.id}`, `r:${b.d.id}`, a.cost, {
              via: { ifc: a.i.name, ip: b.i.ip },
            });
      // the point-to-point subnet is also advertised as a stub with the interface cost
      for (const a of members) {
        const arr = g.stubs.get(`r:${a.d.id}`) || [];
        arr.push({ net: seg.net, len: seg.len, cost: a.cost, ifc: a.i.name });
        g.stubs.set(`r:${a.d.id}`, arr);
      }
    } else {
      const nv = `n:${seg.key}`;
      for (const a of members) {
        addEdge(g, `r:${a.d.id}`, nv, a.cost, { ifc: a.i.name });
        addEdge(g, nv, `r:${a.d.id}`, 0, { ifc: a.i.name, ip: a.i.ip });
      }
      g.transit = g.transit || new Map();
      g.transit.set(nv, { net: seg.net, len: seg.len });
    }
  }

  const dijkstra = (g, source) => {
    const dist = new Map([[source, 0]]);
    const first = new Map([[source, [{ self: true }]]]);
    const done = new Set();
    for (;;) {
      let u = null;
      for (const [v, dv] of dist) if (!done.has(v) && (u === null || dv < dist.get(u))) u = v;
      if (u === null) break;
      done.add(u);
      for (const e of g.edges.get(u) || []) {
        const nd = dist.get(u) + e.cost;
        const hops = [];
        if (u === source) {
          if (e.to.startsWith("r:")) hops.push({ ifc: e.via.ifc, ip: e.via.ip });
          else hops.push({ ifc: e.ifc, viaSegment: e.to });
        } else if (first.get(u)[0]?.viaSegment && e.to.startsWith("r:")) {
          // leaving the first transit network towards a router: next hop is that router's interface on the segment
          for (const h of first.get(u)) hops.push({ ifc: h.ifc, ip: e.ip });
        } else hops.push(...first.get(u));
        if (!dist.has(e.to) || nd < dist.get(e.to)) {
          dist.set(e.to, nd);
          first.set(e.to, hops);
        } else if (nd === dist.get(e.to) && !done.has(e.to)) {
          const merged = [...first.get(e.to)];
          for (const h of hops)
            if (
              !merged.some((m) => m.ifc === h.ifc && m.ip === h.ip && m.viaSegment === h.viaSegment)
            )
              merged.push(h);
          first.set(e.to, merged);
        }
      }
    }
    return { dist, first };
  };

  // Intra-area routes per router
  const routesFor = new Map(routers.map((d) => [d.id, new Map()]));
  const spfInfo = {};
  const addRoute = (devId, r) => {
    const m = routesFor.get(devId);
    const k = `${r.net}/${r.len}`;
    const cur = m.get(k);
    const rank = { O: 0, "O IA": 1, "O E1": 2, "O E2": 3 };
    if (!cur || rank[r.code] < rank[cur.code] || (r.code === cur.code && r.metric < cur.metric))
      m.set(k, r);
    else if (cur && r.code === cur.code && r.metric === cur.metric) {
      for (const h of r.hops)
        if (!cur.hops.some((x) => x.ifc === h.ifc && x.ip === h.ip)) cur.hops.push(h);
    }
  };
  const resolveHops = (devId, firstHops, destPrefix) =>
    firstHops
      .filter((h) => !h.self)
      .map((h) => ({ ip: h.ip ?? null, ifc: h.ifc, dest: destPrefix }));

  const abrAdvert = new Map(); // `${abrId}|${area}` -> Map(prefixKey -> {net,len,cost})
  const perRouterArea = new Map(); // `${devId}|${area}` -> spf
  for (const d of routers) {
    const areas = new Set([...enabled.values()].filter((e) => e.d === d).map((e) => e.area));
    for (const a of areas) {
      const g = graphOf(a);
      const spf = dijkstra(g, `r:${d.id}`);
      perRouterArea.set(`${d.id}|${a}`, spf);
      spfInfo[`${d.id}`] = spfInfo[d.id] || { areas: {} };
      spfInfo[d.id].areas[a] = {
        reachableRouters: [...spf.dist.keys()].filter((k) => k.startsWith("r:")).length,
        costs: Object.fromEntries(
          [...spf.dist].filter(([k]) => k.startsWith("r:")).map(([k, v]) => [k.slice(2), v]),
        ),
      };
      for (const [v, stubs] of g.stubs) {
        if (!spf.dist.has(v) || v === `r:${d.id}`) continue;
        for (const s of stubs) {
          addRoute(d.id, {
            net: s.net,
            len: s.len,
            code: "O",
            ad: 110,
            metric: spf.dist.get(v) + s.cost,
            hops: resolveHops(d.id, spf.first.get(v), s),
            area: a,
          });
        }
      }
      for (const [nv, p] of g.transit || []) {
        if (!spf.dist.has(nv)) continue;
        addRoute(d.id, {
          net: p.net,
          len: p.len,
          code: "O",
          ad: 110,
          metric: spf.dist.get(nv),
          hops: resolveHops(d.id, spf.first.get(nv), p),
          area: a,
        });
      }
    }
  }

  // Inter-area: ABRs advertise their reachable prefixes between area 0 and the other areas; iterate to a fixed point.
  const abrs = routers.filter(
    (d) => new Set([...enabled.values()].filter((e) => e.d === d).map((e) => e.area)).size > 1,
  );
  if (abrs.length) {
    for (let iter = 0; iter < 6; iter++) {
      let changed = false;
      for (const b of abrs) {
        const bAreas = [
          ...new Set([...enabled.values()].filter((e) => e.d === b).map((e) => e.area)),
        ];
        if (!bAreas.includes(0)) {
          diag.push({
            proto: "ospf",
            severity: "warn",
            device: b.id,
            message: `${b.id} has interfaces in areas ${bAreas.join(", ")} but none in area 0: it is not a working ABR`,
          });
          continue;
        }
        for (const target of bAreas) {
          const adv = abrAdvert.get(`${b.id}|${target}`) || new Map();
          for (const [k, r] of routesFor.get(b.id)) {
            const sourceArea = r.area;
            if (r.code === "O" || r.code === "O IA") {
              // intra-area routes of area A go into area 0; area-0 routes (intra or inter) go to the other areas; never back into their own area
              const ok =
                target === 0
                  ? sourceArea !== 0 && r.code === "O"
                  : sourceArea === 0 || r.code === "O IA";
              if (!ok || sourceArea === target) continue;
              const prev = adv.get(k);
              if (!prev || r.metric < prev.cost) {
                adv.set(k, { net: r.net, len: r.len, cost: r.metric });
                changed = true;
              }
            }
          }
          abrAdvert.set(`${b.id}|${target}`, adv);
        }
      }
      for (const d of routers) {
        const areas = [
          ...new Set([...enabled.values()].filter((e) => e.d === d).map((e) => e.area)),
        ];
        for (const a of areas) {
          const spf = perRouterArea.get(`${d.id}|${a}`);
          for (const b of abrs) {
            if (b === d) continue;
            const adv = abrAdvert.get(`${b.id}|${a}`);
            if (!adv || !spf.dist.has(`r:${b.id}`)) continue;
            for (const s of adv.values()) {
              const before = routesFor.get(d.id).get(`${s.net}/${s.len}`);
              const route = {
                net: s.net,
                len: s.len,
                code: "O IA",
                ad: 110,
                metric: spf.dist.get(`r:${b.id}`) + s.cost,
                hops: resolveHops(d.id, spf.first.get(`r:${b.id}`), s),
                area: a,
              };
              addRoute(d.id, route);
              const after = routesFor.get(d.id).get(`${s.net}/${s.len}`);
              if (
                !before ||
                before.metric !== after.metric ||
                before.code !== after.code ||
                before.hops.length !== after.hops.length
              )
                changed = true;
            }
          }
        }
      }
      if (!changed) break;
    }
  }

  result.routesFor = routesFor;
  result.spf = spfInfo;
  result.rid = rid;
  result.perRouterArea = perRouterArea;
  result.enabled = enabled;
  result.graph = areaGraph;
  result.dijkstra = dijkstra;
  result.resolveHops = resolveHops;
  result.addRoute = addRoute;
  result.lsdb = Object.fromEntries(
    [...areaGraph].map(([a, g]) => [
      a,
      {
        routers: [...g.routers].map((r) => r.slice(2)),
        transitNetworks: [...(g.transit || new Map())].map(([, p]) => cidrText(p.net, p.len)),
        stubNetworks: [...g.stubs].flatMap(([v, list]) =>
          list.map((s) => ({ router: v.slice(2), prefix: cidrText(s.net, s.len), cost: s.cost })),
        ),
      },
    ]),
  );
  return result;
};

// External (E2) routes: default-information originate and redistribution, injected once the other protocols have run.
const injectOspfExternal = (topo, idx, ospf, ribs, ripOut) => {
  if (!ospf.routesFor) return;
  const asbrs = [];
  for (const d of Object.values(topo.devices)) {
    if (!d.ospf || !participatesInRouting(d)) continue;
    const ext = [];
    if (d.ospf.defaultOriginate) ext.push({ net: 0, len: 0, metric: 1, tag: "default" });
    for (const [k, red] of Object.entries(d.ospf.redistribute || {})) {
      if (!red || k.endsWith("Metric")) continue;
      const seed = d.ospf.redistribute[`${k}Metric`] ?? 20;
      const rib = ribs.get(d.id);
      if (k === "rip" && ripOut?.tables) {
        for (const e of ripOut.tables.get(d.id)?.table.values() || [])
          if (!e.local) ext.push({ net: e.net, len: e.len, metric: seed, tag: "rip" });
        continue;
      }
      for (const r of rib.all()) {
        const match =
          (k === "static" && (r.code === "S" || r.code === "S*")) ||
          (k === "connected" && r.code === "C");
        if (match) ext.push({ net: r.net, len: r.len, metric: seed, tag: k });
      }
    }
    if (ext.length) asbrs.push({ d, ext });
  }
  for (const { d: asbr, ext } of asbrs) {
    for (const [devId] of ospf.routesFor) {
      if (devId === asbr.id) continue;
      // cost to the ASBR over the best area graph both share (or via ABR distance when in another area)
      let best = null;
      for (const [k, spf] of ospf.perRouterArea) {
        if (!k.startsWith(`${devId}|`)) continue;
        const area = k.split("|")[1];
        let dist = spf.dist.get(`r:${asbr.id}`);
        let first = spf.first.get(`r:${asbr.id}`);
        if (dist === undefined) {
          // reach the ASBR through an ABR of this area
          for (const [k2, spf2] of ospf.perRouterArea) {
            if (!k2.startsWith(`${asbr.id}|`)) continue;
            for (const [vk, vd] of spf.dist) {
              if (!vk.startsWith("r:")) continue;
              const abrId = vk.slice(2);
              if (
                abrId === devId ||
                !spf2.dist.has(`r:${abrId}`) ||
                !ospf.perRouterArea.has(`${abrId}|${area}`)
              )
                continue;
              const total = vd + spf2.dist.get(`r:${abrId}`);
              if (dist === undefined || total < dist) {
                dist = total;
                first = spf.first.get(vk);
              }
            }
          }
        }
        if (dist !== undefined && (!best || dist < best.dist)) best = { dist, first };
      }
      if (!best) continue;
      for (const e of ext) {
        ospf.addRoute(devId, {
          net: e.net,
          len: e.len,
          code: "O E2",
          ad: 110,
          metric: e.metric,
          internal: best.dist,
          hops: ospf.resolveHops(devId, best.first, e),
          area: null,
        });
      }
    }
  }
};

// ---------------------------------------------------------------- main entry

export const computeRouting = (topo, stp) => {
  const idx = linkIndex(topo);
  const diag = [];
  const ribs = new Map();

  // 1. connected and local
  for (const d of Object.values(topo.devices)) {
    const rib = new Rib();
    for (const i of l3Interfaces(topo, d, idx)) {
      const net = networkOf(i.ip, i.len);
      const existing = rib.get(net, i.len);
      if (existing && existing.code === "C") existing.hops.push({ ip: null, ifc: i.name });
      else
        rib.set({
          net,
          len: i.len,
          code: "C",
          ad: 0,
          metric: 0,
          hops: [{ ip: null, ifc: i.name }],
        });
      rib.set({
        net: i.ip,
        len: 32,
        code: "L",
        ad: 0,
        metric: 0,
        hops: [{ ip: null, ifc: i.name }],
        local: true,
      });
    }
    ribs.set(d.id, rib);
  }

  // 2. hosts: default gateway; L2 switches: management default gateway
  for (const d of Object.values(topo.devices)) {
    const gw = isHost(d)
      ? d.host.gateway
      : isSwitch(d) && !d.ipRouting
        ? d.mgmt.defaultGateway
        : null;
    if (gw === null || gw === undefined) continue;
    const rib = ribs.get(d.id);
    const nic = l3Interfaces(topo, d, idx).find((i) => inSubnet(gw, i.ip, i.len));
    if (nic)
      rib.set({ net: 0, len: 0, code: "S*", ad: 1, metric: 0, hops: [{ ip: gw, ifc: nic.name }] });
  }

  // 3. static routes of routing devices, first pass (connected next hops), second pass after the IGPs (recursive ones)
  const applyStatic = (d, rib, pass) => {
    for (const r of d.routes) {
      const key = rib.get(r.net, r.len);
      if (pass === 1 && r.nextHop !== null && !r.iface) {
        const direct = l3Interfaces(topo, d, idx).find((i) => inSubnet(r.nextHop, i.ip, i.len));
        if (!direct) continue;
      }
      const hops = resolveStatic(topo, d, rib, r, idx);
      if (!hops) continue;
      const ad = r.ad ?? 1;
      if (key && key.ad < ad) continue;
      if (key && key.ad === ad && key.code.startsWith("S")) {
        for (const h of hops)
          if (!key.hops.some((x) => x.ip === h.ip && x.ifc === h.ifc)) key.hops.push(h);
        continue;
      }
      rib.set({
        net: r.net,
        len: r.len,
        code: r.net === 0 && r.len === 0 ? "S*" : "S",
        ad,
        metric: 0,
        hops,
        tag: r.tag,
      });
    }
  };
  for (const d of Object.values(topo.devices))
    if (participatesInRouting(d) || isSwitch(d)) applyStatic(d, ribs.get(d.id), 1);

  // 4. OSPF, then RIP, then external OSPF routes
  const ospf = buildOspf(topo, idx, stp, diag);
  const install = (devId, r) => {
    const rib = ribs.get(devId);
    const cur = rib.get(r.net, r.len);
    if (cur && (cur.ad < r.ad || (cur.ad === r.ad && cur.metric < r.metric))) return;
    if (cur && cur.ad === r.ad && cur.metric === r.metric && cur.code === r.code) {
      for (const h of r.hops)
        if (!cur.hops.some((x) => x.ip === h.ip && x.ifc === h.ifc)) cur.hops.push(h);
      return;
    }
    if (r.hops.length) rib.set(r);
  };
  const ripOut = computeRip(topo, idx, stp, ribs, diag);
  injectOspfExternal(topo, idx, ospf, ribs, ripOut);
  if (ospf.routesFor)
    for (const [devId, m] of ospf.routesFor)
      for (const r of m.values())
        install(devId, {
          ...r,
          code: r.code === "O E2" && r.net === 0 && r.len === 0 ? "O*E2" : r.code,
        });
  if (ripOut.tables) {
    for (const [devId, s] of ripOut.tables) {
      for (const e of s.table.values()) {
        if (e.local) continue;
        const hops = [
          { ip: e.hop, ifc: e.ifc },
          ...(e.alt || []).map((a) => ({ ip: a.hop, ifc: a.ifc })),
        ];
        install(devId, { net: e.net, len: e.len, code: "R", ad: 120, metric: e.metric, hops });
      }
    }
  }
  for (const d of Object.values(topo.devices))
    if (participatesInRouting(d) || isSwitch(d)) applyStatic(d, ribs.get(d.id), 2);

  return { ribs, ospf, rip: ripOut, diagnostics: diag };
};

// ---------------------------------------------------------------- presentation helpers

export const routeLine = (r) => {
  const prefix = `${cidrText(r.net, r.len)}`;
  const code = r.code.padEnd(5);
  if (r.code === "C") return `${code} ${prefix} is directly connected, ${r.hops[0].ifc}`;
  if (r.code === "L") return `${code} ${n2ip(r.net)}/32 is directly connected, ${r.hops[0].ifc}`;
  const metric =
    r.code === "S" || r.code === "S*"
      ? r.ad === 1
        ? "[1/0]"
        : `[${r.ad}/0]`
      : `[${r.ad}/${r.metric}]`;
  const first = r.hops[0];
  const lines = [
    `${code} ${prefix} ${metric} via ${first.ip !== null ? n2ip(first.ip) : "connected"}, ${first.ifc}`,
  ];
  for (const h of r.hops.slice(1))
    lines.push(
      `${" ".repeat(7 + prefix.length)}[${r.ad}/${r.metric}] via ${h.ip !== null ? n2ip(h.ip) : "connected"}, ${h.ifc}`,
    );
  return lines.join("\n");
};

export const showIpRoute = (dev, rib) => {
  const lines = [
    "Codes: C - connected, L - local, S - static, R - RIP, O - OSPF, IA - OSPF inter area, E2 - OSPF external type 2, * - candidate default",
    "",
  ];
  const def = rib.get(0, 0);
  lines.push(
    def
      ? `Gateway of last resort is ${def.hops[0].ip !== null ? n2ip(def.hops[0].ip) : "not set"} to network 0.0.0.0`
      : "Gateway of last resort is not set",
  );
  lines.push("");
  for (const r of rib.all()) lines.push(routeLine(r));
  void dev;
  return lines.join("\n");
};

export const routeToJson = (r) => ({
  prefix: cidrText(r.net, r.len),
  code: r.code,
  ad: r.ad,
  metric: r.metric,
  area: r.area ?? undefined,
  nextHops: r.hops.map((h) => ({
    ip: h.ip === null || h.ip === undefined ? null : n2ip(h.ip),
    interface: h.ifc,
  })),
});

export const ribToJson = (rib) =>
  rib
    .all()
    .filter((r) => r.code !== "L")
    .map(routeToJson);
