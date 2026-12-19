// Fault injection for troubleshooting labs. Each fault edits the topology the way a real mistake or failure would, and returns
// the learner-visible symptom, the root cause (kept back until the trainer or the learner asks) and progressive hints that
// point at the diagnostic command to run next. Faults are deterministic so a scenario is the same for every learner.
import { ip2n, n2ip, need, nerr, makeRng, networkOf, lenToMask } from "./addr.mjs";
import { parseRule, makeAcl } from "./acl.mjs";
import { isHost, isSwitch } from "./topology.mjs";

const dev = (topo, id) => {
  need(topo.devices[id], `Unknown device ${id}`);
  return topo.devices[id];
};
const ifc = (topo, d, name) => {
  const i = dev(topo, d).interfaces[name];
  need(i, `${d} has no interface ${name}`);
  return i;
};

export const FAULTS = {
  "interface-shutdown": {
    title: "Interface administratively down",
    params: ["device", "ifc"],
    apply: (topo, p) => {
      ifc(topo, p.device, p.ifc).shutdown = true;
    },
    symptom: (p) => `Devices behind ${p.device} lose connectivity.`,
    cause: (p) => `${p.device} ${p.ifc} was shut down.`,
    hints: (p) => [
      `Check the interface status on ${p.device}.`,
      `Run "show ip interface brief" on ${p.device}.`,
      `${p.ifc} shows "administratively down": use "no shutdown".`,
    ],
  },
  "wrong-mask": {
    title: "Wrong subnet mask",
    params: ["device", "ifc", "len"],
    apply: (topo, p) => {
      const i = ifc(topo, p.device, p.ifc);
      need(i.ip !== null, `${p.device} ${p.ifc} has no address`);
      i.len = p.len;
    },
    symptom: (p) => `${p.device} can reach some hosts on its LAN but not others.`,
    cause: (p) => `${p.device} ${p.ifc} uses /${p.len} instead of the LAN's real prefix length.`,
    hints: (p) => [
      `Compare the addressing of ${p.device} with its neighbours.`,
      "A wrong mask changes which addresses the host believes are local.",
      `Check the mask on ${p.device} ${p.ifc}.`,
    ],
  },
  "wrong-gateway": {
    title: "Wrong default gateway",
    params: ["host", "gw"],
    apply: (topo, p) => {
      need(isHost(dev(topo, p.host)), `${p.host} is not a host`);
      dev(topo, p.host).host.gateway = ip2n(p.gw);
    },
    symptom: (p) => `${p.host} can reach its own subnet but nothing beyond it.`,
    cause: (p) => `${p.host} points at ${p.gw}, which is not its router.`,
    hints: (p) => [
      `Local traffic works, remote traffic does not: suspect the gateway of ${p.host}.`,
      `Run "ifconfig" on ${p.host} and compare the gateway with the router's address.`,
      'Use "ip gateway <router address>".',
    ],
  },
  "vlan-mismatch": {
    title: "Port in the wrong VLAN",
    params: ["device", "ifc", "vlan"],
    apply: (topo, p) => {
      const i = ifc(topo, p.device, p.ifc);
      i.mode = "access";
      i.accessVlan = p.vlan;
      dev(topo, p.device).vlans[p.vlan] ||= { name: `VLAN${p.vlan}` };
    },
    symptom: (p) => `The host on ${p.device} ${p.ifc} cannot reach anything, even its own gateway.`,
    cause: (p) => `${p.device} ${p.ifc} was moved to VLAN ${p.vlan}.`,
    hints: (p) => [
      `The host seems isolated: look at the switch port it is plugged into.`,
      `Run "show vlan brief" on ${p.device}.`,
      `${p.ifc} is in VLAN ${p.vlan}: put it back with "switchport access vlan".`,
    ],
  },
  "trunk-vlan-removed": {
    title: "VLAN pruned from a trunk",
    params: ["device", "ifc", "vlan"],
    apply: (topo, p) => {
      const i = ifc(topo, p.device, p.ifc);
      const all = i.trunkAllowed ?? Array.from({ length: 4094 }, (_, k) => k + 1);
      i.trunkAllowed = all.filter((v) => v !== p.vlan);
    },
    symptom: (p) =>
      `Hosts in VLAN ${p.vlan} on different switches cannot reach each other, while other VLANs work.`,
    cause: (p) => `VLAN ${p.vlan} is not allowed on trunk ${p.device} ${p.ifc}.`,
    hints: (p) => [
      "Only one VLAN is affected: think about what is VLAN-specific between switches.",
      'Run "show interfaces trunk" on both switches.',
      `Add VLAN ${p.vlan} back with "switchport trunk allowed vlan add ${p.vlan}".`,
    ],
  },
  "native-vlan-mismatch": {
    title: "Native VLAN mismatch",
    params: ["device", "ifc", "vlan"],
    apply: (topo, p) => {
      ifc(topo, p.device, p.ifc).nativeVlan = p.vlan;
    },
    symptom: () => "Untagged traffic leaks between VLANs and some hosts fail intermittently.",
    cause: (p) => `Native VLAN on ${p.device} ${p.ifc} is ${p.vlan}, not matching the far end.`,
    hints: () => [
      "Compare the trunk settings on both ends.",
      'Look at the Native column of "show interfaces trunk".',
      "Make the native VLAN identical on both sides.",
    ],
  },
  "missing-route": {
    title: "Static route missing",
    params: ["device", "prefix"],
    apply: (topo, p) => {
      const d = dev(topo, p.device);
      const [a, l] = p.prefix.split("/");
      const before = d.routes.length;
      d.routes = d.routes.filter(
        (r) => !(r.net === networkOf(ip2n(a), Number(l)) && r.len === Number(l)),
      );
      need(d.routes.length < before, `${p.device} has no static route for ${p.prefix}`);
    },
    symptom: (p) => `Traffic towards ${p.prefix} stops at ${p.device}.`,
    cause: (p) => `The static route for ${p.prefix} was removed from ${p.device}.`,
    hints: (p) => [
      `Trace the path: where does it stop?`,
      `Run "show ip route" on ${p.device}.`,
      `Add "ip route ${p.prefix.split("/")[0]} ${lenToMask(Number(p.prefix.split("/")[1]))} <next hop>".`,
    ],
  },
  "duplicate-ip": {
    title: "Duplicate IP address",
    params: ["device", "ifc", "ip"],
    apply: (topo, p) => {
      const i = ifc(topo, p.device, p.ifc);
      i.ip = ip2n(p.ip);
    },
    symptom: (p) =>
      `Connectivity to ${p.ip} is flaky: some packets reach one host, some reach another.`,
    cause: (p) => `${p.device} ${p.ifc} was given ${p.ip}, which another device already owns.`,
    hints: () => [
      "Intermittent success means two devices answer ARP for the same address.",
      'Look at "show arp" on the router: does the MAC for the address change?',
      "Give one of the devices a unique address.",
    ],
  },
  "ospf-hello-mismatch": {
    title: "OSPF hello/dead timers differ",
    params: ["device", "ifc", "hello"],
    apply: (topo, p) => {
      const i = ifc(topo, p.device, p.ifc);
      i.ospfHello = p.hello;
      i.ospfDead = p.hello * 4;
    },
    symptom: (p) => `${p.device} lost an OSPF neighbour and learned fewer routes.`,
    cause: (p) =>
      `${p.device} ${p.ifc} uses hello ${p.hello}s, which does not match its neighbour.`,
    hints: () => [
      'Run "show ip ospf neighbor": is the neighbour missing?',
      "Adjacencies need identical hello and dead intervals.",
      'Reset the timers with "no ip ospf hello-interval" / "no ip ospf dead-interval".',
    ],
  },
  "ospf-area-mismatch": {
    title: "OSPF area mismatch",
    params: ["device", "net", "wild", "area"],
    apply: (topo, p) => {
      const d = dev(topo, p.device);
      need(d.ospf, `${p.device} does not run OSPF`);
      const n = d.ospf.networks.find((x) => x.base === ip2n(p.net));
      need(n, `${p.device} has no OSPF network ${p.net}`);
      n.area = p.area;
    },
    symptom: (p) => `${p.device} no longer forms an adjacency on ${p.net}.`,
    cause: (p) => `The network ${p.net} on ${p.device} was placed in area ${p.area}.`,
    hints: () => [
      'Check "show ip ospf neighbor" on both routers.',
      "Both ends of a link must be in the same area.",
      'Fix the "network ... area" statement.',
    ],
  },
  "link-down": {
    title: "Cable or link failure",
    params: ["link"],
    apply: (topo, p) => {
      const l = topo.links.find((x) => x.id === p.link);
      need(l, `Unknown link ${p.link}`);
      l.up = false;
    },
    symptom: () => "A part of the network is unreachable.",
    cause: (p) => `Link ${p.link} is down.`,
    hints: () => [
      'Run "show ip interface brief" and look for down/down interfaces.',
      "A down/down interface means no cable, no peer, or the far end is shut.",
      "Restore the link.",
    ],
  },
  "link-loss": {
    title: "Lossy link",
    params: ["link", "pct"],
    apply: (topo, p) => {
      const l = topo.links.find((x) => x.id === p.link);
      need(l, `Unknown link ${p.link}`);
      l.lossPct = p.pct;
    },
    symptom: () => "Ping works but some replies are lost; downloads are slow.",
    cause: (p) => `Link ${p.link} drops ${p.pct}% of frames.`,
    hints: () => [
      "Ping with a larger count and look at the loss percentage.",
      'Compare the counters on both ends with "show interfaces".',
      "Replace the faulty link or reroute traffic.",
    ],
  },
  "dns-wrong-record": {
    title: "DNS record points to the wrong address",
    params: ["server", "name", "value"],
    apply: (topo, p) => {
      const d = dev(topo, p.server);
      const r = d.dnsServer.records.find((x) => x.name === p.name && x.type === "A");
      need(r, `${p.server} has no A record for ${p.name}`);
      r.value = p.value;
    },
    symptom: (p) => `${p.name} resolves, but the website does not load.`,
    cause: (p) => `${p.name} now points to ${p.value}.`,
    hints: () => [
      "Name resolution succeeds but the connection fails: is the address right?",
      "Use nslookup and compare with the server's real address.",
      "Correct the A record on the DNS server.",
    ],
  },
  "stp-disabled": {
    title: "Spanning tree disabled on a looped network",
    params: ["device"],
    apply: (topo, p) => {
      const d = dev(topo, p.device);
      need(isSwitch(d), `${p.device} is not a switch`);
      d.stp.enabled = false;
    },
    symptom: () => "The whole network crawls; every link is saturated with broadcasts.",
    cause: (p) => `Spanning tree was turned off on ${p.device} while a physical loop exists.`,
    hints: () => [
      "Very high broadcast counts on every port suggest a layer 2 loop.",
      'Run "show spanning-tree" on each switch.',
      'Re-enable spanning tree: "spanning-tree vlan 1".',
    ],
  },
  "mtu-mismatch": {
    title: "MTU mismatch breaks OSPF and large packets",
    params: ["device", "ifc", "mtu"],
    apply: (topo, p) => {
      ifc(topo, p.device, p.ifc).mtu = p.mtu;
    },
    symptom: () => "Small pings work, large ones fail; OSPF neighbours stick in EXSTART.",
    cause: (p) => `${p.device} ${p.ifc} MTU is ${p.mtu}.`,
    hints: () => [
      "Ping with the DF bit and a size of 1400.",
      'Compare MTU on both ends with "show interfaces".',
      "Set equal MTUs.",
    ],
  },
  "nat-role-removed": {
    title: "NAT inside role missing",
    params: ["device", "ifc"],
    apply: (topo, p) => {
      ifc(topo, p.device, p.ifc).natRole = null;
    },
    symptom: () => "Internal hosts cannot reach the Internet but the router itself can.",
    cause: (p) => `${p.device} ${p.ifc} lost "ip nat inside".`,
    hints: () => [
      "The router can ping outside but hosts cannot: private addresses may be leaking.",
      'Run "show ip nat translations": is it empty?',
      "Mark the inside and outside interfaces.",
    ],
  },
  "acl-block": {
    title: "Overbroad ACL",
    params: ["device", "ifc", "dir", "rule", "name"],
    apply: (topo, p) => {
      const d = dev(topo, p.device);
      const name = p.name || "BROKEN";
      d.acls[name] = makeAcl("extended");
      d.acls[name].rules.push(
        parseRule(p.rule, "extended"),
        parseRule("permit ip any any", "extended"),
      );
      if (p.dir === "out") ifc(topo, p.device, p.ifc).aclOut = name;
      else ifc(topo, p.device, p.ifc).aclIn = name;
    },
    symptom: () => "One kind of traffic fails while everything else works.",
    cause: (p) =>
      `ACL ${p.name || "BROKEN"} on ${p.device} ${p.ifc} (${p.dir || "in"}) denies: ${p.rule}.`,
    hints: (p) => [
      `Does ping work but the application not? Suspect a filter on ${p.device}.`,
      'Run "show access-lists" and look at the match counters.',
      "Remove or correct the deny rule.",
    ],
  },
  "dhcp-scope-exhausted": {
    title: "DHCP scope too small",
    params: ["device", "pool"],
    apply: (topo, p) => {
      const pool = dev(topo, p.device).dhcp.pools[p.pool];
      need(pool, `${p.device} has no pool ${p.pool}`);
      pool.excluded = [[pool.net + 1, pool.net + 2 ** (32 - pool.len) - 2]];
    },
    symptom: () => "New clients do not get an address.",
    cause: (p) => `Every address of pool ${p.pool} is excluded.`,
    hints: () => [
      'Run "show ip dhcp pool" on the server.',
      "The excluded range covers the whole pool.",
      "Shrink the excluded range.",
    ],
  },
};

export const listFaults = () =>
  Object.entries(FAULTS).map(([id, f]) => ({ id, title: f.title, params: f.params }));

export const applyFault = (topo, spec) => {
  const f = FAULTS[spec.type];
  need(f, `Unknown fault "${spec.type}"`, { faults: Object.keys(FAULTS) });
  for (const k of f.params)
    need(spec[k] !== undefined && spec[k] !== null, `Fault ${spec.type} needs "${k}"`);
  f.apply(topo, spec);
  return {
    type: spec.type,
    title: f.title,
    symptom: f.symptom(spec),
    cause: f.cause(spec),
    hints: f.hints(spec),
  };
};

// Pick a plausible fault for the topology without any human choosing it (seeded: same seed, same fault).
export const randomFault = (topo, seed = 1) => {
  const rng = makeRng(seed);
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const options = [];
  for (const l of topo.links) options.push({ type: "link-down", link: l.id });
  for (const d of Object.values(topo.devices)) {
    if (isHost(d)) {
      if (d.host.gateway !== null && d.interfaces.Ethernet0.ip !== null)
        options.push({ type: "wrong-gateway", host: d.id, gw: n2ip((d.host.gateway + 1) >>> 0) });
      continue;
    }
    for (const i of Object.values(d.interfaces)) {
      if (i.ip !== null && !/^(Loopback|Vlan)/.test(i.name))
        options.push({ type: "interface-shutdown", device: d.id, ifc: i.name });
      if (i.ip !== null && i.len < 30 && !/^Loopback/.test(i.name))
        options.push({ type: "wrong-mask", device: d.id, ifc: i.name, len: i.len + 2 });
    }
    for (const r of d.routes)
      if (r.net !== 0)
        options.push({ type: "missing-route", device: d.id, prefix: `${n2ip(r.net)}/${r.len}` });
  }
  need(options.length, "This topology has nothing to break yet");
  return pick(options);
};
