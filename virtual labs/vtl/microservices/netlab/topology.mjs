// The topology document: devices with interfaces and full configuration state, plus the links between interfaces.
// A topology is plain JSON so it can be stored, versioned, diffed, exported and handed to the simulator unchanged.
import {
  need,
  nerr,
  macFor,
  normIfName,
  compareIf,
  isIp,
  ip2n,
  n2ip,
  networkOf,
  inSubnet,
  broadcastOf,
  clone,
  uniq,
} from "./addr.mjs";

export const DEVICE_KINDS = ["router", "switch", "l3switch", "pc", "server", "firewall"];
export const LIMITS = { devices: 80, links: 240, hostnameLen: 30, nameLen: 24 };
const ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,23}$/;

export const isHost = (d) => d.kind === "pc" || d.kind === "server";
export const isSwitch = (d) => d.kind === "switch" || d.kind === "l3switch";
export const isL3 = (d) =>
  d.kind === "router" || d.kind === "firewall" || (d.kind === "l3switch" && d.ipRouting);

const portNames = (kind) => {
  switch (kind) {
    case "router":
      return [
        "GigabitEthernet0/0",
        "GigabitEthernet0/1",
        "GigabitEthernet0/2",
        "GigabitEthernet0/3",
      ];
    case "firewall":
      return ["GigabitEthernet0/0", "GigabitEthernet0/1", "GigabitEthernet0/2"];
    case "switch":
      return [
        ...Array.from({ length: 24 }, (_, i) => `FastEthernet0/${i + 1}`),
        "GigabitEthernet0/1",
        "GigabitEthernet0/2",
      ];
    case "l3switch":
      return Array.from({ length: 24 }, (_, i) => `GigabitEthernet0/${i + 1}`);
    default:
      return ["Ethernet0"];
  }
};

export const makeInterface = (scope, devId, name, kind) => {
  const routedKind = kind === "router" || kind === "firewall" || kind === "pc" || kind === "server";
  return {
    name,
    ip: null,
    len: null,
    mac: macFor(scope, devId, name),
    shutdown: kind === "router" || kind === "firewall",
    description: "",
    speedMbps: name.startsWith("FastEthernet") ? 100 : 1000,
    mode: routedKind ? "routed" : "access",
    accessVlan: 1,
    trunkAllowed: null,
    nativeVlan: 1,
    encap: null,
    aclIn: null,
    aclOut: null,
    natRole: null,
    ospfCost: null,
    ospfHello: 10,
    ospfDead: 40,
    ospfPriority: 1,
    ospfNetworkType: "broadcast",
    dhcpHelper: [],
    portSecurity: { enabled: false, max: 1, violation: "shutdown", sticky: false, macs: [] },
    errDisabled: false,
    portfast: false,
    bpduGuard: false,
    mtu: 1500,
    bandwidthKbps: null,
    stormControl: null,
    trust: false,
    proxyArp: false,
    fhrp: null,
  };
};

export const makeDevice = (scope, kind, id, { hostname, pos } = {}) => {
  need(
    DEVICE_KINDS.includes(kind),
    `Unknown device kind "${kind}". Use one of: ${DEVICE_KINDS.join(", ")}`,
  );
  need(
    ID_RE.test(id),
    `Invalid device id "${id}": start with a letter; letters, digits, - and _ only; at most ${LIMITS.nameLen} characters`,
  );
  const d = {
    id,
    kind,
    hostname: hostname || id,
    pos: pos || { x: 100, y: 100 },
    interfaces: {},
    vlans: kind === "switch" || kind === "l3switch" ? { 1: { name: "default" } } : {},
    routes: [],
    ipRouting: kind === "router" || kind === "firewall",
    ospf: null,
    rip: null,
    acls: {},
    nat: { pools: {}, rules: [], timeoutSec: 86400 },
    dhcp: { pools: {} },
    dnsServer: { enabled: false, records: [], forwarders: [] },
    stp: { mode: "rapid-pvst", priority: {}, enabled: true },
    host: { gateway: null, dns: [], dhcpClient: false, hostname: id },
    services: [],
    mgmt: { defaultGateway: null },
    stateful: kind === "firewall",
    banner: "",
    enableSecret: null,
    users: [],
    macStatic: [],
    security: { snoopingVlans: [], dai: [], bindings: [] },
  };
  for (const n of portNames(kind)) d.interfaces[n] = makeInterface(scope, id, n, kind);
  if (kind === "server")
    d.services = [
      { proto: "tcp", port: 80, name: "http", enabled: true },
      { proto: "tcp", port: 443, name: "https", enabled: true },
    ];
  return d;
};

export const emptyTopology = (name = "Untitled") => ({
  name,
  scope: "p",
  devices: {},
  links: [],
  notes: "",
});

// Link ids are numbered per topology (L1, L2, ...) so that a template always has the same ids for the same cables.
const newLinkId = (topo) => {
  const used = new Set(topo.links.map((l) => l.id));
  let n = topo.links.reduce((m, l) => Math.max(m, Number(/^L(\d+)$/.exec(l.id)?.[1] ?? 0)), 0) + 1;
  while (used.has(`L${n}`)) n++;
  return `L${n}`;
};

export const addDevice = (topo, kind, id, opts = {}) => {
  need(
    Object.keys(topo.devices).length < LIMITS.devices,
    `A topology can hold at most ${LIMITS.devices} devices`,
  );
  need(!topo.devices[id], `Device ${id} already exists`);
  topo.devices[id] = makeDevice(topo.scope, kind, id, opts);
  return topo.devices[id];
};

export const getDevice = (topo, id) => {
  const d = topo.devices[id];
  if (!d) throw nerr(`Unknown device "${id}"`, { devices: Object.keys(topo.devices) }, 404);
  return d;
};

export const getIface = (dev, name) => {
  const full = normIfName(name);
  const i = dev.interfaces[full];
  if (!i)
    throw nerr(
      `${dev.id} has no interface ${full}`,
      { interfaces: Object.keys(dev.interfaces).sort(compareIf) },
      404,
    );
  return i;
};

export const linkIndex = (topo) => {
  const idx = new Map();
  for (const l of topo.links) {
    idx.set(`${l.a.dev}|${l.a.ifc}`, { link: l, peer: l.b, self: l.a });
    idx.set(`${l.b.dev}|${l.b.ifc}`, { link: l, peer: l.a, self: l.b });
  }
  return idx;
};

export const freeInterface = (topo, dev, preferred) => {
  const used = new Set();
  for (const l of topo.links) {
    if (l.a.dev === dev.id) used.add(l.a.ifc);
    if (l.b.dev === dev.id) used.add(l.b.ifc);
  }
  if (preferred) {
    const full = normIfName(preferred);
    need(dev.interfaces[full], `${dev.id} has no interface ${full}`);
    need(!used.has(full), `${dev.id} ${full} is already cabled`);
    return full;
  }
  const phys = Object.keys(dev.interfaces)
    .filter((n) => !/^(Vlan|Loopback|Port-channel|Tunnel)/.test(n) && !n.includes("."))
    .sort(compareIf);
  const free = phys.find((n) => !used.has(n));
  need(free, `${dev.id} has no free interface left`);
  return free;
};

export const connect = (topo, a, b, opts = {}) => {
  need(
    Object.keys(topo.links).length < LIMITS.links,
    `A topology can hold at most ${LIMITS.links} links`,
  );
  const da = getDevice(topo, a.dev);
  const db = getDevice(topo, b.dev);
  need(da.id !== db.id, "A link must join two different devices");
  const ia = freeInterface(topo, da, a.ifc);
  const ib = freeInterface(topo, db, b.ifc);
  const link = {
    id: opts.id || newLinkId(topo),
    a: { dev: da.id, ifc: ia },
    b: { dev: db.id, ifc: ib },
    up: opts.up !== false,
    delayMs: opts.delayMs ?? 0.1,
    lossPct: opts.lossPct ?? 0,
    bandwidthMbps:
      opts.bandwidthMbps ?? Math.min(da.interfaces[ia].speedMbps, db.interfaces[ib].speedMbps),
  };
  need(
    Number.isFinite(link.delayMs) && link.delayMs >= 0 && link.delayMs <= 2000,
    "delayMs must be between 0 and 2000",
  );
  need(
    Number.isFinite(link.lossPct) && link.lossPct >= 0 && link.lossPct <= 100,
    "lossPct must be between 0 and 100",
  );
  need(
    Number.isFinite(link.bandwidthMbps) && link.bandwidthMbps > 0,
    "bandwidthMbps must be positive",
  );
  topo.links.push(link);
  return link;
};

export const removeLink = (topo, id) => {
  const i = topo.links.findIndex((l) => l.id === id);
  need(i >= 0, `Unknown link ${id}`);
  return topo.links.splice(i, 1)[0];
};

export const removeDevice = (topo, id) => {
  getDevice(topo, id);
  delete topo.devices[id];
  topo.links = topo.links.filter((l) => l.a.dev !== id && l.b.dev !== id);
};

export const renameDevice = (topo, id, next) => {
  const d = getDevice(topo, id);
  need(ID_RE.test(next), `Invalid device id "${next}"`);
  need(!topo.devices[next], `Device ${next} already exists`);
  delete topo.devices[id];
  d.id = next;
  if (d.hostname === id) d.hostname = next;
  if (d.host.hostname === id) d.host.hostname = next;
  topo.devices[next] = d;
  for (const l of topo.links) {
    if (l.a.dev === id) l.a.dev = next;
    if (l.b.dev === id) l.b.dev = next;
  }
  return d;
};

// ---------------------------------------------------------------- derived state

// Physical/line status of one interface: what `show ip interface brief` calls Status and Protocol.
export const ifaceStatus = (topo, dev, ifc, idx = linkIndex(topo)) => {
  const i = typeof ifc === "string" ? dev.interfaces[ifc] : ifc;
  if (!i) return { admin: "down", line: "down", protocol: "down" };
  const admin = i.shutdown ? "administratively down" : "up";
  if (i.shutdown) return { admin, line: "down", protocol: "down" };
  if (i.errDisabled) return { admin: "err-disabled", line: "down", protocol: "down" };
  if (/^Loopback/.test(i.name)) return { admin, line: "up", protocol: "up" };
  if (/^Vlan/.test(i.name)) {
    const vid = Number(i.name.slice(4));
    const live =
      !!dev.vlans[vid] &&
      Object.values(dev.interfaces).some(
        (p) => !/^Vlan/.test(p.name) && portCarriesVlan(p, vid) && ifaceUp(topo, dev, p, idx),
      );
    return { admin, line: live ? "up" : "down", protocol: live ? "up" : "down" };
  }
  if (i.name.includes(".")) {
    const parent = dev.interfaces[i.name.split(".")[0]];
    const p = parent ? ifaceStatus(topo, dev, parent, idx) : { line: "down" };
    return { admin, line: p.line, protocol: p.line };
  }
  const hit = idx.get(`${dev.id}|${i.name}`);
  if (!hit || !hit.link.up) return { admin, line: "down", protocol: "down" };
  const peerDev = topo.devices[hit.peer.dev];
  const peer = peerDev?.interfaces[hit.peer.ifc];
  if (!peer || peer.shutdown || peer.errDisabled) return { admin, line: "down", protocol: "down" };
  return { admin, line: "up", protocol: "up" };
};

export const ifaceUp = (topo, dev, ifc, idx) => ifaceStatus(topo, dev, ifc, idx).line === "up";

export const portCarriesVlan = (port, vid) => {
  if (port.mode === "access") return port.accessVlan === vid;
  if (port.mode === "trunk")
    return port.nativeVlan === vid || port.trunkAllowed === null || port.trunkAllowed.includes(vid);
  return false;
};

// The addresses a device answers for (interfaces that are up/up and have an IP).
export const activeAddresses = (topo, dev) => {
  const idx = linkIndex(topo);
  const out = [];
  for (const i of Object.values(dev.interfaces)) {
    if (i.ip === null || i.ip === undefined) continue;
    if (!ifaceUp(topo, dev, i, idx)) continue;
    out.push({ ifc: i.name, ip: i.ip, len: i.len, mac: i.mac });
  }
  return out;
};

export const deviceByIp = (topo, ip) => {
  for (const d of Object.values(topo.devices)) {
    for (const i of Object.values(d.interfaces)) if (i.ip === ip) return { dev: d, ifc: i };
  }
  return null;
};

export const deviceByHostname = (topo, name) => {
  const n = String(name).toLowerCase();
  return (
    Object.values(topo.devices).find(
      (d) => d.id.toLowerCase() === n || d.hostname.toLowerCase() === n,
    ) || null
  );
};

// ---------------------------------------------------------------- validation

export const validateTopology = (topo) => {
  const errors = [];
  const warnings = [];
  const err = (code, message, ref) => errors.push({ code, message, ref });
  const warn = (code, message, ref) => warnings.push({ code, message, ref });
  const devs = Object.values(topo.devices);
  if (devs.length > LIMITS.devices) err("too-many-devices", `More than ${LIMITS.devices} devices`);
  if (topo.links.length > LIMITS.links) err("too-many-links", `More than ${LIMITS.links} links`);

  const used = new Map();
  for (const l of topo.links) {
    for (const end of [l.a, l.b]) {
      const d = topo.devices[end.dev];
      if (!d) {
        err("link-device", `Link ${l.id} joins unknown device ${end.dev}`, l.id);
        continue;
      }
      if (!d.interfaces[end.ifc]) {
        err(
          "link-interface",
          `Link ${l.id} uses ${end.dev} ${end.ifc}, which does not exist`,
          l.id,
        );
        continue;
      }
      const k = `${end.dev}|${end.ifc}`;
      if (used.has(k))
        err(
          "interface-reused",
          `${end.dev} ${end.ifc} is cabled twice (links ${used.get(k)} and ${l.id})`,
          k,
        );
      used.set(k, l.id);
    }
    if (l.a.dev === l.b.dev) err("link-loop", `Link ${l.id} connects ${l.a.dev} to itself`, l.id);
  }

  const idx = linkIndex(topo);
  const addrOwner = new Map();
  for (const d of devs) {
    const subnets = [];
    for (const i of Object.values(d.interfaces)) {
      if (i.ip === null || i.ip === undefined) continue;
      const ref = `${d.id} ${i.name}`;
      if (i.len === null) {
        err("ip-no-mask", `${ref} has an address without a mask`, ref);
        continue;
      }
      if (i.len < 31 && (i.ip === networkOf(i.ip, i.len) || i.ip === broadcastOf(i.ip, i.len)))
        warn(
          "ip-network-or-broadcast",
          `${ref} uses ${n2ip(i.ip)}, which is the network or broadcast address of its subnet`,
          ref,
        );
      if (addrOwner.has(i.ip) && addrOwner.get(i.ip) !== ref)
        warn(
          "duplicate-ip",
          `${n2ip(i.ip)} is configured on ${addrOwner.get(i.ip)} and on ${ref}`,
          ref,
        );
      addrOwner.set(i.ip, ref);
      if (i.fhrp && i.fhrp.vip !== null && i.len !== null && !inSubnet(i.fhrp.vip, i.ip, i.len))
        err(
          "fhrp-vip-off-subnet",
          `${ref}: standby ${i.fhrp.group} virtual IP ${n2ip(i.fhrp.vip)} is not in the interface subnet`,
          ref,
        );
      if (i.fhrp && i.fhrp.vip === i.ip)
        err(
          "fhrp-vip-is-interface",
          `${ref}: the virtual IP must differ from the interface address`,
          ref,
        );
      for (const s of subnets) {
        if (
          s.name !== i.name &&
          (inSubnet(i.ip, s.net, s.len) || inSubnet(s.net, networkOf(i.ip, i.len), i.len))
        )
          err(
            "overlapping-subnets",
            `${d.id}: ${s.name} and ${i.name} are in overlapping subnets`,
            ref,
          );
      }
      subnets.push({ name: i.name, net: networkOf(i.ip, i.len), len: i.len });
    }
    for (const r of d.routes) {
      if (r.nextHop === null && !r.iface)
        err(
          "route-no-exit",
          `${d.id}: static route ${n2ip(r.net)}/${r.len} has neither a next hop nor an exit interface`,
          d.id,
        );
    }
    if (isHost(d)) {
      const nic = d.interfaces.Ethernet0;
      if (nic.ip !== null && !d.host.gateway)
        warn(
          "host-no-gateway",
          `${d.id} has an address but no default gateway: it can only reach its own subnet`,
          d.id,
        );
      if (d.host.gateway !== null && nic.ip !== null && !inSubnet(d.host.gateway, nic.ip, nic.len))
        warn(
          "gateway-off-subnet",
          `${d.id}: gateway ${n2ip(d.host.gateway)} is not in ${n2ip(networkOf(nic.ip, nic.len))}/${nic.len}`,
          d.id,
        );
    }
    if (isSwitch(d)) {
      for (const i of Object.values(d.interfaces)) {
        if (i.mode === "access" && !d.vlans[i.accessVlan] && !/^Vlan/.test(i.name))
          warn(
            "vlan-missing",
            `${d.id} ${i.name} is in VLAN ${i.accessVlan}, which is not defined on the switch`,
            `${d.id} ${i.name}`,
          );
      }
    }
  }

  // cross-checks per link
  for (const l of topo.links) {
    const a = topo.devices[l.a.dev]?.interfaces[l.a.ifc];
    const b = topo.devices[l.b.dev]?.interfaces[l.b.ifc];
    if (!a || !b) continue;
    if (a.ip !== null && b.ip !== null && a.len !== null && b.len !== null) {
      if (a.len !== b.len || networkOf(a.ip, a.len) !== networkOf(b.ip, b.len))
        warn(
          "link-subnet-mismatch",
          `Link ${l.id}: ${l.a.dev} ${n2ip(a.ip)}/${a.len} and ${l.b.dev} ${n2ip(b.ip)}/${b.len} are not in the same subnet`,
          l.id,
        );
    }
    if (a.mode === "trunk" && b.mode === "trunk" && a.nativeVlan !== b.nativeVlan)
      warn(
        "native-vlan-mismatch",
        `Link ${l.id}: native VLAN is ${a.nativeVlan} on ${l.a.dev} but ${b.nativeVlan} on ${l.b.dev}`,
        l.id,
      );
    if ((a.mode === "trunk") !== (b.mode === "trunk") && ![a, b].some((x) => x.mode === "routed"))
      warn(
        "trunk-access-mismatch",
        `Link ${l.id}: one end is a trunk and the other is an access port`,
        l.id,
      );
    if (a.speedMbps !== b.speedMbps)
      warn(
        "speed-mismatch",
        `Link ${l.id}: ${l.a.dev} runs ${a.speedMbps} Mb/s but ${l.b.dev} runs ${b.speedMbps} Mb/s`,
        l.id,
      );
  }
  void idx;
  return { ok: errors.length === 0, errors, warnings };
};

// ---------------------------------------------------------------- canvas (the existing VTL topology page) <-> NETLAB

const CANVAS_KINDS = {
  router: "router",
  switch: "switch",
  firewall: "firewall",
  server: "server",
  pc: "pc",
};

export const fromCanvas = (canvas, name = "Imported canvas") => {
  need(
    canvas && Array.isArray(canvas.nodes) && Array.isArray(canvas.links),
    "canvas must be {nodes:[{id,type,x,y}], links:[{a,b}]}",
  );
  const topo = emptyTopology(name);
  for (const n of canvas.nodes) {
    const kind = CANVAS_KINDS[n.type];
    need(kind, `Canvas node ${n.id} has unsupported type "${n.type}"`);
    addDevice(topo, kind, n.id, { pos: { x: Number(n.x) || 0, y: Number(n.y) || 0 } });
  }
  for (const l of canvas.links)
    connect(
      topo,
      { dev: l.a },
      { dev: l.b },
      { delayMs: l.w ? Math.min(2000, Number(l.w) * 0.1) : undefined },
    );
  return topo;
};

export const toCanvas = (topo) => ({
  nodes: Object.values(topo.devices).map((d) => ({
    id: d.id,
    type: d.kind === "l3switch" ? "switch" : d.kind,
    x: d.pos.x,
    y: d.pos.y,
  })),
  links: topo.links.map((l) => ({ a: l.a.dev, b: l.b.dev, w: 1 })),
});

// ---------------------------------------------------------------- misc helpers

export const cloneTopology = (topo) => clone(topo);

export const summarise = (topo) => {
  const byKind = {};
  for (const d of Object.values(topo.devices)) byKind[d.kind] = (byKind[d.kind] || 0) + 1;
  return {
    name: topo.name,
    devices: Object.keys(topo.devices).length,
    links: topo.links.length,
    byKind,
    linksDown: topo.links.filter((l) => !l.up).length,
  };
};

export const adjacency = (topo, { onlyUp = true } = {}) => {
  const adj = new Map(Object.keys(topo.devices).map((k) => [k, []]));
  for (const l of topo.links) {
    if (onlyUp && !l.up) continue;
    adj.get(l.a.dev)?.push({ to: l.b.dev, link: l.id, ifc: l.a.ifc, peerIfc: l.b.ifc });
    adj.get(l.b.dev)?.push({ to: l.a.dev, link: l.id, ifc: l.b.ifc, peerIfc: l.a.ifc });
  }
  return adj;
};

export const subnetsOf = (topo) => {
  const set = new Map();
  for (const d of Object.values(topo.devices)) {
    for (const i of Object.values(d.interfaces)) {
      if (i.ip === null || i.len === null) continue;
      const net = networkOf(i.ip, i.len);
      const k = `${net}/${i.len}`;
      if (!set.has(k)) set.set(k, { net, len: i.len, members: [] });
      set.get(k).members.push({ dev: d.id, ifc: i.name, ip: i.ip });
    }
  }
  return [...set.values()].sort((a, b) => a.net - b.net || a.len - b.len);
};

export const assertIp = (v, what) => {
  need(isIp(v), `Invalid ${what}: ${v}`);
  return ip2n(v);
};

export const uniqueIds = (topo) => uniq(Object.keys(topo.devices));
