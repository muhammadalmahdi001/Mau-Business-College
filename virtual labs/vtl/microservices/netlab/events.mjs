// Syslog for the lab. Real devices tell you what happened ("%LINK-3-UPDOWN ...", "%OSPF-5-ADJCHG ..."); so do these. Messages are
// derived by comparing a digest of the network before and after every change or operation, plus events the simulator itself
// observed (port-security violations, duplicate addresses, MAC flaps, virtual-gateway takeovers). They are stored per device in the
// project's runtime and readable with `show logging` or the API, which teaches learners to read logs before they touch a config.
import { n2ip, clone } from "./addr.mjs";
import { ifaceStatus, linkIndex } from "./topology.mjs";
import { Network } from "./sim.mjs";

export const SEVERITY = {
  emergency: 0,
  alert: 1,
  critical: 2,
  error: 3,
  warning: 4,
  notice: 5,
  informational: 6,
  debug: 7,
};
const MAX_LOG = 300;

export const digestOf = (topo, rt) => {
  const net = new Network(clone(topo), clone(rt || { clock: 0 }), { traceLimit: 1 });
  const idx = linkIndex(net.topo);
  const ifaces = {};
  for (const d of Object.values(net.topo.devices)) {
    for (const i of Object.values(d.interfaces)) {
      if (/^(Loopback)/.test(i.name)) continue;
      const st = ifaceStatus(net.topo, d, i, idx);
      ifaces[`${d.id}|${i.name}`] = {
        line: st.line,
        protocol: st.protocol,
        admin: st.admin,
        errDisabled: !!i.errDisabled,
      };
    }
  }
  const adj = {};
  for (const [dev, list] of Object.entries(net.control.ospf.neighbors))
    adj[dev] = Object.fromEntries(list.map((n) => [`${n.neighborId}@${n.ifc}`, n.state]));
  const stpRoots = {};
  for (const [v, inst] of Object.entries(net.stp.vlans))
    stpRoots[v] = inst.domains.map((x) => x.root).join(",");
  const gw = {};
  for (const g of net.fhrp.groups) gw[g.key] = g.active;
  const routes = {};
  for (const [id, rib] of net.control.ribs)
    routes[id] = rib.all().filter((r) => r.code !== "L" && r.code !== "C").length;
  return { ifaces, adj, stpRoots, gw, routes };
};

const msg = (device, severity, facility, mnemonic, text) => ({
  device,
  severity,
  facility,
  mnemonic,
  text,
});

export const diffDigest = (before, after) => {
  const out = [];
  for (const [k, a] of Object.entries(after.ifaces)) {
    const b = before.ifaces[k];
    if (!b) continue;
    const [dev, ifc] = k.split("|");
    if (a.errDisabled && !b.errDisabled)
      out.push(
        msg(
          dev,
          "error",
          "PM",
          "ERR_DISABLE",
          `psecure-violation error detected on ${ifc}, putting ${ifc} in err-disable state`,
        ),
      );
    if (a.admin !== b.admin && a.admin === "administratively down")
      out.push(
        msg(
          dev,
          "notice",
          "LINK",
          "UPDOWN",
          `Interface ${ifc}, changed state to administratively down`,
        ),
      );
    else if (a.admin !== b.admin && b.admin === "administratively down")
      out.push(
        msg(dev, "notice", "LINK", "CHANGED", `Interface ${ifc}, changed state to ${a.line}`),
      );
    if (a.line !== b.line && a.admin === "up")
      out.push(msg(dev, "error", "LINK", "UPDOWN", `Interface ${ifc}, changed state to ${a.line}`));
    if (a.protocol !== b.protocol)
      out.push(
        msg(
          dev,
          "notice",
          "LINEPROTO",
          "UPDOWN",
          `Line protocol on Interface ${ifc}, changed state to ${a.protocol}`,
        ),
      );
  }
  const devs = new Set([...Object.keys(before.adj), ...Object.keys(after.adj)]);
  for (const dev of devs) {
    const bn = before.adj[dev] || {};
    const an = after.adj[dev] || {};
    for (const k of Object.keys(an)) {
      const [rid, ifc] = k.split("@");
      if (!bn[k])
        out.push(
          msg(
            dev,
            "notice",
            "OSPF",
            "ADJCHG",
            `Process 1, Nbr ${rid} on ${ifc} from LOADING to ${an[k].split("/")[0]}, Loading Done`,
          ),
        );
    }
    for (const k of Object.keys(bn)) {
      const [rid, ifc] = k.split("@");
      if (!an[k])
        out.push(
          msg(
            dev,
            "notice",
            "OSPF",
            "ADJCHG",
            `Process 1, Nbr ${rid} on ${ifc} from ${bn[k].split("/")[0]} to DOWN, Neighbor Down: Interface down or detached`,
          ),
        );
    }
  }
  for (const [v, root] of Object.entries(after.stpRoots)) {
    if (before.stpRoots[v] !== undefined && before.stpRoots[v] !== root)
      out.push(
        msg(
          root.split(",")[0] || "network",
          "notice",
          "SPANTREE",
          "ROOTCHANGE",
          `Root changed for VLAN ${v}: new root is ${root}`,
        ),
      );
  }
  for (const [g, active] of Object.entries(after.gw)) {
    if (before.gw[g] !== undefined && before.gw[g] !== active && active) {
      const [dev, ...rest] = active.split(" ");
      out.push(
        msg(
          dev,
          "notice",
          "HSRP",
          "STATECHANGE",
          `${rest.join(" ")} Grp ${g.split("#")[1]} state Standby -> Active (virtual IP ${g.split("#")[0]})`,
        ),
      );
    }
  }
  for (const [dev, n] of Object.entries(after.routes)) {
    if (before.routes[dev] !== undefined && before.routes[dev] !== n)
      out.push(
        msg(
          dev,
          "informational",
          "ROUTING",
          "TABLE",
          `Routing table changed: ${before.routes[dev]} learned routes -> ${n}`,
        ),
      );
  }
  return out;
};

export const eventsFromTrace = (trace) => {
  const out = [];
  const seen = new Set();
  const once = (k, m) => {
    if (!seen.has(k)) {
      seen.add(k);
      out.push(m);
    }
  };
  for (const e of trace) {
    if (e.kind === "security" && e.violation)
      once(
        `${e.dev}|${e.ifc}|${e.msg}`,
        msg(e.dev, "warning", "PORT_SECURITY", "PSECURE_VIOLATION", e.msg),
      );
    if (e.kind === "conflict")
      once(`${e.dev}|${e.msg}`, msg(e.dev, "warning", "IP", "DUPADDR", e.msg));
    if (e.kind === "learn" && e.flap)
      once(`${e.dev}|${e.msg}`, msg(e.dev, "warning", "SW_MATM", "MACFLAP_NOTIF", e.msg));
    if (e.kind === "fhrp")
      once(`${e.dev}|${e.msg}`, msg(e.dev, "notice", "HSRP", "TAKEOVER", e.msg));
    if (e.kind === "abort")
      once("abort", msg(e.dev || "network", "critical", "SYS", "STORM", e.msg));
  }
  return out;
};

export const format = (e) => `%${e.facility}-${SEVERITY[e.severity]}-${e.mnemonic}: ${e.text}`;

export const appendLogs = (rt, nowMs, events, { max = MAX_LOG } = {}) => {
  rt.logs ||= {};
  for (const e of events) {
    const list = (rt.logs[e.device] ||= []);
    list.push({ t: Math.round(nowMs), severity: e.severity, line: format(e) });
    if (list.length > max) list.splice(0, list.length - max);
  }
  return events.length;
};

export const readLogs = (rt, { device = null, maxSeverity = 7 } = {}) => {
  const out = [];
  for (const [dev, list] of Object.entries(rt.logs || {})) {
    if (device && dev !== device) continue;
    for (const e of list) if (SEVERITY[e.severity] <= maxSeverity) out.push({ device: dev, ...e });
  }
  return out.sort((a, b) => a.t - b.t);
};

export const showLogging = (rt, devId, nowMs) => {
  const list = rt.logs?.[devId] || [];
  const head = [
    "Syslog logging: enabled",
    `    Console logging: level debugging, ${list.length} messages logged`,
    "",
    "Log Buffer (bounded):",
    "",
  ];
  return (
    [
      ...head,
      ...list.map(
        (e) =>
          `*${new Date(1767225600000 + e.t).toISOString().slice(5, 23).replace("T", " ")}: ${e.line}`,
      ),
    ].join("\n") + (list.length ? "" : `(no messages yet; simulated time ${Math.round(nowMs)} ms)`)
  );
};
