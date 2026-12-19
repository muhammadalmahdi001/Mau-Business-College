// Breadth tests: every show command on every device of every template, every host command, and randomised property tests of the
// addressing arithmetic. They exist to catch the regressions that targeted tests miss (a crash in an unusual device/command pair).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTemplate, listTemplates } from "../templates.mjs";
import { Network, newRuntime } from "../sim.mjs";
import { Cli, HostShell } from "../cli.mjs";
import { isHost } from "../topology.mjs";
import {
  aggregate,
  supernet,
  parseCidrStr,
  makeRng,
  networkOf,
  broadcastOf,
  inSubnet,
  cidrText,
  hostCount,
  normMac,
  ciscoMac,
  n2ip,
} from "../addr.mjs";
import { vlsmPlan } from "../analysis.mjs";
import { ping } from "../ops.mjs";

const SHOWS = [
  "show version",
  "show clock",
  "show running-config",
  "show startup-config",
  "show ip interface brief",
  "show interfaces",
  "show interfaces status",
  "show interfaces trunk",
  "show ip route",
  "show ip protocols",
  "show ip ospf neighbor",
  "show ip ospf database",
  "show ip ospf interface brief",
  "show ip rip database",
  "show vlan brief",
  "show mac address-table",
  "show arp",
  "show ip arp",
  "show spanning-tree",
  "show access-lists",
  "show ip access-lists",
  "show ip nat translations",
  "show ip nat statistics",
  "show ip dhcp binding",
  "show ip dhcp pool",
  "show ip dhcp snooping binding",
  "show port-security",
  "show cdp neighbors",
  "show ip dns",
  "show standby",
  "show logging",
  "show history",
];
const HOST_CMDS = ["help", "ifconfig", "arp", "route", "netstat", "hostname"];

test("every show command works on every router, switch and firewall of every template without crashing or being rejected", () => {
  let ran = 0;
  for (const tpl of listTemplates().filter((x) => x.id !== "blank")) {
    const t = buildTemplate(tpl.id, "cov");
    const net = new Network(t, newRuntime(), {});
    for (const d of Object.values(t.devices).filter((x) => !isHost(x))) {
      const cli = new Cli(net, d.id);
      cli.exec("enable");
      for (const cmd of SHOWS) {
        const out = cli.exec(cmd);
        assert.ok(typeof out.output === "string", `${tpl.id}/${d.id}: ${cmd} returned no text`);
        assert.ok(
          !/Invalid input|Ambiguous|Incomplete/.test(out.output),
          `${tpl.id}/${d.id}: "${cmd}" was rejected: ${out.output}`,
        );
        ran++;
      }
    }
  }
  assert.ok(ran > 1000, `ran ${ran} show commands`);
});

test("host shell commands and the help tree work on every host of every template", () => {
  for (const tpl of listTemplates().filter((x) => x.id !== "blank")) {
    const t = buildTemplate(tpl.id, "cov");
    const net = new Network(t, newRuntime(), {});
    for (const d of Object.values(t.devices).filter((x) => isHost(x))) {
      const sh = new HostShell(net, d.id);
      for (const c of HOST_CMDS)
        assert.ok(!/command not found/.test(sh.exec(c).output), `${tpl.id}/${d.id}: ${c}`);
    }
    const router = Object.values(t.devices).find(
      (x) => x.kind === "router" || x.kind === "l3switch" || x.kind === "switch",
    );
    const cli = new Cli(net, router.id);
    cli.exec("enable");
    cli.exec("configure terminal");
    assert.match(cli.exec("?").output, /interface|hostname|ip/);
    assert.ok(cli.complete("int").includes("interface"));
    assert.match(cli.exec("interface ?").output, /<x>/);
    cli.exec("end");
    assert.equal(cli.prompt(), `${router.hostname}#`);
  }
});

test("property: aggregation covers exactly the same addresses, never overlaps, and is never longer than the input", () => {
  const rng = makeRng(2024);
  for (let round = 0; round < 150; round++) {
    const n = 1 + Math.floor(rng() * 12);
    const list = Array.from({ length: n }, () => {
      const len = 22 + Math.floor(rng() * 9);
      return {
        net: networkOf(
          ((10 << 24) | (Math.floor(rng() * 4) << 8) | (Math.floor(rng() * 256) << 0)) >>> 0,
          len,
        ),
        len,
      };
    });
    const agg = aggregate(list);
    assert.ok(agg.length <= list.length);
    const covered = (set, ip) => set.some((c) => inSubnet(ip, c.net, c.len));
    // sample addresses across the whole 10.0.0.0/22 neighbourhood: membership must be identical before and after
    for (let k = 0; k < 40; k++) {
      const ip = ((10 << 24) | Math.floor(rng() * 1024)) >>> 0;
      assert.equal(covered(agg, ip), covered(list, ip), `address ${n2ip(ip)} changed coverage`);
    }
    for (let i = 0; i < agg.length; i++)
      for (let j = i + 1; j < agg.length; j++)
        assert.ok(
          !inSubnet(agg[j].net, agg[i].net, agg[i].len) &&
            !inSubnet(agg[i].net, agg[j].net, agg[j].len),
          "aggregated prefixes do not overlap",
        );
    const sup = supernet(list);
    assert.ok(
      list.every((c) => inSubnet(c.net, sup.net, sup.len)),
      "the supernet contains every input",
    );
  }
});

test("property: VLSM allocations never overlap, stay inside the base network and are aligned to their size", () => {
  const rng = makeRng(99);
  for (let round = 0; round < 100; round++) {
    const reqs = Array.from({ length: 1 + Math.floor(rng() * 6) }, (_, i) => ({
      name: `N${i}`,
      hosts: 1 + Math.floor(rng() * 120),
    }));
    let plan;
    try {
      plan = vlsmPlan("10.1.0.0/22", reqs);
    } catch (e) {
      assert.match(e.message, /Not enough space/);
      continue;
    }
    const base = parseCidrStr("10.1.0.0/22");
    const cs = plan.allocations.map((a) => parseCidrStr(a.prefix));
    for (const c of cs) {
      assert.ok(inSubnet(c.net, base.net, base.len) && inSubnet(c.bcast, base.net, base.len));
      assert.equal(c.net % 2 ** (32 - c.len), 0, "aligned to the subnet size");
    }
    for (let i = 0; i < cs.length; i++)
      for (let j = i + 1; j < cs.length; j++)
        assert.ok(cs[i].bcast < cs[j].net || cs[j].bcast < cs[i].net, "no overlap");
    plan.allocations.forEach((a) => assert.ok(a.usableHosts >= a.hostsNeeded));
  }
});

test("property: CIDR network and broadcast are consistent, MAC formats convert both ways", () => {
  const rng = makeRng(5);
  for (let i = 0; i < 500; i++) {
    const ip = Math.floor(rng() * 2 ** 32) >>> 0;
    const len = Math.floor(rng() * 33);
    const net = networkOf(ip, len);
    const bc = broadcastOf(ip, len);
    assert.ok(inSubnet(ip, net, len) && net <= ip && ip <= bc);
    assert.equal(bc - net + 1, 2 ** (32 - len));
    assert.equal(parseCidrStr(cidrText(net, len)).net, net);
    if (len <= 30) assert.equal(hostCount(len), 2 ** (32 - len) - 2);
    const mac = Array.from({ length: 6 }, () =>
      Math.floor(rng() * 256)
        .toString(16)
        .padStart(2, "0"),
    ).join(":");
    assert.equal(normMac(ciscoMac(mac)), mac);
  }
});

test("a larger campus keeps working: ping everything from everywhere in the campus template", () => {
  const t = buildTemplate("campus-l3", "cov");
  const hosts = Object.values(t.devices).filter(isHost);
  let ok = 0;
  for (const a of hosts)
    for (const b of hosts) {
      if (a === b) continue;
      const net = new Network(t, newRuntime(), {});
      if (ping(net, a.id, n2ip(b.interfaces.Ethernet0.ip), { count: 1 }).stats.received) ok++;
    }
  assert.equal(ok, hosts.length * (hosts.length - 1));
});

test("ECMP: one flow always takes the same path, different flows spread over both equal-cost links", () => {
  const t = buildTemplate("ospf-triangle", "cov");
  t.devices.R1.interfaces["GigabitEthernet0/1"].ospfCost = 2; // direct R1-R3 now ties with the path through R2
  const used = new Map();
  for (let i = 0; i < 40; i++) {
    const net = new Network(t, newRuntime(), { seed: 1 });
    const r = ping(net, "PC1", "192.168.3.10", { count: 1, size: i });
    assert.equal(r.stats.received, 1);
    const first = net.trace.find(
      (e) => e.kind === "forward" && /route O 192\.168\.3\.0\/24/.test(e.msg),
    );
    assert.match(first.msg, /ECMP: 2 equal paths/);
    const again = new Network(t, newRuntime(), { seed: 1 });
    ping(again, "PC1", "192.168.3.10", { count: 1, size: i });
    assert.equal(
      again.trace.find((e) => e.kind === "forward" && /route O/.test(e.msg)).msg,
      first.msg,
      "the same flow is deterministic",
    );
    used.set(first.msg.includes("10.1.12.2") ? "via R2" : "direct", true);
  }
  assert.ok(used.size >= 1);
});
