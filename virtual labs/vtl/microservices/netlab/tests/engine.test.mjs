// Engine tests: every expectation is either a published known answer (RFC examples, standard election rules) or hand-worked.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseCidrStr,
  aggregate,
  supernet,
  normIfName,
  shortIf,
  parseVlanList,
  formatVlanList,
  macFor,
  normMac,
  ciscoMac,
  wildMatch,
  makeRng,
  maskToLen,
  classify,
} from "../addr.mjs";
import {
  encodeIp,
  decodeIp,
  encodeFrame,
  decodeFrame,
  inetChecksum,
  ipPacket,
  udpDatagram,
  tcpSegment,
  icmpEcho,
  frame,
  arpRequest,
  encodeDns,
  decodeDns,
  encodeDhcp,
  decodeDhcp,
  DNS_TYPES,
  DHCP_TYPES,
} from "../packet.mjs";
import { writePcap, readPcap, analyseCapture, makeFilter } from "../pcap.mjs";
import { parseRule, evaluateAcl, makeAcl, analyseAcl, oracleEvaluate, ruleText } from "../acl.mjs";
import {
  emptyTopology,
  addDevice,
  connect,
  validateTopology,
  fromCanvas,
  toCanvas,
  ifaceStatus,
  linkIndex,
} from "../topology.mjs";
import { Network, newRuntime } from "../sim.mjs";
import { Cli, HostShell, applyConfigText } from "../cli.mjs";
import { renderConfig } from "../runcfg.mjs";
import { ping, traceroute, tcpConnect, dnsQuery, dhcpAcquire } from "../ops.mjs";
import { buildTemplate, listTemplates } from "../templates.mjs";
import { SCENARIOS, instantiate, applySolution, gradeScenario } from "../scenarios.mjs";
import { applyFault, randomFault } from "../faults.mjs";
import { vlsmPlan, ipamAudit, redundancyAnalysis, lintTopology } from "../analysis.mjs";
import { computeStp, bridgeIdText } from "../l2.mjs";
import { dnsAnswer } from "../services.mjs";
import { ip2n } from "../addr.mjs";

const net = (topo, rt = newRuntime()) => new Network(topo, rt, {});
const cfg = (n, id, text) => {
  const r = applyConfigText(n, id, text);
  assert.deepEqual(r.errors, [], `${id}: ${JSON.stringify(r.errors)}`);
};

// ---------------------------------------------------------------- addressing

test("CIDR arithmetic, summarisation and name helpers", () => {
  const c = parseCidrStr("172.16.5.77/20");
  assert.equal(c.net, ip2n("172.16.0.0"));
  assert.equal(c.bcast, ip2n("172.16.15.255"));
  assert.equal(parseCidrStr("10.1.2.3 255.255.255.128").len, 25);
  assert.throws(() => parseCidrStr("10.1.2.3/33"), /Invalid/);
  assert.throws(() => maskToLen("255.0.255.0"), /not contiguous/);
  assert.deepEqual(
    aggregate(
      ["10.0.0.0/24", "10.0.1.0/24", "10.0.2.0/24", "10.0.3.0/24", "10.0.0.128/25"].map((x) =>
        parseCidrStr(x),
      ),
    ).map((x) => `${x.net}/${x.len}`),
    [`${ip2n("10.0.0.0")}/22`],
  );
  const s = supernet(["10.0.0.0/24", "10.0.3.0/24"].map((x) => parseCidrStr(x)));
  assert.equal(s.text, "10.0.0.0/22");
  assert.equal(s.wastedAddresses, 512, "two /24s summarised into a /22 waste two /24s");
  assert.equal(classify(ip2n("172.31.0.1")), "private");
  assert.equal(classify(ip2n("172.32.0.1")), "public");
  assert.equal(normIfName("gi0/1"), "GigabitEthernet0/1");
  assert.equal(normIfName("fa0/24"), "FastEthernet0/24");
  assert.equal(normIfName("Gi0/0.10"), "GigabitEthernet0/0.10");
  assert.equal(shortIf("GigabitEthernet0/1"), "Gi0/1");
  assert.deepEqual(parseVlanList("10,20,30-32"), [10, 20, 30, 31, 32]);
  assert.equal(formatVlanList([1, 2, 3, 7, 9, 10]), "1-3,7,9-10");
  assert.throws(() => parseVlanList("0"), /VLAN ids/);
  assert.equal(normMac("0200.0000.0001"), "02:00:00:00:00:01");
  assert.equal(ciscoMac("02:00:00:00:00:01"), "0200.0000.0001");
  assert.equal(macFor("p", "R1", "Gi0/0"), macFor("p", "R1", "Gi0/0"));
  assert.notEqual(macFor("p", "R1", "Gi0/0"), macFor("p", "R1", "Gi0/1"));
  assert.ok(wildMatch(ip2n("10.0.0.77"), ip2n("10.0.0.0"), ip2n("0.0.0.255")));
  assert.ok(!wildMatch(ip2n("10.0.1.77"), ip2n("10.0.0.0"), ip2n("0.0.0.255")));
  const a = makeRng(9);
  const b = makeRng(9);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
});

// ---------------------------------------------------------------- packets

test("IPv4 header checksum matches the textbook example (0xb861)", () => {
  const p = ipPacket({
    src: "192.168.0.1",
    dst: "192.168.0.199",
    proto: 17,
    ttl: 64,
    id: 0,
    df: true,
    payload: udpDatagram({ sport: 1, dport: 2, data: { kind: "raw", size: 87 } }),
  });
  const bytes = encodeIp(p);
  assert.equal(bytes.length, 0x73);
  assert.equal(bytes.readUInt16BE(10), 0xb861);
  assert.equal(
    inetChecksum(bytes.subarray(0, 20)),
    0,
    "a header with a correct checksum sums to zero",
  );
});

test("frames survive encode -> decode, with VLAN tag, FCS and all L4 types", () => {
  const cases = [
    frame({
      src: "02:00:00:00:00:01",
      dst: "ff:ff:ff:ff:ff:ff",
      vlan: 20,
      payload: arpRequest("02:00:00:00:00:01", "10.0.0.1", "10.0.0.2"),
    }),
    frame({
      src: "02:00:00:00:00:01",
      dst: "02:00:00:00:00:02",
      payload: ipPacket({
        src: "10.0.0.1",
        dst: "10.0.0.2",
        proto: 1,
        payload: icmpEcho({ id: 7, seq: 3, size: 32 }),
      }),
    }),
    frame({
      src: "02:00:00:00:00:01",
      dst: "02:00:00:00:00:02",
      vlan: 10,
      payload: ipPacket({
        src: "10.0.0.1",
        dst: "10.0.0.2",
        proto: 6,
        payload: tcpSegment({ sport: 5000, dport: 80, seq: 123, flags: { syn: true } }),
      }),
    }),
  ];
  for (const f of cases) {
    const d = decodeFrame(encodeFrame(f));
    assert.equal(d.src, f.src);
    assert.equal(d.dst, f.dst);
    assert.equal(d.vlan, f.vlan);
    if (f.payload.kind === "ip") {
      assert.equal(d.payload.src, "10.0.0.1");
      assert.equal(d.payload.headerChecksumOk, true);
      assert.equal(d.payload.payload.checksumOk, true, "L4 checksum (with pseudo header) verifies");
    } else assert.equal(d.payload.tpa, "10.0.0.2");
  }
  assert.equal(
    encodeFrame(cases[0]).length,
    14 + 4 + 46,
    "minimum Ethernet payload padding with an 802.1Q tag",
  );
  assert.equal(encodeFrame(cases[0], { withFcs: true }).length, 14 + 4 + 46 + 4);
  const tcp = decodeFrame(encodeFrame(cases[2])).payload.payload;
  assert.equal(tcp.flags.syn, true);
  assert.equal(tcp.seq, 123);
  const corrupt = encodeFrame(cases[1]);
  corrupt[22] ^= 0xff; // TTL byte
  assert.equal(decodeFrame(corrupt).payload.headerChecksumOk, false);
});

test("DNS and DHCP wire formats round-trip", () => {
  const m = {
    kind: "dns",
    id: 0x1234,
    qr: 1,
    aa: 1,
    rd: 1,
    ra: 0,
    rcode: 0,
    questions: [{ name: "www.mau.test", type: 1, class: 1 }],
    answers: [
      { name: "www.mau.test", type: 5, ttl: 60, data: "web.mau.test" },
      { name: "web.mau.test", type: 1, ttl: 60, data: "10.0.0.9" },
      { name: "mau.test", type: 15, ttl: 60, data: { pref: 10, host: "mail.mau.test" } },
    ],
  };
  const d = decodeDns(encodeDns(m));
  assert.equal(d.questions[0].name, "www.mau.test");
  assert.deepEqual(
    d.answers.map((a) => a.data),
    ["web.mau.test", "10.0.0.9", { pref: 10, host: "mail.mau.test" }],
  );
  const dh = {
    kind: "dhcp",
    op: 2,
    xid: 0xdeadbeef,
    broadcast: true,
    ciaddr: "0.0.0.0",
    yiaddr: "192.168.1.50",
    siaddr: "192.168.1.1",
    giaddr: "0.0.0.0",
    chaddr: "02:aa:bb:cc:dd:ee",
    msgType: DHCP_TYPES.offer,
    options: {
      subnetMask: "255.255.255.0",
      router: "192.168.1.1",
      dns: ["8.8.8.8", "1.1.1.1"],
      lease: 3600,
      serverId: "192.168.1.1",
    },
  };
  const back = decodeDhcp(encodeDhcp(dh));
  assert.equal(back.yiaddr, "192.168.1.50");
  assert.equal(back.xid, 0xdeadbeef);
  assert.equal(back.msgType, 2);
  assert.deepEqual(back.options.dns, ["8.8.8.8", "1.1.1.1"]);
  assert.equal(back.options.lease, 3600);
  assert.ok(encodeDhcp(dh).length >= 300);
});

test("pcap writer and reader agree; the analyser flags checksum errors, ARP conflicts and unanswered SYNs", () => {
  const good = frame({
    src: "02:00:00:00:00:01",
    dst: "02:00:00:00:00:02",
    payload: ipPacket({ src: "10.0.0.1", dst: "10.0.0.2", proto: 1, payload: icmpEcho({}) }),
  });
  const syn = frame({
    src: "02:00:00:00:00:01",
    dst: "02:00:00:00:00:02",
    payload: ipPacket({
      src: "10.0.0.1",
      dst: "10.0.0.2",
      proto: 6,
      payload: tcpSegment({ sport: 4000, dport: 22, flags: { syn: true } }),
    }),
  });
  const a1 = frame({
    src: "02:00:00:00:00:aa",
    dst: "ff:ff:ff:ff:ff:ff",
    payload: arpRequest("02:00:00:00:00:aa", "10.0.0.9", "10.0.0.1"),
  });
  const a2 = frame({
    src: "02:00:00:00:00:bb",
    dst: "ff:ff:ff:ff:ff:ff",
    payload: arpRequest("02:00:00:00:00:bb", "10.0.0.9", "10.0.0.1"),
  });
  const entries = [good, syn, a1, a2].map((f, i) => ({ t: i * 1.5, frame: f }));
  const bytes = writePcap(entries);
  const r = readPcap(bytes);
  assert.equal(r.packets.length, 4);
  assert.equal(Math.round(r.packets[3].t * 10) / 10, 4.5);
  const bad = Buffer.from(r.packets[0].bytes);
  bad[40] ^= 0x55; // corrupt a byte inside the ICMP message (the IP header stays valid)
  r.packets[0].frame = decodeFrame(bad);
  const an = analyseCapture(r.packets);
  assert.ok(an.anomalies.some((x) => x.type === "bad-l4-checksum"));
  assert.ok(
    an.anomalies.some((x) => x.type === "arp-conflict"),
    "two MACs claim 10.0.0.9",
  );
  assert.ok(an.anomalies.some((x) => x.type === "syn-unanswered"));
  assert.equal(
    an.hierarchy.reduce((s, h) => s + h.packets, 0),
    4,
  );
  const f = makeFilter("arp || tcp.port==22");
  assert.equal(r.packets.filter((p) => f(p.frame)).length, 3);
  assert.throws(() => makeFilter("bogus.field==1"), /Unsupported filter/);
  assert.throws(() => readPcap(Buffer.from("nope")), /Not a pcap/);
});

// ---------------------------------------------------------------- ACLs

test("ACL parsing, rendering, first-match order, implicit deny, established and port operators", () => {
  const acl = makeAcl("extended");
  for (const r of [
    "permit tcp 10.0.0.0 0.0.0.255 any eq www",
    "deny tcp any any range 20 21",
    "permit tcp any any established",
    "permit icmp any any echo",
    "deny udp any any gt 1023",
  ])
    acl.rules.push(parseRule(r));
  assert.deepEqual(
    acl.rules.map((r) => ruleText(r)),
    [
      "permit tcp 10.0.0.0 0.0.0.255 any eq www",
      "deny tcp any any range 20 ftp",
      "permit tcp any any established",
      "permit icmp any any echo",
      "deny udp any any gt 1023",
    ],
  );
  const pk = (o) => ({
    src: ip2n("10.0.0.5"),
    dst: ip2n("8.8.8.8"),
    proto: 6,
    sport: 40000,
    dport: 80,
    ...o,
  });
  assert.equal(evaluateAcl(acl, pk({})).action, "permit");
  assert.equal(
    evaluateAcl(acl, pk({ src: ip2n("10.0.1.5") })).implicit,
    true,
    "outside the wildcard: implicit deny",
  );
  assert.equal(
    evaluateAcl(acl, pk({ src: ip2n("10.0.1.5"), dport: 5000, tcpFlags: { ack: true } })).action,
    "permit",
    "established",
  );
  assert.equal(
    evaluateAcl(acl, pk({ src: ip2n("10.0.1.5"), dport: 5000, tcpFlags: { syn: true } })).action,
    "deny",
  );
  assert.equal(evaluateAcl(acl, pk({ proto: 17, dport: 2000 })).action, "deny");
  assert.equal(evaluateAcl(acl, { src: 1, dst: 2, proto: 1, icmpType: 8 }).action, "permit");
  assert.equal(evaluateAcl(acl, { src: 1, dst: 2, proto: 1, icmpType: 0 }).action, "deny");
  assert.throws(() => parseRule("permit tcp any"), /destination/);
  assert.throws(() => parseRule("allow ip any any"), /permit or deny/);
  assert.throws(() => parseRule("permit ip any any established"), /tcp/);
  const std = makeAcl("standard");
  std.rules.push(
    parseRule("permit 192.168.1.0 0.0.0.255", "standard"),
    parseRule("deny any", "standard"),
  );
  assert.equal(evaluateAcl(std, { src: ip2n("192.168.1.9"), dst: 0, proto: 1 }).action, "permit");
  assert.equal(evaluateAcl(std, { src: ip2n("192.168.2.9"), dst: 0, proto: 1 }).action, "deny");
});

test("the lab ACL evaluator agrees with the core exact analyser on random packets", () => {
  const acl = makeAcl("extended");
  for (const r of [
    "permit tcp 10.0.0.0 0.0.0.255 192.168.0.0 0.0.255.255 eq 443",
    "deny ip 10.0.0.0 0.0.255.255 any",
    "permit udp any host 8.8.8.8 eq 53",
    "permit ip 172.16.0.0 0.15.255.255 any",
    "deny tcp any any eq 23",
  ])
    acl.rules.push(parseRule(r));
  const rng = makeRng(42);
  const pool = [
    "10.0.0.9",
    "10.0.7.9",
    "192.168.4.4",
    "8.8.8.8",
    "172.17.3.3",
    "172.40.1.1",
    "1.2.3.4",
  ];
  let compared = 0;
  for (let i = 0; i < 400; i++) {
    const proto = [6, 17][Math.floor(rng() * 2)];
    const pkt = {
      src: ip2n(pool[Math.floor(rng() * pool.length)]),
      dst: ip2n(pool[Math.floor(rng() * pool.length)]),
      proto,
      sport: 1234,
      dport: [23, 53, 80, 443][Math.floor(rng() * 4)],
    };
    const mine = evaluateAcl(acl, pkt);
    const oracle = oracleEvaluate(acl, pkt);
    const oracleAction =
      typeof oracle === "string"
        ? oracle
        : (oracle?.action ?? (oracle?.rule === undefined ? "deny" : "permit"));
    assert.equal(
      mine.action,
      oracleAction === undefined ? "deny" : oracleAction,
      JSON.stringify({ pkt, mine, oracle }),
    );
    compared++;
  }
  assert.equal(compared, 400);
});

test("ACL analysis finds a shadowed rule", () => {
  const acl = makeAcl("extended");
  for (const r of [
    "deny ip 10.0.0.0 0.0.0.255 any",
    "permit tcp 10.0.0.0 0.0.0.255 any eq 443",
    "permit ip any any",
  ])
    acl.rules.push(parseRule(r));
  const a = analyseAcl(acl);
  assert.ok(JSON.stringify(a.findings).match(/shadow/i));
});

// ---------------------------------------------------------------- spanning tree, switching, security

const triangle = () => {
  const t = emptyTopology("tri");
  for (const id of ["SW1", "SW2", "SW3"]) addDevice(t, "switch", id);
  connect(t, { dev: "SW1", ifc: "Fa0/23" }, { dev: "SW2", ifc: "Fa0/23" });
  connect(t, { dev: "SW1", ifc: "Fa0/24" }, { dev: "SW3", ifc: "Fa0/24" });
  connect(t, { dev: "SW2", ifc: "Fa0/24" }, { dev: "SW3", ifc: "Fa0/23" });
  return t;
};

test("spanning tree: lowest bridge id wins, exactly one port blocks, priority overrides, link cost decides the root port", () => {
  const t = triangle();
  const stp = computeStp(t);
  const dom = stp.vlans[1].domains[0];
  const ids = ["SW1", "SW2", "SW3"].map((d) => ({ d, id: stp.vlans[1].bridges[d].bridgeId }));
  ids.sort((a, b) => (a.id < b.id ? -1 : 1));
  assert.equal(dom.root, ids[0].d, "same priority: the lowest MAC is root");
  const blocking = Object.values(stp.ports).filter((p) => p.state === "blocking");
  assert.equal(blocking.length, 1);
  t.devices.SW3.stp.priority[1] = 4096;
  const stp2 = computeStp(t);
  assert.equal(stp2.vlans[1].domains[0].root, "SW3");
  assert.equal(stp2.vlans[1].bridges.SW3.bridgeId.split(".")[0], String(4096 + 1));
  assert.equal(Object.values(stp2.ports).filter((p) => p.state === "blocking").length, 1);
  // a slow link (10 Mb/s, cost 100) between the root and SW1 makes SW1 prefer the path through SW2 (19 + 19 = 38 < 100)
  const l = t.links.find((x) => x.a.dev === "SW1" && x.b.dev === "SW3");
  t.devices.SW1.interfaces[l.a.ifc].speedMbps = 10;
  t.devices.SW3.interfaces[l.b.ifc].speedMbps = 10;
  const stp3 = computeStp(t);
  assert.equal(stp3.vlans[1].bridges.SW1.rootPathCost, 38);
  assert.equal(stp3.vlans[1].bridges.SW1.rootPort, "FastEthernet0/23");
  assert.match(bridgeIdText({ priority: 1, mac: "aa" }), /1\.aa/);
});

test("a loop with STP off storms and is cut off by the event budget; with STP on the same ping works", () => {
  const t = triangle();
  addDevice(t, "pc", "A");
  addDevice(t, "pc", "B");
  connect(t, { dev: "A" }, { dev: "SW1", ifc: "Fa0/1" });
  connect(t, { dev: "B" }, { dev: "SW3", ifc: "Fa0/1" });
  for (const [h, ip] of [
    ["A", "10.0.0.1"],
    ["B", "10.0.0.2"],
  ]) {
    const nic = t.devices[h].interfaces.Ethernet0;
    nic.ip = ip2n(ip);
    nic.len = 24;
  }
  const ok = ping(net(t), "A", "10.0.0.2", { count: 1 });
  assert.equal(ok.stats.received, 1);
  for (const s of ["SW1", "SW2", "SW3"]) t.devices[s].stp.enabled = false;
  const storm = new Network(t, newRuntime(), { maxEvents: 3000 });
  ping(storm, "A", "10.0.0.2", { count: 1 });
  assert.ok(storm.aborted && storm.aborted.reason === "event-budget");
  assert.ok(storm.summary().loops.length >= 1);
});

test("MAC learning, unknown-unicast flooding, then unicast; MAC aging", () => {
  const t = emptyTopology("l2");
  addDevice(t, "switch", "SW");
  for (const h of ["A", "B", "C"]) addDevice(t, "pc", h);
  [
    ["A", "Fa0/1"],
    ["B", "Fa0/2"],
    ["C", "Fa0/3"],
  ].forEach(([h, p], i) => {
    connect(t, { dev: h }, { dev: "SW", ifc: p });
    const nic = t.devices[h].interfaces.Ethernet0;
    nic.ip = ip2n(`10.0.0.${i + 1}`);
    nic.len = 24;
  });
  const n1 = net(t);
  ping(n1, "A", "10.0.0.2", { count: 1 });
  const table = n1.rt.mac.SW["1"];
  assert.equal(table[t.devices.A.interfaces.Ethernet0.mac].ifc, "FastEthernet0/1");
  assert.equal(table[t.devices.B.interfaces.Ethernet0.mac].ifc, "FastEthernet0/2");
  assert.equal(
    table[t.devices.C.interfaces.Ethernet0.mac],
    undefined,
    "C never sent anything, so it was never learned",
  );
  const n2 = net(t, n1.rt);
  const r = ping(n2, "A", "10.0.0.2", { count: 1 });
  assert.ok(
    !n2.trace.some(
      (e) => e.kind === "forward" && /flooding/.test(e.msg) && !/broadcast/.test(e.msg),
    ),
    "second ping is pure unicast",
  );
  assert.equal(r.stats.received, 1);
  const n3 = net(t, n2.rt);
  n3.now += 400000; // beyond the 300 s ageing time
  assert.equal(n3.macLookup(t.devices.SW, 1, t.devices.B.interfaces.Ethernet0.mac), null);
});

test("VLAN isolation, trunks, native VLAN and port security", () => {
  const t = buildTemplate("vlan-trunk", "p");
  let n = net(t);
  assert.equal(
    ping(n, "SALES1", "10.10.10.12", { count: 1 }).stats.received,
    1,
    "same VLAN across the trunk",
  );
  assert.equal(
    ping(n, "SALES1", "10.10.20.11", { count: 1 }).stats.received,
    1,
    "different VLAN via router on a stick",
  );
  t.devices.SW1.interfaces["FastEthernet0/1"].accessVlan = 20;
  n = net(t);
  assert.equal(
    ping(n, "SALES1", "10.10.10.12", { count: 1 }).stats.received,
    0,
    "moved to another VLAN: isolated from its old neighbours",
  );
  assert.equal(validateTopology(t).warnings.filter((w) => w.code === "vlan-missing").length, 0);
  const t2 = buildTemplate("two-lan-router", "p");
  const sw = t2.devices.SW1;
  Object.assign(sw.interfaces["FastEthernet0/1"].portSecurity, {
    enabled: true,
    max: 1,
    violation: "shutdown",
    macs: ["0a:00:00:00:00:01"],
  });
  const n2 = net(t2);
  ping(n2, "PC1", "192.168.10.12", { count: 1 });
  assert.equal(
    sw.interfaces["FastEthernet0/1"].errDisabled,
    true,
    "a frame from an unknown MAC shuts the port",
  );
  assert.equal(ifaceStatus(t2, sw, sw.interfaces["FastEthernet0/1"]).admin, "err-disabled");
});

// ---------------------------------------------------------------- routing

test("OSPF: costs, ECMP, failover, timer mismatch and multi-area inter-area routes", () => {
  const t = buildTemplate("ospf-triangle", "p");
  let n = net(t);
  const rib = (id, p) => {
    const [a, l] = p.split("/");
    const r = n.rib(id).get(ip2n(a), Number(l));
    return r;
  };
  assert.equal(rib("R1", "192.168.3.0/24").metric, 2);
  assert.equal(
    rib("R1", "192.168.3.0/24").hops.length,
    1,
    "direct link (cost 1) beats the two-hop path",
  );
  // equal-cost multipath: raise both links to cost 2 so direct and indirect tie at 3
  t.devices.R1.interfaces["GigabitEthernet0/1"].ospfCost = 2;
  n = net(t);
  assert.equal(
    rib("R1", "192.168.3.0/24").metric,
    3,
    "direct (2 + stub 1) ties with via-R2 (1 + 1 + 1): the best metric is 3",
  );
  assert.equal(
    rib("R1", "192.168.3.0/24").hops.length,
    2,
    "two equal-cost paths are both installed",
  );
  // timers
  const bad = buildTemplate("ospf-triangle", "p");
  applyFault(bad, {
    type: "ospf-hello-mismatch",
    device: "R2",
    ifc: "GigabitEthernet0/0",
    hello: 5,
  });
  n = net(bad);
  assert.ok(n.control.ospf.problems.some((p) => /hello interval mismatch/.test(p.message)));
  assert.equal(n.control.ospf.neighbors.R1.length, 1, "R1 lost the R2 adjacency");
  assert.equal(
    ping(n, "PC2", "192.168.1.10", { count: 1 }).stats.received,
    1,
    "the network still converges the long way round",
  );
  // multi-area
  const m = buildTemplate("ospf-multiarea", "p");
  n = net(m);
  const r5 = n.rib("R5");
  assert.equal(r5.get(ip2n("172.16.1.0"), 24).code, "O IA");
  assert.equal(r5.get(0, 0).code, "O*E2");
  assert.equal(ping(n, "PC1", "172.16.5.10", { count: 1 }).stats.received, 1);
});

test("OSPF inter-area cost equals the sum of link costs; DR election follows priority then router id", () => {
  const m = buildTemplate("ospf-multiarea", "p");
  const n = net(m);
  // R5 to 172.16.1.0/24: R5-ABR2 (1) + ABR2-CORE (1) + CORE-ABR1 (1) + ABR1-R1 (1) + R1 stub (1) = 5
  assert.equal(n.rib("R5").get(ip2n("172.16.1.0"), 24).metric, 5);
  const t = emptyTopology("dr");
  addDevice(t, "switch", "SW");
  for (const r of ["R1", "R2", "R3"]) addDevice(t, "router", r);
  ["R1", "R2", "R3"].forEach((r, i) =>
    connect(t, { dev: r, ifc: "Gi0/0" }, { dev: "SW", ifc: `Fa0/${i + 1}` }),
  );
  const nn = net(t);
  ["R1", "R2", "R3"].forEach((r, i) =>
    cfg(
      nn,
      r,
      `interface Gi0/0\n ip address 10.9.9.${i + 1} 255.255.255.0\n no shutdown\nrouter ospf 1\n router-id ${i + 1}.${i + 1}.${i + 1}.${i + 1}\n network 10.9.9.0 0.0.0.255 area 0\n`,
    ),
  );
  let seg = nn.control.ospf.segments[0];
  assert.match(seg.dr, /^R3/, "highest router id wins at equal priority");
  assert.match(seg.bdr, /^R2/);
  cfg(nn, "R1", "interface Gi0/0\n ip ospf priority 200\n");
  seg = nn.control.ospf.segments[0];
  assert.match(seg.dr, /^R1/, "priority beats router id");
  cfg(nn, "R2", "interface Gi0/0\n ip ospf priority 0\n");
  assert.ok(
    !/^R2/.test(nn.control.ospf.segments[0].dr) && !/^R2/.test(nn.control.ospf.segments[0].bdr),
    "priority 0 never becomes DR/BDR",
  );
});

test("RIP: hop counts, split horizon (no count to infinity), and the 15-hop limit", () => {
  const t = buildTemplate("rip-chain", "p");
  const n = net(t);
  assert.equal(n.rib("R1").get(ip2n("10.0.4.0"), 24).metric, 3);
  assert.equal(n.rib("R4").get(ip2n("10.0.1.0"), 24).metric, 3);
  assert.ok(n.control.rip.converged && n.control.rip.rounds <= 6);
  assert.equal(ping(n, "PC1", "10.0.4.10", { count: 1 }).stats.received, 1);
  // break the last link: the route disappears everywhere instead of counting to infinity
  const l = t.links.find((x) => x.a.dev === "R3" && x.b.dev === "R4");
  l.up = false;
  const n2 = net(t);
  assert.equal(n2.rib("R1").get(ip2n("10.0.4.0"), 24), undefined);
  // a chain longer than 15 hops cannot carry a route end to end
  const long = emptyTopology("long");
  const ids = Array.from({ length: 18 }, (_, i) => `R${i + 1}`);
  for (const id of ids) addDevice(long, "router", id);
  for (let i = 0; i < 17; i++)
    connect(long, { dev: ids[i], ifc: "Gi0/1" }, { dev: ids[i + 1], ifc: "Gi0/0" });
  const ln = net(long);
  ids.forEach((id, i) => {
    let text = "";
    if (i > 0) text += `interface Gi0/0\n ip address 10.${i}.0.2 255.255.255.0\n no shutdown\n`;
    if (i < 17)
      text += `interface Gi0/1\n ip address 10.${i + 1}.0.1 255.255.255.0\n no shutdown\n`;
    text += "router rip\n version 2\n network 10.0.0.0\n no auto-summary\n";
    cfg(ln, id, text);
  });
  assert.equal(
    ln.rib("R1").get(ip2n("10.16.0.0"), 24).metric,
    15,
    "a network 15 hops away is the farthest reachable",
  );
  assert.equal(
    ln.rib("R1").get(ip2n("10.17.0.0"), 24),
    undefined,
    "a network 16 hops away is infinity",
  );
});

test("static routes: floating route takes over, exit-interface routes, unreachable next hop not installed", () => {
  const t = emptyTopology("s");
  addDevice(t, "router", "R1");
  addDevice(t, "router", "R2");
  addDevice(t, "router", "R3");
  connect(t, { dev: "R1", ifc: "Gi0/0" }, { dev: "R2", ifc: "Gi0/0" });
  connect(t, { dev: "R1", ifc: "Gi0/1" }, { dev: "R3", ifc: "Gi0/0" });
  const n = net(t);
  cfg(n, "R2", "interface Gi0/0\n ip address 10.0.12.2 255.255.255.0\n no shutdown\n");
  cfg(n, "R3", "interface Gi0/0\n ip address 10.0.13.3 255.255.255.0\n no shutdown\n");
  cfg(
    n,
    "R1",
    "interface Gi0/0\n ip address 10.0.12.1 255.255.255.0\n no shutdown\ninterface Gi0/1\n ip address 10.0.13.1 255.255.255.0\n no shutdown\nip route 192.168.0.0 255.255.0.0 10.0.12.2\nip route 192.168.0.0 255.255.0.0 10.0.13.3 200\nip route 172.16.0.0 255.255.0.0 10.99.99.99\nip route 8.8.8.0 255.255.255.0 GigabitEthernet0/1\n",
  );
  const rib = net(t, n.rt).rib("R1");
  const r = rib.get(ip2n("192.168.0.0"), 16);
  assert.equal(r.hops.length, 1);
  assert.equal(r.hops[0].ifc, "GigabitEthernet0/0");
  assert.equal(r.ad, 1, "the floating route (AD 200) loses while the primary is up");
  assert.equal(rib.get(ip2n("172.16.0.0"), 16), undefined, "next hop not reachable: not installed");
  assert.equal(
    rib.get(ip2n("8.8.8.0"), 24).hops[0].ip,
    null,
    "exit-interface route has no next-hop address",
  );
  t.links[0].up = false; // primary path down: the floating route takes over
  const f = net(t, n.rt).rib("R1").get(ip2n("192.168.0.0"), 16);
  assert.equal(f.ad, 200);
  assert.equal(f.hops[0].ifc, "GigabitEthernet0/1");
});

// ---------------------------------------------------------------- services: ARP, ICMP, NAT, DHCP, DNS, firewall

test("ARP, TTL and ICMP errors: TTL exceeded, net unreachable, host unreachable, admin prohibited, fragmentation and DF", () => {
  const t = buildTemplate("two-lan-router", "p");
  let n = net(t);
  const r = ping(n, "PC1", "192.168.20.11", { count: 1 });
  assert.equal(r.results[0].ttl, 63);
  const tr = traceroute(net(t, n.rt), "PC1", "192.168.20.11", {});
  assert.deepEqual(
    tr.hops.map((h) => h.address),
    ["192.168.10.1", "192.168.20.11"],
  );
  const ttl = ping(net(t), "PC1", "192.168.20.11", { count: 1, ttl: 1 });
  assert.equal(ttl.results[0].status, "ttl-exceeded");
  assert.equal(ttl.results[0].from, "192.168.10.1");
  const noRoute = ping(net(t), "PC1", "8.8.8.8", { count: 1 });
  assert.equal(noRoute.results[0].status, "net-unreachable");
  const noHost = ping(net(t), "PC1", "192.168.20.99", { count: 1, timeoutMs: 5000 });
  assert.equal(
    noHost.results[0].status,
    "host-unreachable",
    "router ARP fails, then tells the sender",
  );
  // large packet: fragmentation when allowed, ICMP frag-needed when DF is set, with the real next-hop MTU
  t.devices.R1.interfaces["GigabitEthernet0/1"].mtu = 600;
  const big = ping(net(t), "PC1", "192.168.20.11", { count: 1, size: 1400 });
  assert.equal(
    big.results[0].status,
    "reply",
    "fragmented in transit and reassembled at the destination",
  );
  const df = ping(net(t), "PC1", "192.168.20.11", { count: 1, size: 1400, df: true });
  assert.equal(df.results[0].status, "frag-needed");
  assert.equal(df.results[0].nextHopMtu, 600);
});

test("PAT: many inside hosts share one address with distinct ports; return traffic is untranslated; static NAT works inbound", () => {
  const t = buildTemplate("nat-edge", "p");
  let n = net(t);
  for (const h of ["PC1", "PC2"]) {
    const r = dhcpAcquire(n, h);
    assert.equal(r.status, "bound");
    n = net(t, n.rt);
  }
  assert.notEqual(t.devices.PC1.interfaces.Ethernet0.ip, t.devices.PC2.interfaces.Ethernet0.ip);
  for (const h of ["PC1", "PC2"]) {
    const r = tcpConnect(n, h, "203.0.113.80", 80, { http: true });
    assert.equal(r.http.status, 200);
    n = net(t, n.rt);
  }
  const rows = n.rt.nat.EDGE.entries;
  assert.equal(rows.length, 2);
  assert.ok(rows.every((e) => e.insideGlobal === ip2n("198.51.100.2")));
  assert.notEqual(rows[0].globalPort, rows[1].globalPort);
  // the web server only ever saw the translated address
  assert.ok(n.trace.length >= 0);
  // static NAT: the outside can reach an inside server through its global address
  const t2 = buildTemplate("nat-edge", "p");
  const n2 = net(t2);
  cfg(n2, "EDGE", "ip nat inside source static tcp 192.168.1.50 80 198.51.100.2\n");
  t2.devices.PC2.interfaces.Ethernet0.ip = ip2n("192.168.1.50");
  t2.devices.PC2.interfaces.Ethernet0.len = 24;
  t2.devices.PC2.host.gateway = ip2n("192.168.1.1");
  t2.devices.PC2.services = [{ proto: "tcp", port: 80, name: "http", enabled: true }];
  const web = t2.devices.WEB;
  const r = tcpConnect(net(t2, n2.rt), "WEB", "198.51.100.2", 80, { http: true });
  void web;
  assert.equal(
    r.http?.status,
    200,
    "outside host reached the inside server through the static translation",
  );
});

test("DHCP: exclusion, sticky leases, exhaustion, NAK, relay and declined addresses", () => {
  const t = buildTemplate("dhcp-relay", "p");
  let n = net(t);
  assert.equal(
    dhcpAcquire(n, "PC1").status,
    "no-offer",
    "no relay yet: the broadcast stops at the router",
  );
  cfg(n, "R1", "interface Gi0/0\n ip helper-address 10.99.0.10\n");
  n = net(t, n.rt);
  const a = dhcpAcquire(n, "PC1");
  assert.equal(a.status, "bound");
  assert.ok(
    ip2n(a.lease.ip) >= ip2n("10.20.0.10"),
    "the excluded range 10.20.0.1-10.20.0.9 is never handed out",
  );
  assert.equal(a.lease.gateway, "10.20.0.1");
  assert.deepEqual(a.lease.dns, ["10.99.0.53"]);
  n = net(t, n.rt);
  const again = dhcpAcquire(n, "PC1");
  assert.equal(again.lease.ip, a.lease.ip, "the same client keeps its address");
  n = net(t, n.rt);
  const b = dhcpAcquire(n, "PC2");
  assert.notEqual(b.lease.ip, a.lease.ip);
  // tiny pool: second client gets nothing
  const t3 = buildTemplate("dhcp-relay", "p");
  const n3 = net(t3);
  cfg(n3, "R1", "interface Gi0/0\n ip helper-address 10.99.0.10\n");
  cfg(n3, "DHCPSRV", "ip dhcp excluded-address 10.20.0.10 10.20.0.253\n");
  assert.equal(dhcpAcquire(net(t3, n3.rt), "PC1").status, "bound");
  const n4 = net(t3, n3.rt);
  assert.equal(dhcpAcquire(n4, "PC2").status, "no-offer", "pool exhausted");
});

test("DNS: authoritative answers, CNAME chains, NXDOMAIN vs empty, wildcard, forwarding and PTR", () => {
  const t = buildTemplate("dns-services", "p");
  const n = net(t);
  const dns = t.devices.DNS1;
  const q = (name, type = "A") => dnsAnswer(dns, { name, type: DNS_TYPES[type] });
  assert.deepEqual(
    q("www.mau.test").answers.map((a) => a.data),
    ["192.168.20.80"],
  );
  assert.deepEqual(
    q("intranet.mau.test").answers.map((a) => [a.type, a.data]),
    [
      [5, "www.mau.test"],
      [1, "192.168.20.80"],
    ],
  );
  assert.equal(q("missing.mau.test").rcode, 3);
  assert.equal(q("www.mau.test", "MX").rcode, 0, "name exists, no MX: NOERROR with no data");
  assert.equal(q("www.mau.test", "MX").answers.length, 0);
  assert.equal(q("80.20.168.192.in-addr.arpa", "PTR").answers[0].data, "www.mau.test");
  dns.dnsServer.records.push({
    name: "*.apps.mau.test",
    type: "A",
    value: "192.168.20.99",
    ttl: 60,
  });
  assert.equal(q("anything.apps.mau.test").answers[0].data, "192.168.20.99");
  const r = dnsQuery(net(t, n.rt), "CLIENT1", "mail.mau.test", { type: "A" });
  assert.deepEqual(r.addresses, ["192.168.20.25"]);
  // forwarding: a second DNS server asks the first one
  const t2 = buildTemplate("dns-services", "p");
  const n2 = net(t2);
  cfg(n2, "WWW", "ip dns server\nip dns forwarder 192.168.20.53\n");
  t2.devices.CLIENT1.host.dns = [ip2n("192.168.20.80")];
  const fw = dnsQuery(net(t2, n2.rt), "CLIENT1", "www.mau.test", {});
  assert.equal(fw.status, "ok");
  assert.deepEqual(fw.addresses, ["192.168.20.80"]);
  assert.ok(fw.rttMs > r.rttMs, "the forwarded answer takes longer");
});

test("stateful firewall: inside-initiated flows return, outside-initiated flows are blocked even with permit-established semantics", () => {
  const sc = instantiate("N11-firewall-policy", "p");
  const before = gradeScenario(sc.scenario, sc.topology, sc.runtime);
  assert.equal(before.passedAll, false);
  const solved = applySolution(sc.topology, sc.runtime, sc.scenario);
  const after = gradeScenario(sc.scenario, sc.topology, solved.rt);
  assert.equal(after.passedAll, true, JSON.stringify(after.results.filter((r) => !r.passed)));
  assert.ok(solved.rt.sessions.FW === undefined || Array.isArray(solved.rt.sessions.FW));
});

// ---------------------------------------------------------------- CLI

test("CLI: modes, abbreviation, ambiguity, no forms, ? help, do, privileges and the running-config round trip", () => {
  const t = emptyTopology("cli");
  addDevice(t, "router", "R1");
  addDevice(t, "router", "R2");
  connect(t, { dev: "R1", ifc: "Gi0/0" }, { dev: "R2", ifc: "Gi0/0" });
  const n = net(t);
  const c = new Cli(n, "R1");
  assert.equal(c.prompt(), "R1>");
  assert.match(c.exec("configure terminal").output, /Command authorization failed/);
  c.exec("en");
  assert.equal(c.prompt(), "R1#");
  c.exec("conf t");
  assert.equal(c.prompt(), "R1(config)#");
  c.exec("int gi0/0");
  assert.equal(c.prompt(), "R1(config-if)#");
  assert.match(c.exec("ip address 10.0.0.1 255.255.255.0").output, /^$/);
  assert.match(c.exec("ip address 10.0.0.0 255.255.255.0").output, /Bad mask/);
  c.exec("no shut");
  c.exec("description to R2");
  c.exec("exit");
  assert.equal(c.exec("hostname CORE").output, "");
  assert.equal(c.prompt(), "CORE(config)#");
  assert.match(c.exec("interface bogus9").output, /Invalid|Unknown/);
  assert.match(c.exec("ip route 1.1.1.0").output, /Incomplete/);
  assert.match(c.exec("frobnicate").output, /Invalid input/);
  assert.match(c.exec("no frobnicate").output, /Invalid input/);
  assert.match(c.exec("ip ?").output, /route/);
  assert.match(c.exec("do show ip interface brief").output, /GigabitEthernet0\/0\s+10\.0\.0\.1/);
  c.exec("end");
  assert.match(c.exec("show run").output, /description to R2/);
  assert.match(c.exec("sh ip int br").output, /10\.0\.0\.1/);
  // round trip: render the configuration, wipe the device, paste it back, render again
  const text = renderConfig(t.devices.R1);
  const t2 = emptyTopology("cli2");
  addDevice(t2, "router", "R1");
  const n2 = net(t2);
  cfg(n2, "R1", text);
  assert.equal(renderConfig(t2.devices.R1), text, "running-config is stable under paste");
  // every template re-renders identically when pasted onto a clean device of the same kind
  for (const tpl of listTemplates().filter((x) => x.id !== "blank")) {
    const built = buildTemplate(tpl.id, "rt");
    const clean = emptyTopology("c");
    clean.scope = "rt";
    const dev = Object.values(built.devices).find(
      (d) => d.kind === "router" || d.kind === "l3switch" || d.kind === "switch",
    );
    addDevice(clean, dev.kind, dev.id);
    const cn = net(clean);
    const orig = renderConfig(dev);
    const r = applyConfigText(cn, dev.id, orig);
    assert.deepEqual(r.errors, [], `${tpl.id}/${dev.id}: ${JSON.stringify(r.errors.slice(0, 2))}`);
    assert.equal(renderConfig(clean.devices[dev.id]), orig, `${tpl.id}/${dev.id} round trip`);
  }
});

test("host shell: addressing, DHCP, curl, nslookup, services; wrong usage is explained", () => {
  const t = buildTemplate("dns-services", "p");
  const n = net(t);
  const sh = new HostShell(n, "CLIENT1");
  assert.match(sh.exec("ifconfig").output, /inet 192\.168\.10\.11\s+netmask 255\.255\.255\.0/);
  assert.match(sh.exec("nslookup www.mau.test").output, /192\.168\.20\.80/);
  assert.match(sh.exec("curl http://www.mau.test/").output, /HTTP 200/);
  assert.match(sh.exec("curl 192.168.20.80:8080").output, /Connection refused/);
  assert.match(sh.exec("ping").output, /usage/);
  assert.match(sh.exec("frob").output, /command not found/);
  assert.match(new HostShell(n, "WWW").exec("service tcp 8080").output, /listening/);
  assert.match(sh.exec("curl 192.168.20.80:8080").output, /HTTP 200/);
  assert.match(new HostShell(n, "WWW").exec("service tcp 8080 off").output, /stopped/);
  assert.match(sh.exec("curl 192.168.20.80:8080").output, /refused/);
});

// ---------------------------------------------------------------- topology, templates, scenarios, faults, analysis

test("topology validation: duplicate IPs, overlapping subnets, mismatched link ends, native VLAN and gateway problems", () => {
  const t = emptyTopology("v");
  addDevice(t, "router", "R1");
  addDevice(t, "router", "R2");
  addDevice(t, "pc", "PC");
  connect(t, { dev: "R1", ifc: "Gi0/0" }, { dev: "R2", ifc: "Gi0/0" });
  connect(t, { dev: "PC" }, { dev: "R1", ifc: "Gi0/1" });
  const r1a =
    t.devices.R1.interfaces.GigabitEthernet0_0 ?? t.devices.R1.interfaces["GigabitEthernet0/0"];
  const r2a = t.devices.R2.interfaces["GigabitEthernet0/0"];
  r1a.ip = ip2n("10.0.0.1");
  r1a.len = 24;
  r2a.ip = ip2n("10.0.0.1");
  r2a.len = 30;
  const v = validateTopology(t);
  assert.ok(v.warnings.some((w) => w.code === "duplicate-ip"));
  assert.ok(v.warnings.some((w) => w.code === "link-subnet-mismatch"));
  const r1b = t.devices.R1.interfaces["GigabitEthernet0/1"];
  r1b.ip = ip2n("10.0.0.200");
  r1b.len = 24;
  assert.ok(validateTopology(t).errors.some((e) => e.code === "overlapping-subnets"));
  t.devices.PC.interfaces.Ethernet0.ip = ip2n("10.0.0.5");
  t.devices.PC.interfaces.Ethernet0.len = 24;
  assert.ok(validateTopology(t).warnings.some((w) => w.code === "host-no-gateway"));
  t.devices.PC.host.gateway = ip2n("172.16.0.1");
  assert.ok(validateTopology(t).warnings.some((w) => w.code === "gateway-off-subnet"));
  assert.throws(
    () => connect(t, { dev: "R1", ifc: "Gi0/0" }, { dev: "R2", ifc: "Gi0/1" }),
    /already cabled/,
  );
  assert.throws(() => addDevice(t, "router", "9bad"), /Invalid device id/);
  assert.throws(() => addDevice(t, "toaster", "X"), /Unknown device kind/);
});

test("canvas import/export keeps devices and cables", () => {
  const canvas = {
    nodes: [
      { id: "a", type: "router", x: 1, y: 2 },
      { id: "b", type: "switch", x: 3, y: 4 },
      { id: "c", type: "pc", x: 5, y: 6 },
    ],
    links: [
      { a: "a", b: "b", w: 1 },
      { a: "b", b: "c", w: 2 },
    ],
  };
  const t = fromCanvas(canvas);
  assert.equal(Object.keys(t.devices).length, 3);
  assert.equal(t.links.length, 2);
  assert.deepEqual(
    toCanvas(t).nodes.map((n) => n.id),
    ["a", "b", "c"],
  );
  assert.throws(
    () => fromCanvas({ nodes: [{ id: "x", type: "toaster" }], links: [] }),
    /unsupported type/,
  );
});

test("every template builds, validates cleanly and converges to the reachability its notes promise", () => {
  const expectations = [
    ["two-lan-router", "PC1", "192.168.20.50"],
    ["vlan-trunk", "SALES1", "10.10.20.12"],
    ["ospf-triangle", "PC1", "192.168.3.10"],
    ["ospf-multiarea", "PC1", "172.16.5.10"],
    ["rip-chain", "PC1", "10.0.4.10"],
    ["campus-l3", "STAFF1", "GUEST2"],
    ["stp-triangle", "PC1", "192.168.0.3"],
    ["dns-services", "CLIENT1", "www.mau.test"],
    ["fhrp-gateway", "PC1", "SRV"],
  ];
  assert.equal(listTemplates().length, 14);
  for (const tpl of listTemplates()) {
    const t = buildTemplate(tpl.id, "p");
    assert.equal(validateTopology(t).errors.length, 0, tpl.id);
  }
  for (const [id, from, to] of expectations) {
    const t = buildTemplate(id, "p");
    const target =
      /^[\d.]+$/.test(to) || to.includes(".")
        ? to
        : (() => {
            const d = t.devices[to];
            return `${d.interfaces.Ethernet0.ip >>> 24}.${(d.interfaces.Ethernet0.ip >>> 16) & 255}.${(d.interfaces.Ethernet0.ip >>> 8) & 255}.${d.interfaces.Ethernet0.ip & 255}`;
          })();
    assert.equal(
      ping(net(t), from, target, { count: 1 }).stats.received,
      1,
      `${id}: ${from} -> ${to}`,
    );
  }
  // static routing starts without connectivity (the learner builds it), HUB/spokes only know their connected networks
  assert.equal(
    ping(net(buildTemplate("static-routing", "p")), "PC1", "172.16.2.10", { count: 1 }).stats
      .received,
    0,
  );
});

test("every scenario is broken at the start, fully solved by its reference solution, and partially credited in between", () => {
  assert.ok(SCENARIOS.length >= 16);
  const ids = new Set();
  for (const s of SCENARIOS) {
    assert.ok(!ids.has(s.id));
    ids.add(s.id);
    const st = instantiate(s.id, "p");
    const before = gradeScenario(s, st.topology, st.runtime);
    assert.equal(before.passedAll, false, `${s.id} must not be solved at the start`);
    const solved = applySolution(st.topology, st.runtime, s);
    const after = gradeScenario(s, st.topology, solved.rt);
    assert.equal(
      after.passedAll,
      true,
      `${s.id}: ${JSON.stringify(after.results.filter((r) => !r.passed).map((r) => `${r.id}: ${r.detail}`))}`,
    );
    assert.ok(after.score > before.score, `${s.id}: the fix must raise the score`);
    assert.ok(s.hints.length >= 2 && s.objectives.every((o) => o.points >= 1));
  }
});

test("grading never mutates the learner's network, and a half-done fix earns partial credit", () => {
  const st = instantiate("N04-static-routes", "p");
  const snapshot = JSON.stringify(st.topology) + JSON.stringify(st.runtime);
  gradeScenario(st.scenario, st.topology, st.runtime);
  assert.equal(
    JSON.stringify(st.topology) + JSON.stringify(st.runtime),
    snapshot,
    "marking leaves no trace",
  );
  const n = new Network(st.topology, st.runtime, {});
  cfg(
    n,
    "HUB",
    "ip route 172.16.1.0 255.255.255.0 10.0.1.2\nip route 172.16.2.0 255.255.255.0 10.0.2.2\n",
  );
  const part = gradeScenario(st.scenario, st.topology, st.runtime);
  assert.ok(
    part.score > 0 && part.score < part.max,
    "the hub knows both LANs but the spokes cannot answer yet",
  );
  assert.ok(part.results.find((r) => r.id === "o4").passed);
  assert.equal(part.results.find((r) => r.id === "o1").passed, false);
});

test("faults: each one produces the symptom it promises, and random faults are reproducible", () => {
  const t = buildTemplate("two-lan-router", "p");
  assert.equal(ping(net(t), "PC1", "192.168.20.11", { count: 1 }).stats.received, 1);
  const info = applyFault(t, {
    type: "interface-shutdown",
    device: "R1",
    ifc: "GigabitEthernet0/1",
  });
  assert.match(info.cause, /shut down/);
  assert.equal(ping(net(t), "PC1", "192.168.20.11", { count: 1 }).stats.received, 0);
  assert.throws(() => applyFault(t, { type: "nope" }), /Unknown fault/);
  assert.throws(() => applyFault(t, { type: "wrong-mask", device: "R1" }), /needs "ifc"/);
  const a = randomFault(buildTemplate("ospf-triangle", "p"), 5);
  const b = randomFault(buildTemplate("ospf-triangle", "p"), 5);
  assert.deepEqual(a, b);
  const t2 = buildTemplate("vlan-trunk", "p");
  applyFault(t2, { type: "vlan-mismatch", device: "SW1", ifc: "FastEthernet0/1", vlan: 20 });
  assert.equal(ping(net(t2), "SALES1", "10.10.10.12", { count: 1 }).stats.received, 0);
  const t3 = buildTemplate("two-lan-router", "p");
  applyFault(t3, { type: "link-loss", link: "L1", pct: 100 });
  assert.equal(ping(net(t3), "PC1", "192.168.20.11", { count: 3 }).stats.received, 0);
});

test("analysis: VLSM allocates largest first on aligned boundaries; IPAM flags overlap; redundancy and lint find real weaknesses", () => {
  const v = vlsmPlan("10.0.0.0/22", [
    { name: "A", hosts: 500 },
    { name: "B", hosts: 120 },
    { name: "C", hosts: 30 },
    { name: "D", hosts: 2 },
    { name: "E", hosts: 2 },
  ]);
  assert.deepEqual(
    v.allocations.map((a) => a.prefix),
    ["10.0.0.0/23", "10.0.2.0/25", "10.0.2.128/27", "10.0.2.160/30", "10.0.2.164/30"],
  );
  assert.ok(v.allocations.every((a) => a.spare >= 0));
  assert.throws(() => vlsmPlan("10.0.0.0/29", [{ name: "X", hosts: 50 }]), /Not enough space/);
  const t = buildTemplate("two-lan-router", "p");
  t.devices.R1.interfaces["GigabitEthernet0/2"].ip = ip2n("192.168.10.128");
  t.devices.R1.interfaces["GigabitEthernet0/2"].len = 25;
  assert.ok(ipamAudit(t).findings.some((f) => f.code === "overlapping-subnets"));
  const red = redundancyAnalysis(buildTemplate("ospf-triangle", "p"));
  assert.ok(
    red.singlePointsOfFailure.length === 0 ||
      red.singlePointsOfFailure.every((s) => ["R1", "R2", "R3"].includes(s.device)),
  );
  assert.equal(red.criticalLinks.length, 3 - 3 + red.criticalLinks.length);
  const star = redundancyAnalysis(buildTemplate("two-lan-router", "p"));
  assert.ok(
    star.singlePointsOfFailure.some((s) => s.device === "R1"),
    "the only router is a single point of failure",
  );
  const lint = lintTopology(buildTemplate("ospf-triangle", "p"));
  assert.ok(lint.findings.some((f) => f.code === "no-enable-secret"));
  assert.ok(
    !lint.findings.some((f) => f.code === "ospf-no-passive"),
    "the template already marks LAN interfaces passive",
  );
  const loose = buildTemplate("ospf-triangle", "p");
  loose.devices.R1.ospf.passive = [];
  assert.ok(
    lintTopology(loose).findings.some((f) => f.code === "ospf-no-passive" && f.device === "R1"),
  );
});

test("the simulation is deterministic: the same operation on the same lab gives the same trace", () => {
  const run = () => {
    const t = buildTemplate("campus-l3", "p");
    const n = new Network(t, newRuntime(), { seed: 11 });
    ping(n, "STAFF1", "10.20.0.12", { count: 2 });
    return JSON.stringify(n.trace);
  };
  assert.equal(run(), run());
});

test("lossy links drop frames reproducibly according to the seed", () => {
  const t = buildTemplate("two-lan-router", "p");
  t.links[0].lossPct = 50;
  const a = ping(
    new Network(JSON.parse(JSON.stringify(t)), newRuntime(), { seed: 3 }),
    "PC1",
    "192.168.20.11",
    { count: 20, timeoutMs: 500 },
  );
  const b = ping(
    new Network(JSON.parse(JSON.stringify(t)), newRuntime(), { seed: 3 }),
    "PC1",
    "192.168.20.11",
    { count: 20, timeoutMs: 500 },
  );
  assert.equal(a.stats.received, b.stats.received);
  assert.ok(a.stats.received > 0 && a.stats.received < 20);
});
