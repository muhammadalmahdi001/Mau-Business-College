// Address maths and naming helpers. The API stores IPv4 addresses as unsigned 32-bit integers.

export const ntoa = (n) =>
  n === null || n === undefined
    ? ""
    : [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");

export function aton(text) {
  const m = String(text)
    .trim()
    .match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

export const maskOf = (len) => (len <= 0 ? 0 : (0xffffffff << (32 - len)) >>> 0);
export const networkOf = (ip, len) => (ip & maskOf(len)) >>> 0;
export const cidr = (ip, len) => (ip === null || ip === undefined ? "" : `${ntoa(ip)}/${len}`);
export const maskText = (len) => ntoa(maskOf(len));

export function parseCidr(text) {
  const m = String(text)
    .trim()
    .match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/);
  if (!m) return null;
  const ip = aton(m[1]);
  const len = Number(m[2]);
  if (ip === null || len > 32) return null;
  return { ip, len };
}

/** Shorten Cisco-style names for canvas labels: GigabitEthernet0/1 → Gi0/1. */
export function shortIf(name) {
  return String(name)
    .replace(/^GigabitEthernet/, "Gi")
    .replace(/^FastEthernet/, "Fa")
    .replace(/^TenGigabitEthernet/, "Te")
    .replace(/^Ethernet/, "Eth")
    .replace(/^Loopback/, "Lo")
    .replace(/^Vlan/, "Vl")
    .replace(/^Port-channel/, "Po");
}

export const KIND_LABEL = {
  router: "Router",
  switch: "Switch",
  l3switch: "Layer 3 switch",
  pc: "PC",
  server: "Server",
  firewall: "Firewall",
};
export const isHost = (d) => d.kind === "pc" || d.kind === "server";
export const isSwitch = (d) => d.kind === "switch" || d.kind === "l3switch";
export const isRouting = (d) =>
  d.kind === "router" || d.kind === "l3switch" || d.kind === "firewall";

/** Interfaces of a device that are physical (not SVI, loopback or subinterface). */
export const physicalInterfaces = (dev) =>
  Object.values(dev.interfaces).filter(
    (i) => !/^(Vlan|Loopback|Port-channel)/.test(i.name) && !i.name.includes("."),
  );

/** Physical interfaces with no cable attached. */
export function freeInterfaces(topology, devId) {
  const used = new Set();
  for (const l of topology.links) {
    if (l.a.dev === devId) used.add(l.a.ifc);
    if (l.b.dev === devId) used.add(l.b.ifc);
  }
  return physicalInterfaces(topology.devices[devId]).filter((i) => !used.has(i.name));
}

/** The link attached to a device interface, with the far end resolved. */
export function peerOf(topology, devId, ifc) {
  for (const l of topology.links) {
    if (l.a.dev === devId && l.a.ifc === ifc) return { link: l, far: l.b };
    if (l.b.dev === devId && l.b.ifc === ifc) return { link: l, far: l.a };
  }
  return null;
}

export function linksOf(topology, devId) {
  return topology.links.filter((l) => l.a.dev === devId || l.b.dev === devId);
}

/** Primary IPv4 shown under a node on the canvas. */
export function primaryAddress(dev) {
  const withIp = Object.values(dev.interfaces).filter((i) => i.ip !== null && i.ip !== undefined);
  if (!withIp.length) return "";
  if (isHost(dev)) return cidr(withIp[0].ip, withIp[0].len);
  return withIp.length > 1 ? `${withIp.length} addresses` : cidr(withIp[0].ip, withIp[0].len);
}

export function nextDeviceId(topology, kind) {
  const prefix =
    { router: "R", switch: "SW", l3switch: "L3SW", pc: "PC", server: "SRV", firewall: "FW" }[
      kind
    ] || "D";
  let n = 1;
  while (topology.devices[`${prefix}${n}`]) n += 1;
  return `${prefix}${n}`;
}

export const sevKind = (s) =>
  s === "error" || s === "critical" || s === "high"
    ? "bad"
    : s === "warning" || s === "warn" || s === "medium"
      ? "warn"
      : s === "info" || s === "low"
        ? "info"
        : "";
