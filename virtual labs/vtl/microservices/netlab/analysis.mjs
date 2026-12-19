// Design-review tools built on top of the simulator. Where the core platform already has the algorithm (articulation points,
// config diffing and dangerous-command linting, unified diff) it is imported rather than rewritten.
import {
  n2ip,
  ip2n,
  need,
  networkOf,
  broadcastOf,
  cidrText,
  inSubnet,
  hostCount,
  aggregate,
  round,
  clone,
  parseCidrStr,
  lenToMask,
  isIp,
} from "./addr.mjs";
import { articulation, adjOf } from "../../core/lib/graph.mjs";
import { unified } from "../../core/lib/diff.mjs";
import { parseConfig, diffConfig, lint as lintCommands } from "../../core/lib/devconfig.mjs";
import { isHost, isSwitch, subnetsOf, validateTopology, linkIndex, ifaceUp } from "./topology.mjs";
import { Network, newRuntime } from "./sim.mjs";
import { ping } from "./ops.mjs";
import { renderConfig } from "./runcfg.mjs";
import { findForwardingLoops } from "./l2.mjs";
import { participatesInRouting } from "./routing.mjs";

// ---------------------------------------------------------------- IPAM

export const ipamAudit = (topo) => {
  const subnets = subnetsOf(topo).filter((s) => s.len < 32);
  const findings = [];
  const rows = subnets.map((s) => {
    const usable = hostCount(s.len);
    const used = new Set(s.members.map((m) => m.ip)).size;
    const row = {
      prefix: cidrText(s.net, s.len),
      usable,
      used,
      utilisationPct: usable ? round((100 * used) / usable, 1) : 100,
      members: s.members.map((m) => `${m.dev} ${m.ifc} ${n2ip(m.ip)}`),
    };
    if (s.len <= 24 && used > 0 && used / usable < 0.02 && usable >= 254)
      findings.push({
        severity: "info",
        code: "oversized-subnet",
        message: `${row.prefix} has room for ${usable} hosts but only ${used} address(es) are used: a smaller subnet would waste less address space`,
      });
    if (usable > 0 && used / usable > 0.85)
      findings.push({
        severity: "warn",
        code: "subnet-nearly-full",
        message: `${row.prefix} is ${row.utilisationPct}% full`,
      });
    return row;
  });
  for (let i = 0; i < subnets.length; i++) {
    for (let j = i + 1; j < subnets.length; j++) {
      const a = subnets[i];
      const b = subnets[j];
      if (a.len === b.len && a.net === b.net) continue;
      if (inSubnet(b.net, a.net, a.len) || inSubnet(a.net, b.net, b.len))
        findings.push({
          severity: "error",
          code: "overlapping-subnets",
          message: `${cidrText(a.net, a.len)} and ${cidrText(b.net, b.len)} overlap: routing will be ambiguous`,
        });
    }
  }
  const owners = new Map();
  for (const s of subnets)
    for (const m of s.members) {
      if (owners.has(m.ip) && owners.get(m.ip) !== m.dev)
        findings.push({
          severity: "error",
          code: "duplicate-ip",
          message: `${n2ip(m.ip)} is used by ${owners.get(m.ip)} and ${m.dev}`,
        });
      owners.set(m.ip, m.dev);
    }
  const summary = aggregate(subnets.map((s) => ({ net: s.net, len: s.len }))).map((c) =>
    cidrText(c.net, c.len),
  );
  return { subnets: rows, findings, aggregatedPrefixes: summary, totalAddressesUsed: owners.size };
};

// ---------------------------------------------------------------- VLSM planner

export const vlsmPlan = (base, requirements) => {
  const b = parseCidrStr(base, "base network");
  need(
    Array.isArray(requirements) && requirements.length > 0 && requirements.length <= 64,
    "requirements must be a list of 1-64 {name, hosts}",
  );
  const reqs = requirements
    .map((r) => {
      need(
        r &&
          typeof r.name === "string" &&
          Number.isInteger(r.hosts) &&
          r.hosts >= 1 &&
          r.hosts <= 2 ** 24,
        "each requirement needs a name and a host count",
      );
      let len = 32;
      while (len > 0 && hostCount(len) < r.hosts + (r.gatewayReserve === false ? 0 : 0)) len--;
      if (r.hosts <= 2) len = Math.min(len, 30);
      return { name: r.name, hosts: r.hosts, len };
    })
    .sort((x, y) => x.len - y.len || x.name.localeCompare(y.name));
  let cursor = b.net;
  const end = broadcastOf(b.net, b.len);
  const allocations = [];
  for (const r of reqs) {
    const size = 2 ** (32 - r.len);
    const aligned = Math.ceil(cursor / size) * size;
    need(
      aligned + size - 1 <= end,
      `Not enough space in ${base}: ${r.name} (${r.hosts} hosts) does not fit`,
    );
    allocations.push({
      name: r.name,
      hostsNeeded: r.hosts,
      prefix: cidrText(aligned, r.len),
      mask: lenToMask(r.len),
      usableHosts: hostCount(r.len),
      gateway: n2ip(aligned + 1),
      range: `${n2ip(aligned + 1)} - ${n2ip(aligned + size - 2)}`,
      broadcast: n2ip(aligned + size - 1),
      spare: hostCount(r.len) - r.hosts,
    });
    cursor = aligned + size;
  }
  const total = 2 ** (32 - b.len);
  const used = allocations.reduce((s, a) => s + 2 ** (32 - Number(a.prefix.split("/")[1])), 0);
  return {
    base: cidrText(b.net, b.len),
    allocations,
    addressesAllocated: used,
    addressesFree: total - (cursor - b.net),
    efficiencyPct: round((100 * allocations.reduce((s, a) => s + a.hostsNeeded, 0)) / used, 1),
  };
};

// ---------------------------------------------------------------- reachability

const hostsOf = (topo) =>
  Object.values(topo.devices).filter((d) => isHost(d) && d.interfaces.Ethernet0.ip !== null);

export const reachabilityMatrix = (topo, rt, { devices = null, maxHosts = 14 } = {}) => {
  let hosts = hostsOf(topo);
  if (devices) hosts = hosts.filter((h) => devices.includes(h.id));
  need(
    hosts.length <= maxHosts,
    `Too many hosts for a full matrix (${hosts.length} > ${maxHosts}); pass "devices" to choose some`,
  );
  const base = clone(rt || newRuntime());
  const cells = {};
  let ok = 0;
  let total = 0;
  for (const a of hosts) {
    cells[a.id] = {};
    for (const b of hosts) {
      if (a.id === b.id) {
        cells[a.id][b.id] = "self";
        continue;
      }
      const net = new Network(clone(topo), clone(base), { seed: 3 });
      const r = ping(net, a.id, n2ip(b.interfaces.Ethernet0.ip), { count: 1, timeoutMs: 1500 });
      total++;
      if (r.stats.received) {
        ok++;
        cells[a.id][b.id] = "ok";
      } else cells[a.id][b.id] = r.results[0].status;
    }
  }
  return {
    hosts: hosts.map((h) => h.id),
    cells,
    reachablePairs: ok,
    totalPairs: total,
    percent: total ? round((100 * ok) / total, 1) : 100,
  };
};

// ---------------------------------------------------------------- redundancy and failure impact

export const redundancyAnalysis = (topo) => {
  const edges = topo.links.filter((l) => l.up).map((l) => ({ a: l.a.dev, b: l.b.dev, link: l.id }));
  const nodes = Object.keys(topo.devices);
  const A = adjOf(edges);
  for (const n of nodes) if (!A.has(n)) A.set(n, []);
  const art = articulation(A);
  const critical = art.points.map((id) => {
    const d = topo.devices[id];
    const cut = new Set(nodes.filter((n) => n !== id));
    const adj2 = adjOf(edges.filter((e) => e.a !== id && e.b !== id));
    for (const n of cut) if (!adj2.has(n)) adj2.set(n, []);
    const comps = components(adj2);
    return {
      device: id,
      kind: d.kind,
      wouldSplitInto: comps.length,
      isolated: comps
        .filter((c) => !c.includes(comps[0][0]))
        .flat()
        .slice(0, 12),
    };
  });
  const byId = new Map(topo.links.map((l) => [l.id, l]));
  const bridges = art.bridges.map(([x, y]) => {
    const l = topo.links.find(
      (q) => q.up && ((q.a.dev === x && q.b.dev === y) || (q.a.dev === y && q.b.dev === x)),
    );
    return { link: l?.id ?? null, between: [x, y] };
  });
  void byId;
  const redundantPairs =
    topo.links.length >= nodes.length
      ? "at least one cycle exists"
      : "the topology is a tree: every link is a single point of failure";
  return {
    singlePointsOfFailure: critical,
    criticalLinks: bridges,
    components: components(adjOf(edges.length ? edges : [], false)).length,
    summary:
      critical.length || bridges.length
        ? `${critical.length} device(s) and ${bridges.length} link(s) are single points of failure (${redundantPairs})`
        : "No single device or link failure can split the network",
  };
};

const components = (A) => {
  const seen = new Set();
  const out = [];
  for (const s of A.keys()) {
    if (seen.has(s)) continue;
    const comp = [];
    const st = [s];
    seen.add(s);
    while (st.length) {
      const u = st.pop();
      comp.push(u);
      for (const { to } of A.get(u))
        if (!seen.has(to)) {
          seen.add(to);
          st.push(to);
        }
    }
    out.push(comp);
  }
  return out;
};

export const failureImpact = (topo, rt, { link = null, device = null } = {}) => {
  need(link || device, "Give a link id or a device id to fail");
  const before = reachabilityMatrix(topo, rt);
  const broken = clone(topo);
  if (link) {
    const l = broken.links.find((x) => x.id === link);
    need(l, `Unknown link ${link}`);
    l.up = false;
  }
  if (device) {
    const d = broken.devices[device];
    need(d, `Unknown device ${device}`);
    for (const i of Object.values(d.interfaces)) i.shutdown = true;
  }
  const after = reachabilityMatrix(broken, rt, {
    devices: before.hosts.filter((h) => h !== device),
  });
  const lost = [];
  const gained = [];
  for (const a of before.hosts)
    for (const b of before.hosts) {
      if (a === b || !after.cells[a] || !after.cells[a][b]) continue;
      if (before.cells[a][b] === "ok" && after.cells[a][b] !== "ok") lost.push([a, b]);
      if (before.cells[a][b] !== "ok" && after.cells[a][b] === "ok") gained.push([a, b]);
    }
  const nb = new Network(clone(topo), clone(rt || newRuntime()), {});
  const na = new Network(broken, clone(rt || newRuntime()), {});
  const routeChanges = [];
  for (const d of Object.values(topo.devices)) {
    if (!participatesInRouting(d)) continue;
    const ra = new Map(
      nb
        .rib(d.id)
        .all()
        .filter((r) => r.code !== "L")
        .map((r) => [`${r.net}/${r.len}`, r]),
    );
    const rb = new Map(
      na
        .rib(d.id)
        .all()
        .filter((r) => r.code !== "L")
        .map((r) => [`${r.net}/${r.len}`, r]),
    );
    for (const [k, r] of ra) {
      const x = rb.get(k);
      if (!x)
        routeChanges.push({
          device: d.id,
          prefix: cidrText(r.net, r.len),
          change: "lost",
          was: `${r.code} [${r.ad}/${r.metric}]`,
        });
      else if (
        x.metric !== r.metric ||
        x.hops.map((h) => h.ifc).join() !== r.hops.map((h) => h.ifc).join()
      )
        routeChanges.push({
          device: d.id,
          prefix: cidrText(r.net, r.len),
          change: "rerouted",
          was: `${r.code} [${r.ad}/${r.metric}] via ${r.hops.map((h) => h.ifc).join(",")}`,
          now: `${x.code} [${x.ad}/${x.metric}] via ${x.hops.map((h) => h.ifc).join(",")}`,
        });
    }
  }
  const timers = [];
  if (Object.values(topo.devices).some((d) => d.ospf))
    timers.push(
      "OSPF notices a dead neighbour after the dead interval (40 s by default) unless the interface goes down, which is detected at once",
    );
  if (Object.values(topo.devices).some((d) => d.rip))
    timers.push(
      "RIP times out a route after 180 s and flushes it after 240 s unless a triggered update arrives",
    );
  return {
    failed: link ? { link } : { device },
    pairsBefore: before.reachablePairs,
    pairsAfter: after.reachablePairs,
    pairsTotal: before.totalPairs,
    lost: lost.map(([a, b]) => `${a} -> ${b}`),
    gained: gained.map(([a, b]) => `${a} -> ${b}`),
    routeChanges: routeChanges.slice(0, 200),
    convergenceNotes: timers,
    verdict: lost.length
      ? `${lost.length} host pair(s) lose connectivity`
      : routeChanges.length
        ? "Connectivity survives, traffic is rerouted"
        : "No visible effect",
  };
};

// ---------------------------------------------------------------- configuration lint

export const lintTopology = (topo) => {
  const out = [];
  const add = (severity, device, code, message, fix) =>
    out.push({ severity, device, code, message, fix });
  const idx = linkIndex(topo);
  for (const d of Object.values(topo.devices)) {
    if (isHost(d)) continue;
    if (!d.enableSecret)
      add(
        "warn",
        d.id,
        "no-enable-secret",
        "No privileged-mode password is set",
        "enable secret <password>",
      );
    if (!d.banner)
      add(
        "info",
        d.id,
        "no-banner",
        "No login banner (legal warning) is configured",
        "banner motd ^Authorised use only^",
      );
    for (const i of Object.values(d.interfaces)) {
      const ref = `${d.id} ${i.name}`;
      const cabled = idx.has(`${d.id}|${i.name}`);
      if (cabled && i.shutdown)
        add(
          "warn",
          d.id,
          "cabled-but-shutdown",
          `${ref} is cabled but administratively down`,
          "no shutdown",
        );
      if (
        !cabled &&
        !i.shutdown &&
        i.ip !== null &&
        !/^(Loopback|Vlan)/.test(i.name) &&
        !i.name.includes(".")
      )
        add("info", d.id, "uncabled-with-ip", `${ref} has an address but no cable`);
      if (cabled && !i.description && !isHost(d))
        add(
          "info",
          d.id,
          "no-description",
          `${ref} has no description`,
          "description <what is connected>",
        );
      if (isSwitch(d) && i.mode === "access" && cabled && !i.portfast && !/^Vlan/.test(i.name)) {
        const peer = topo.devices[idx.get(`${d.id}|${i.name}`).peer.dev];
        if (isHost(peer))
          add(
            "info",
            d.id,
            "no-portfast",
            `${ref} faces a host without PortFast: it waits for spanning tree to converge on every link-up`,
            "spanning-tree portfast",
          );
        if (isHost(peer) && !i.portSecurity.enabled)
          add(
            "info",
            d.id,
            "no-port-security",
            `${ref} faces a host without port security`,
            "switchport port-security",
          );
      }
      if (i.mode === "trunk" && i.nativeVlan === 1)
        add(
          "info",
          d.id,
          "native-vlan-1",
          `${ref} uses VLAN 1 as native VLAN on a trunk (VLAN hopping risk)`,
          "switchport trunk native vlan <unused vlan>",
        );
      if (i.mode === "trunk" && i.trunkAllowed === null)
        add(
          "info",
          d.id,
          "trunk-allows-all",
          `${ref} allows every VLAN on the trunk`,
          "switchport trunk allowed vlan <list>",
        );
      for (const name of [i.aclIn, i.aclOut])
        if (name && !d.acls[name])
          add(
            "error",
            d.id,
            "acl-undefined",
            `${ref} applies ACL ${name}, which does not exist (traffic is permitted)`,
            "define the ACL",
          );
      if (i.natRole && !d.nat.rules.length)
        add(
          "warn",
          d.id,
          "nat-role-no-rule",
          `${ref} is marked "ip nat ${i.natRole}" but the device has no NAT rule`,
        );
      if (i.mtu !== 1500)
        add(
          "info",
          d.id,
          "custom-mtu",
          `${ref} uses MTU ${i.mtu}: the far end must match or OSPF and large packets break`,
        );
    }
    for (const [name, acl] of Object.entries(d.acls)) {
      const used =
        Object.values(d.interfaces).some((i) => i.aclIn === name || i.aclOut === name) ||
        d.nat.rules.some((r) => r.acl === name);
      if (!used) add("info", d.id, "acl-unused", `ACL ${name} is defined but never applied`);
      const last = [...acl.rules].reverse().find((r) => r.remark === undefined);
      if (
        acl.type === "extended" &&
        last &&
        last.action === "permit" &&
        last.proto === "ip" &&
        last.src.wild === 0xffffffff &&
        last.dst.wild === 0xffffffff
      )
        add(
          "warn",
          d.id,
          "acl-permit-any",
          `ACL ${name} ends with "permit ip any any": check that this is intended`,
        );
    }
    if (d.ospf) {
      for (const i of Object.values(d.interfaces)) {
        if (i.ip === null || !idx.has(`${d.id}|${i.name}`)) continue;
        const peer = topo.devices[idx.get(`${d.id}|${i.name}`).peer.dev];
        const covered = d.ospf.networks.some((n) => ((i.ip ^ n.base) & ~n.wild) >>> 0 === 0);
        if (covered && isHost(peer) && !d.ospf.passive.includes(i.name))
          add(
            "warn",
            d.id,
            "ospf-no-passive",
            `${d.id} ${i.name} faces a host LAN but is not passive: OSPF hellos leak to users`,
            `passive-interface ${i.name}`,
          );
      }
      if (!d.ospf.routerId)
        add(
          "info",
          d.id,
          "ospf-no-router-id",
          "OSPF router-id is not set explicitly: it can change when interfaces change",
          "router-id <a.b.c.d>",
        );
    }
    if (d.rip && d.rip.autoSummary)
      add(
        "warn",
        d.id,
        "rip-auto-summary",
        "RIP auto-summary is on: discontiguous networks will break",
        "no auto-summary",
      );
    if (isSwitch(d) && d.stp.enabled === false)
      add(
        "error",
        d.id,
        "stp-disabled",
        `Spanning tree is disabled on ${d.id}`,
        "spanning-tree vlan 1",
      );
    for (const [name, p] of Object.entries(d.dhcp.pools))
      if (p.router === undefined)
        add(
          "warn",
          d.id,
          "dhcp-no-gateway",
          `DHCP pool ${name} hands out no default gateway`,
          "default-router <ip>",
        );
  }
  const sev = { error: 0, warn: 1, info: 2 };
  out.sort((a, b) => sev[a.severity] - sev[b.severity] || a.device.localeCompare(b.device));
  return {
    findings: out,
    counts: {
      error: out.filter((f) => f.severity === "error").length,
      warn: out.filter((f) => f.severity === "warn").length,
      info: out.filter((f) => f.severity === "info").length,
    },
  };
};

// ---------------------------------------------------------------- configuration diff and push preview

export const configDiff = (topoA, topoB) => {
  const ids = new Set([...Object.keys(topoA.devices), ...Object.keys(topoB.devices)]);
  const out = [];
  for (const id of [...ids].sort()) {
    const a = topoA.devices[id] ? renderConfig(topoA.devices[id]) : "";
    const b = topoB.devices[id] ? renderConfig(topoB.devices[id]) : "";
    if (a === b) continue;
    out.push({
      device: id,
      status: !topoA.devices[id] ? "added" : !topoB.devices[id] ? "removed" : "changed",
      patch: unified(a.split("\n"), b.split("\n"), 2, `${id}@a`, `${id}@b`),
    });
  }
  const links = (t) =>
    new Set(
      t.links.map((l) => `${l.a.dev}:${l.a.ifc}~${l.b.dev}:${l.b.ifc}~${l.up ? "up" : "down"}`),
    );
  const la = links(topoA);
  const lb = links(topoB);
  return {
    devices: out,
    linksAdded: [...lb].filter((x) => !la.has(x)),
    linksRemoved: [...la].filter((x) => !lb.has(x)),
  };
};

// What would pasting `desired` onto the device change, and is any of it dangerous?
export const pushPreview = (device, desiredText, { removeExtra = false } = {}) => {
  const running = parseConfig(renderConfig(device));
  const desired = parseConfig(desiredText);
  const plan = diffConfig(running, desired, { removeExtra });
  return {
    commands: plan.commands,
    additions: plan.additions,
    removals: plan.removals,
    replacements: plan.replacements,
    warnings: lintCommands(plan.commands),
  };
};

// ---------------------------------------------------------------- health report

export const healthReport = (topo, rt) => {
  const net = new Network(clone(topo), clone(rt || newRuntime()), {});
  const validation = validateTopology(topo);
  const lint = lintTopology(topo);
  const loops = findForwardingLoops(net.topo, net.stp);
  const control = net.control;
  const issues = [];
  for (const e of validation.errors)
    issues.push({ severity: "error", source: "topology", message: e.message });
  for (const w of validation.warnings)
    issues.push({ severity: "warn", source: "topology", message: w.message });
  for (const l of loops)
    issues.push({
      severity: "error",
      source: "stp",
      message: `Forwarding loop in VLAN ${l.vlan} between ${l.between.join(" and ")}: broadcast storm risk`,
    });
  for (const dgn of control.diagnostics)
    issues.push({
      severity: dgn.severity === "error" ? "error" : "warn",
      source: dgn.proto,
      message: dgn.message,
    });
  for (const f of lint.findings.filter((x) => x.severity !== "info"))
    issues.push({ severity: f.severity, source: "lint", message: `${f.device}: ${f.message}` });
  const down = topo.links.filter((l) => !l.up).length;
  if (down) issues.push({ severity: "warn", source: "links", message: `${down} link(s) are down` });
  const score = Math.max(
    0,
    100 -
      issues.filter((i) => i.severity === "error").length * 15 -
      issues.filter((i) => i.severity === "warn").length * 5,
  );
  return {
    score,
    grade: score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : "D",
    issues,
    stats: {
      devices: Object.keys(topo.devices).length,
      links: topo.links.length,
      subnets: subnetsOf(topo).length,
      ospfAdjacencies: Object.values(control.ospf.neighbors).reduce((s, l) => s + l.length, 0) / 2,
      ripRounds: control.rip.rounds,
    },
    stpRoots: Object.fromEntries(
      Object.entries(net.stp.vlans).map(([v, i]) => [v, i.domains.map((d) => d.root)]),
    ),
  };
};
