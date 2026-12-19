// Automatic marking. A check is a small declarative assertion about the lab ("PC1 can reach SRV1", "SW2 is the root bridge
// for VLAN 1", "R1 has OSPF neighbours in state FULL", "the firewall blocks tcp/22 from outside"). Behavioural checks run real
// traffic through a private copy of the network, so marking a learner's work never changes it, and what is marked is what
// the network actually does rather than what the configuration looks like.
import { ip2n, n2ip, isIp, need, clone, parseCidrStr, networkOf } from "./addr.mjs";
import { Network, newRuntime } from "./sim.mjs";
import { ping, tcpConnect, dnsQuery, traceroute } from "./ops.mjs";
import { renderConfig } from "./runcfg.mjs";
import { findForwardingLoops } from "./l2.mjs";
import { deviceByHostname } from "./topology.mjs";

const fresh = (topo, rt, seed = 7) => new Network(clone(topo), clone(rt || newRuntime()), { seed });

const addressOf = (topo, ref) => {
  if (isIp(String(ref))) return String(ref);
  const d = topo.devices[ref] || deviceByHostname(topo, ref);
  need(d, `Check refers to unknown device or address "${ref}"`);
  const i = Object.values(d.interfaces).find((x) => x.ip !== null);
  need(i, `${d.id} has no IP address to test against`);
  return n2ip(i.ip);
};

const result = (check, passed, detail, extra = {}) => ({
  id: check.id,
  title: check.title,
  type: check.type,
  points: passed ? (check.points ?? 1) : 0,
  max: check.points ?? 1,
  passed,
  detail,
  ...extra,
});

const HANDLERS = {
  reachable(c, topo, rt) {
    const net = fresh(topo, rt);
    const to = addressOf(topo, c.to);
    const r = ping(net, c.from, to, { count: c.count ?? 2, timeoutMs: 1500 });
    const ok = r.stats.received > 0;
    const expect = c.expect !== false;
    return result(
      c,
      ok === expect,
      expect
        ? ok
          ? `${c.from} reaches ${to}`
          : `${c.from} cannot reach ${to}: ${r.diagnosis}`
        : ok
          ? `${c.from} can reach ${to}, but should not`
          : `${c.from} is correctly unable to reach ${to}`,
    );
  },

  "tcp-open"(c, topo, rt) {
    const net = fresh(topo, rt);
    const r = tcpConnect(net, c.from, addressOf(topo, c.to), c.port, {
      http: !!c.http,
      timeoutMs: 2500,
    });
    const ok = r.state === "established" && (!c.http || r.http?.status === (c.status ?? 200));
    const expect = c.expect !== false;
    return result(
      c,
      ok === expect,
      `tcp ${c.from} -> ${c.to}:${c.port} ${r.state}${r.http ? ` HTTP ${r.http.status}` : ""}`,
    );
  },

  "tcp-blocked"(c, topo, rt) {
    const net = fresh(topo, rt);
    const r = tcpConnect(net, c.from, addressOf(topo, c.to), c.port, { timeoutMs: 2500 });
    const blocked = r.state === "blocked" || r.state === "timeout" || r.state === "unreachable";
    return result(
      c,
      blocked,
      `tcp ${c.from} -> ${c.to}:${c.port} ended ${r.state}${blocked ? " (blocked as required)" : " (the connection was NOT blocked)"}`,
    );
  },

  "dns-resolves"(c, topo, rt) {
    const net = fresh(topo, rt);
    const r = dnsQuery(net, c.from, c.name, {});
    const want = c.address;
    const ok = r.status === "ok" && (!want || r.addresses.includes(want));
    return result(
      c,
      ok,
      ok
        ? `${c.name} resolves to ${r.addresses.join(", ")}`
        : `${c.name}: ${r.status}${r.addresses.length ? ` (${r.addresses.join(", ")}, expected ${want})` : ""}`,
    );
  },

  "path-via"(c, topo, rt) {
    const net = fresh(topo, rt);
    const r = traceroute(net, c.from, addressOf(topo, c.to), { maxHops: 12, probes: 1 });
    const names = r.hops.map((h) => h.name || h.address).filter(Boolean);
    const through = c.via ? names.includes(c.via) : true;
    const avoided = c.avoid ? !names.includes(c.avoid) : true;
    return result(
      c,
      r.reached && through && avoided,
      `path ${c.from} -> ${c.to}: ${names.join(" > ") || "(no hops)"}${r.reached ? "" : " (not reached)"}`,
    );
  },

  "fhrp-active"(c, topo, rt) {
    const net = fresh(topo, rt);
    const g = net.fhrp.groups.find((x) => x.group === (c.group ?? 1));
    const active = g?.active?.split(" ")[0] ?? null;
    return result(
      c,
      active === c.device,
      `virtual gateway ${g ? g.vip : "(none)"} is served by ${active ?? "nobody"}, expected ${c.device}`,
    );
  },

  "reachable-after-failure"(c, topo, rt) {
    const t2 = clone(topo);
    if (c.failDevice) {
      need(t2.devices[c.failDevice], `Unknown device ${c.failDevice}`);
      for (const i of Object.values(t2.devices[c.failDevice].interfaces)) i.shutdown = true;
    }
    if (c.failLink) {
      const l = t2.links.find((x) => x.id === c.failLink);
      need(l, `Unknown link ${c.failLink}`);
      l.up = false;
    }
    const net = fresh(t2, rt);
    const r = ping(net, c.from, addressOf(t2, c.to), { count: 2, timeoutMs: 1500 });
    return result(
      c,
      r.stats.received > 0,
      `${c.from} -> ${c.to} after ${c.failDevice ? `${c.failDevice} fails` : `link ${c.failLink} fails`}: ${r.stats.received}/${r.stats.sent} replies${r.stats.received ? "" : ` (${r.diagnosis})`}`,
    );
  },

  "config-contains"(c, topo) {
    need(topo.devices[c.device], `Unknown device ${c.device}`);
    const text = renderConfig(topo.devices[c.device]);
    const re = c.regex ? new RegExp(c.regex, "m") : null;
    const ok = re ? re.test(text) : text.includes(c.text);
    return result(
      c,
      c.absent ? !ok : ok,
      `${c.device} configuration ${ok ? "contains" : "does not contain"} ${c.regex ? `/${c.regex}/` : `"${c.text}"`}`,
    );
  },

  route(c, topo, rt) {
    const net = fresh(topo, rt);
    const rib = net.rib(c.device);
    const p = parseCidrStr(c.prefix);
    const r = rib.get(p.net, p.len);
    let ok = !!r;
    if (ok && c.code) ok = r.code === c.code || (c.code === "O" && r.code.startsWith("O"));
    if (ok && c.via) ok = r.hops.some((h) => h.ip !== null && n2ip(h.ip) === c.via);
    if (ok && c.onlyVia)
      ok = r.hops.length === 1 && r.hops[0].ip !== null && n2ip(r.hops[0].ip) === c.onlyVia;
    if (ok && c.metric !== undefined) ok = r.metric === c.metric;
    const expect = c.expect !== false;
    return result(
      c,
      ok === expect,
      r
        ? `${c.device} has ${r.code} ${c.prefix} [${r.ad}/${r.metric}] via ${r.hops.map((h) => (h.ip !== null && h.ip !== undefined ? n2ip(h.ip) : "connected")).join(", ")}`
        : `${c.device} has no route for ${c.prefix}`,
    );
  },

  interface(c, topo, rt) {
    const net = fresh(topo, rt);
    const d = topo.devices[c.device];
    need(d, `Unknown device ${c.device}`);
    const i = d.interfaces[c.ifc];
    need(i, `${c.device} has no ${c.ifc}`);
    const problems = [];
    if (c.ip && (i.ip === null || n2ip(i.ip) !== c.ip))
      problems.push(`address is ${i.ip === null ? "unset" : n2ip(i.ip)}, expected ${c.ip}`);
    if (c.len !== undefined && i.len !== c.len)
      problems.push(`prefix length is /${i.len}, expected /${c.len}`);
    if (c.up === true && (i.shutdown || !net.control))
      problems.push("interface is administratively down");
    if (c.up === false && !i.shutdown) problems.push("interface should be shut down");
    return result(
      c,
      problems.length === 0,
      problems.length
        ? `${c.device} ${c.ifc}: ${problems.join("; ")}`
        : `${c.device} ${c.ifc} is configured as required`,
    );
  },

  "access-vlan"(c, topo) {
    const i = topo.devices[c.device]?.interfaces[c.ifc];
    need(i, `${c.device} has no ${c.ifc}`);
    const ok = i.mode === "access" && i.accessVlan === c.vlan;
    return result(
      c,
      ok,
      `${c.device} ${c.ifc} is ${i.mode}${i.mode === "access" ? ` in VLAN ${i.accessVlan}` : ""}, expected access VLAN ${c.vlan}`,
    );
  },

  "trunk-allows"(c, topo) {
    const i = topo.devices[c.device]?.interfaces[c.ifc];
    need(i, `${c.device} has no ${c.ifc}`);
    const ok = i.mode === "trunk" && (i.trunkAllowed === null || i.trunkAllowed.includes(c.vlan));
    return result(
      c,
      ok,
      `${c.device} ${c.ifc} ${i.mode === "trunk" ? (ok ? `carries VLAN ${c.vlan}` : `does not allow VLAN ${c.vlan}`) : "is not a trunk"}`,
    );
  },

  "ospf-neighbors"(c, topo, rt) {
    const net = fresh(topo, rt);
    const list = (net.control.ospf.neighbors[c.device] || []).filter(
      (n) => n.state.startsWith("FULL") || c.anyState,
    );
    const ok =
      list.length >= (c.min ?? 1) &&
      (!c.neighbor || list.some((n) => n.neighborDevice === c.neighbor));
    return result(
      c,
      ok,
      `${c.device} has ${list.length} OSPF neighbour(s) in FULL${c.neighbor ? ` (looking for ${c.neighbor})` : ""}${net.control.ospf.problems.length && !ok ? `; ${net.control.ospf.problems[0].message}` : ""}`,
    );
  },

  "stp-root"(c, topo, rt) {
    const net = fresh(topo, rt);
    const v = net.stp.vlans[c.vlan];
    const root = v?.domains[0]?.root;
    return result(
      c,
      root === c.device,
      `root bridge for VLAN ${c.vlan} is ${root ?? "unknown"}, expected ${c.device}`,
    );
  },

  "stp-blocking"(c, topo, rt) {
    const net = fresh(topo, rt);
    const blocked = Object.entries(net.stp.ports).filter(
      ([k, v]) => k.startsWith(`${c.vlan}|`) && v.state === "blocking",
    ).length;
    return result(
      c,
      blocked >= (c.min ?? 1),
      `${blocked} port(s) are blocking in VLAN ${c.vlan}, at least ${c.min ?? 1} expected`,
    );
  },

  "no-l2-loop"(c, topo, rt) {
    const net = fresh(topo, rt);
    const loops = findForwardingLoops(net.topo, net.stp);
    return result(
      c,
      loops.length === 0,
      loops.length
        ? `forwarding loop in VLAN ${loops[0].vlan} between ${loops[0].between.join(" and ")}`
        : "no layer 2 forwarding loop",
    );
  },

  "dhcp-bound"(c, topo) {
    const d = topo.devices[c.host];
    need(d, `Unknown device ${c.host}`);
    const nic = d.interfaces.Ethernet0;
    return result(
      c,
      d.host.dhcpClient && nic.ip !== null,
      nic.ip !== null
        ? `${c.host} has ${n2ip(nic.ip)}${d.host.dhcpClient ? " from DHCP" : " (set by hand)"}`
        : `${c.host} has no address`,
    );
  },

  "nat-active"(c, topo, rt) {
    const entries = rt?.nat?.[c.device]?.entries || [];
    return result(
      c,
      entries.length >= (c.min ?? 1),
      `${c.device} holds ${entries.length} NAT translation(s)`,
    );
  },

  "acl-applied"(c, topo) {
    const i = topo.devices[c.device]?.interfaces[c.ifc];
    need(i, `${c.device} has no ${c.ifc}`);
    const applied = c.dir === "out" ? i.aclOut : i.aclIn;
    return result(
      c,
      !!applied && (!c.acl || applied === c.acl),
      applied
        ? `${c.device} ${c.ifc} applies ACL ${applied} ${c.dir || "in"}`
        : `${c.device} ${c.ifc} has no ${c.dir || "in"}bound ACL`,
    );
  },

  "port-security"(c, topo) {
    const p = topo.devices[c.device]?.interfaces[c.ifc];
    need(p, `${c.device} has no ${c.ifc}`);
    const ps = p.portSecurity;
    const ok =
      ps.enabled && ps.max <= (c.maxAllowed ?? 1) && (!c.violation || ps.violation === c.violation);
    return result(
      c,
      ok,
      ps.enabled
        ? `port security on ${c.device} ${c.ifc}: max ${ps.max}, violation ${ps.violation}`
        : `port security is off on ${c.device} ${c.ifc}`,
    );
  },

  "no-duplicate-ip"(c, topo) {
    const seen = new Map();
    let dup = null;
    for (const d of Object.values(topo.devices))
      for (const i of Object.values(d.interfaces)) {
        if (i.ip === null || i.ip === undefined || /^Loopback/.test(i.name)) continue;
        if (seen.has(i.ip) && seen.get(i.ip) !== d.id)
          dup = `${n2ip(i.ip)} on ${seen.get(i.ip)} and ${d.id}`;
        seen.set(i.ip, d.id);
      }
    return result(c, !dup, dup ? `duplicate address ${dup}` : "every IP address is unique");
  },

  "subnet-plan"(c, topo) {
    // each named device/interface must sit in the stated prefix
    const bad = [];
    for (const e of c.entries) {
      const i = topo.devices[e.device]?.interfaces[e.ifc];
      const p = parseCidrStr(e.prefix);
      if (!i || i.ip === null || networkOf(i.ip, p.len) !== p.net || i.len !== p.len)
        bad.push(`${e.device} ${e.ifc}`);
    }
    return result(
      c,
      bad.length === 0,
      bad.length
        ? `not in the planned prefix: ${bad.join(", ")}`
        : "all interfaces follow the plan",
    );
  },
};

export const CHECK_TYPES = Object.keys(HANDLERS);

export const validateCheck = (c) => {
  need(c && typeof c === "object" && HANDLERS[c.type], `Unknown check type "${c?.type}"`, {
    types: CHECK_TYPES,
  });
  need(typeof c.id === "string" && c.id.length <= 40, "Each check needs a short id");
  return true;
};

export const runChecks = (topo, rt, checks) => {
  const results = [];
  for (const c of checks) {
    validateCheck(c);
    try {
      results.push(HANDLERS[c.type](c, topo, rt));
    } catch (e) {
      results.push(result(c, false, `check could not run: ${e.message}`, { error: true }));
    }
  }
  const score = results.reduce((s, r) => s + r.points, 0);
  const max = results.reduce((s, r) => s + r.max, 0);
  return {
    results,
    score,
    max,
    percent: max ? Math.round((1000 * score) / max) / 10 : 0,
    passedAll: results.every((r) => r.passed),
  };
};
