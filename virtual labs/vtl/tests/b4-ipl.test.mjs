// Batch 4: dedicated tests for batch-1 IPLAB features that had none.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { call } from "./helpers.mjs";
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`);
const ip2n = (s) => s.split(".").reduce((a, b) => a * 256 + +b, 0),
  n2ip = (n) => [24, 16, 8, 0].map((sh) => Math.floor(n / 2 ** sh) % 256).join(".");
const subnet = (ip, prefix) => {
  const size = 2 ** (32 - prefix),
    net = Math.floor(ip2n(ip) / size) * size;
  return {
    net: n2ip(net),
    bc: n2ip(net + size - 1),
    first: n2ip(net + 1),
    last: n2ip(net + size - 2),
  };
};
const maskOf = (p) => n2ip(p === 0 ? 0 : 2 ** 32 - 2 ** (32 - p));

test("IPL-002 host config: network/broadcast/range equal bit arithmetic for several prefixes; each fault class has its own code", async () => {
  for (const [ip, p] of [
    ["192.168.10.20", 24],
    ["10.0.0.70", 26],
    ["172.16.45.9", 20],
    ["10.1.2.2", 30],
  ]) {
    const s = subnet(ip, p),
      r = await call("IPL-002", {
        ip,
        mask: maskOf(p),
        gateway: s.first === ip ? s.last : s.first,
        dns: "1.1.1.1",
      });
    assert.equal(r.network, `${s.net}/${p}`);
    assert.equal(r.broadcast, s.bc);
    assert.equal(r.usableRange, `${s.first} – ${s.last}`);
    assert.equal(r.valid, true);
    assert.deepEqual(r.issues, []);
  }
  const code = async (o) =>
    (
      await call("IPL-002", {
        ip: "10.0.0.70",
        mask: "255.255.255.192",
        gateway: "10.0.0.65",
        dns: "1.1.1.1",
        ...o,
      })
    ).issues.map((x) => x.code);
  assert.deepEqual(await code({ ip: "10.0.0.64" }), ["HOST_IS_NETWORK_ADDRESS"]);
  assert.deepEqual(await code({ ip: "10.0.0.127" }), ["HOST_IS_BROADCAST"]);
  assert.deepEqual(await code({ gateway: "10.0.0.70" }), ["GATEWAY_IS_SELF"]);
  assert.deepEqual(await code({ gateway: "10.0.1.1" }), ["GATEWAY_OFF_SUBNET"]);
  assert.deepEqual(await code({ dns: "1.1.1.1, 8.8.8.256" }), ["DNS_INVALID"]);
  await assert.rejects(() => call("IPL-002", { mask: "255.0.255.0" }), /contiguous/i);
});

test("IPL-005 VLAN audit: duplicate ID, reserved range, undefined VLANs, native mismatch; a clean plan passes", async () => {
  const r = await call("IPL-005");
  const codes = r.issues.map((x) => x.code);
  for (const c of [
    "VLAN_DUP_ID",
    "VLAN_RESERVED",
    "ACCESS_UNDEFINED_VLAN",
    "TRUNK_UNDEFINED_VLAN",
    "NATIVE_MISMATCH",
    "ALLOWED_MISMATCH",
  ])
    assert.ok(codes.includes(c), c);
  assert.equal(r.ok, false);
  const clean = await call("IPL-005", {
    vlans: [
      { id: 10, name: "A" },
      { id: 20, name: "B" },
    ],
    ports: [
      { sw: "S1", port: "1", mode: "access", vlan: 10 },
      { sw: "S1", port: "2", mode: "trunk", native: 1, allowed: [10, 20] },
      { sw: "S2", port: "2", mode: "trunk", native: 1, allowed: [10, 20] },
    ],
    links: [{ a: "S1:2", b: "S2:2" }],
  });
  assert.equal(clean.ok, true);
  assert.deepEqual(clean.issues, []);
  assert.deepEqual(clean.membership, { 10: ["S1:1"] });
  const range = await call("IPL-005", {
    vlans: [
      { id: 0, name: "Z" },
      { id: 4095, name: "Y" },
    ],
    ports: [],
    links: [],
  });
  assert.equal(range.ok, false);
});

test("IPL-014 LAN plan: drops, spare ports, switch/panel/box counts and the 90 m permanent-link rule follow the sizing formulas", async () => {
  const r = await call("IPL-014");
  const rooms = [
      [30, 1, 1, 35],
      [8, 1, 1, 62],
      [12, 0, 2, 94],
    ],
    drops = rooms.map(([w, p, a]) => w + p + a);
  assert.deepEqual(
    r.rooms.map((x) => x.drops),
    drops,
  );
  const total = drops.reduce((s, v) => s + v, 0);
  assert.equal(r.totalDrops, total);
  const spare = Math.ceil(total * 1.2);
  assert.equal(r.portsWithSpare, spare);
  assert.equal(r.usableDropsPerSwitch, 22);
  assert.equal(r.switchesNeeded, Math.ceil(spare / 22));
  assert.equal(r.patchPanels24, Math.ceil(spare / 24));
  rooms.forEach(([, , , d], k) => {
    const each = d * 1.1 + 2 * 3;
    near(r.rooms[k].cableEachM, each, 0.06);
    near(r.rooms[k].cableTotalM, each * drops[k], 0.5);
    assert.equal(r.rooms[k].permanentLinkOk, each <= 90);
  });
  const cable = rooms.reduce((s, [, , , d], k) => s + (d * 1.1 + 6) * drops[k], 0);
  near(r.cableTotalM, cable, 0.5);
  near(r.cableTotalWithWastage10pctM, cable * 1.1, 0.6);
  assert.equal(r.cable305mBoxes, Math.ceil((cable * 1.1) / 305));
  assert.equal(r.rooms[2].permanentLinkOk, false);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /Library/);
  const tight = await call("IPL-014", { slackM: 0 });
  near(tight.rooms[0].cableEachM, 35 * 1.1, 0.06);
});

test("IPL-016 cabling schedule: sequential panel ports, labels, colours, PoE flags, duplicate IDs and capacity errors", async () => {
  const r = await call("IPL-016");
  assert.deepEqual(
    r.schedule.map((x) => x.panelPort),
    ["MDF-A-PP1-01", "MDF-A-PP1-02", "MDF-A-PP1-03", "MDF-A-PP1-04"],
  );
  assert.equal(r.schedule[0].outletLabel, "LAB1/L1-01");
  assert.deepEqual(
    r.schedule.map((x) => [x.cable, x.poe]),
    [
      ["Cat6 blue", false],
      ["Cat6 blue", false],
      ["Cat6 orange", true],
      ["Cat6 white", false],
    ],
  );
  assert.equal(r.portsUsed, 4);
  assert.equal(r.portsFree, 20);
  assert.ok(JSON.stringify(r).match(/duplicate/i));
  const full = await call("IPL-016", {
    outlets: [
      { id: "A", room: "R", type: "data" },
      { id: "B", room: "R", type: "data" },
      { id: "C", room: "R", type: "data" },
    ],
    panelPorts: 2,
    panels: 1,
    rack: "X",
  });
  assert.equal(full.schedule.length, 2);
  assert.equal(full.portsFree, 0);
  assert.deepEqual(full.errors, ["Rack X full: C has no panel port"]);
});

test("IPL-018 Wi-Fi planner: RSSI follows the log-distance model (n=3, FSPL 1 m), walls and TX power add linearly, channel plan 1/6/11 is clean", async () => {
  const aps = [{ name: "A", x: 0, y: 0, ch: 1, tx: 17 }],
    cl = (n, x, y, walls = 0) => ({ name: n, x, y, walls });
  const r = await call("IPL-018", {
    aps,
    clients: [cl("c5", 5, 0), cl("c20", 20, 0), cl("c5w", 5, 0, 2)],
    wallLossDb: 6,
  });
  const rssi = (n) => r.clients.find((c) => c.client === n).best.rssi;
  near(rssi("c5") - rssi("c20"), 30 * Math.log10(20 / 5), 0.15);
  near(rssi("c5"), 17 - (20 * Math.log10(2437e6) - 147.55 + 30 * Math.log10(5)), 0.2);
  near(rssi("c5") - rssi("c5w"), 12, 0.11);
  const hot = await call("IPL-018", {
    aps: [{ ...aps[0], tx: 20 }],
    clients: [cl("c5", 5, 0)],
    wallLossDb: 6,
  });
  near(hot.clients[0].best.rssi - rssi("c5"), 3, 0.11);
  const good = await call("IPL-018", {
    aps: [
      { name: "A", x: 0, y: 0, ch: 1, tx: 17 },
      { name: "B", x: 30, y: 0, ch: 6, tx: 17 },
      { name: "C", x: 60, y: 0, ch: 11, tx: 17 },
    ],
    clients: [cl("c1", 5, 0), cl("c2", 30, 4)],
  });
  assert.deepEqual(good.interference, []);
  assert.equal(good.planOk, true);
  assert.equal(good.clients[1].best.ap, "B");
  const bad = await call("IPL-018", {
    aps: [
      { name: "A", x: 0, y: 0, ch: 1, tx: 17 },
      { name: "B", x: 15, y: 0, ch: 1, tx: 17 },
    ],
    clients: [cl("c1", 5, 0)],
  });
  assert.match(bad.interference[0].type, /co-channel/);
  assert.equal(bad.planOk, false);
  const far = await call("IPL-018", { aps, clients: [cl("far", 90, 0, 3)], wallLossDb: 6 });
  assert.match(far.clients[0].quality, /weak|no usable/);
  assert.ok(far.clients[0].best.rssi < -90);
  assert.equal(r.clients.find((c) => c.client === "c5").quality, "good");
});

test("IPL-021 config diff: added/removed equal an independent LCS, fingerprints are SHA-256 prefixes, identical configs report no change", async () => {
  const lcs = (a, b) => {
    const t = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        t[i][j] = a[i - 1] === b[j - 1] ? t[i - 1][j - 1] + 1 : Math.max(t[i - 1][j], t[i][j - 1]);
    return t[a.length][b.length];
  };
  const before =
      "hostname R1\ninterface Gi0/0\n ip address 10.0.0.1 255.255.255.0\n no shutdown\ninterface Gi0/1\n ip address 10.1.0.1 255.255.255.0\nrouter ospf 1\n network 10.0.0.0 0.255.255.255 area 0",
    after =
      "hostname R1\ninterface Gi0/0\n ip address 10.0.0.9 255.255.255.0\n no shutdown\ninterface Gi0/2\n ip address 10.2.0.1 255.255.255.0\nrouter ospf 1\n network 10.0.0.0 0.255.255.255 area 0\n passive-interface Gi0/0";
  const r = await call("IPL-021", { before, after }),
    a = before.split("\n"),
    b = after.split("\n"),
    l = lcs(a, b);
  assert.equal(r.removed, a.length - l);
  assert.equal(r.added, b.length - l);
  assert.equal(r.diff.filter((x) => x.op === "-").length, r.removed);
  assert.equal(r.diff.filter((x) => x.op === "+").length, r.added);
  assert.equal(r.identical, false);
  assert.equal(
    r.fingerprintBefore,
    crypto.createHash("sha256").update(before).digest("hex").slice(0, 16),
  );
  assert.notEqual(r.fingerprintBefore, r.fingerprintAfter);
  const same = await call("IPL-021", { before, after: before });
  assert.equal(same.identical, true);
  assert.deepEqual(
    [same.added, same.removed, same.diff.length, same.sectionsChanged.length],
    [0, 0, 0, 0],
  );
  assert.equal(same.fingerprintBefore, same.fingerprintAfter);
  const d = await call("IPL-021");
  assert.ok(d.riskNotes.some((x) => /shut down/.test(x)));
});

test("IPL-028 capture analysis: totals, protocol mix, top talkers, scan threshold and SYN-flood rule", async () => {
  const r = await call("IPL-028");
  assert.equal(r.totalPackets, 12);
  assert.equal(r.totalBytes, 80 + 8 * 60 + 60 + 60 + 1400);
  assert.deepEqual(r.protocols, { DNS: 1, TCP: 11 });
  assert.equal(r.topTalkers[0].host, "10.0.0.5");
  assert.equal(r.topTalkers[0].bytes, 80 + 60 + 1400);
  const scan = r.findings.find((x) => x.type === "PORT_SCAN");
  assert.equal(scan.src, "10.0.0.99");
  assert.equal(scan.distinctPorts, 8);
  assert.deepEqual(scan.packets, [2, 3, 4, 5, 6, 7, 8, 9]);
  near(r.durationSec, 2.02, 0.001);
  assert.deepEqual((await call("IPL-028", { scanThreshold: 9 })).findings, []);
  const flood = Array.from({ length: 60 }, (_, k) => ({
    t: k / 100,
    src: "10.9.9.9",
    dst: "10.0.0.10",
    proto: "TCP",
    dport: 80,
    flags: "S",
    len: 60,
  }));
  const f = (await call("IPL-028", { packets: flood })).findings;
  assert.deepEqual(
    f.map((x) => x.type),
    ["SYN_FLOOD"],
  );
  assert.equal(f[0].syns, 60);
  await assert.rejects(() => call("IPL-028", { packets: [{ src: "a", dst: "b" }] }), /proto/);
});

test("IPL-029 performance: latency stats, loss, RFC 3550 jitter (recomputed), throughput and utilisation", async () => {
  const lat = [20, 22, 21, 80, 23, null, 22, 24, 21, null, 25],
    ok = lat.filter((x) => x !== null),
    r = await call("IPL-029");
  assert.deepEqual([r.latencyMs.min, r.latencyMs.max], [20, 80]);
  near(r.latencyMs.avg, ok.reduce((s, v) => s + v, 0) / ok.length, 0.01);
  near(r.lossPct, (2 / 11) * 100, 0.06);
  let J = 0;
  for (let k = 1; k < ok.length; k++) J += (Math.abs(ok[k] - ok[k - 1]) - J) / 16;
  near(r.jitterRfc3550Ms, J, 0.01);
  near(r.throughputMbps, (125e6 * 8) / 20 / 1e6, 0.001);
  near(r.linkUtilisationPct, 50, 0.001);
  assert.ok(r.spikes.some((s) => /80/.test(s)));
  assert.equal(r.suitability.voip, "not suitable");
  const good = await call("IPL-029", {
    latencyMs: [20, 21, 20, 22, 21, 20, 21, 22],
    bytesTransferred: 1e6,
    durationSec: 10,
    linkMbps: 100,
  });
  assert.equal(good.lossPct, 0);
  assert.notEqual(good.suitability.voip, "not suitable");
  assert.ok(good.jitterRfc3550Ms < 2);
});

test('IPL-031 diagnosis: layered rules rank the first failing layer; student feedback ignores generic words like "failure"', async () => {
  const base = {
    pingLoopback: true,
    linkLight: true,
    pingGateway: true,
    pingExternalIp: true,
    dnsResolves: true,
    serviceReachable: true,
    intermittent: false,
    highLatency: false,
    ipConflictWarning: false,
  };
  const top = async (t, s = "x") =>
    (await call("IPL-031", { tests: { ...base, ...t }, studentCause: s })).mostLikely;
  assert.match(await top({ dnsResolves: false, serviceReachable: false }), /DNS/);
  assert.match(
    await top({
      linkLight: false,
      pingGateway: false,
      pingExternalIp: false,
      dnsResolves: false,
      serviceReachable: false,
    }),
    /NIC|cable|port/,
  );
  assert.match(
    await top({
      pingGateway: false,
      pingExternalIp: false,
      dnsResolves: false,
      serviceReachable: false,
    }),
    /IP\/mask|gateway/i,
  );
  assert.match(
    await top({ pingExternalIp: false, dnsResolves: false, serviceReachable: false }),
    /gateway|route|router/i,
  );
  assert.match(await top({ serviceReachable: false }), /Application|firewall/);
  assert.match(await top({ intermittent: true, ipConflictWarning: true }), /Duplicate IP/);
  assert.match(
    await top({
      pingLoopback: false,
      pingGateway: false,
      pingExternalIp: false,
      dnsResolves: false,
      serviceReachable: false,
    }),
    /stack|TCP\/IP/,
  );
  const d = { dnsResolves: false, serviceReachable: false };
  assert.equal(
    (await call("IPL-031", { tests: { ...base, ...d }, studentCause: "Gateway failure" }))
      .studentMatchesMostLikely,
    false,
  ); // regression: "failure" alone must not match
  assert.equal(
    (await call("IPL-031", { tests: { ...base, ...d }, studentCause: "DNS resolver failure" }))
      .studentMatchesMostLikely,
    true,
  );
  assert.equal(
    (
      await call("IPL-031", {
        tests: { ...base, linkLight: false, pingGateway: false },
        studentCause: "unplugged cable",
      })
    ).studentMatchesMostLikely,
    true,
  );
});

test("IPL-042 capacity plan: compound growth, saturation months and sizing equal an independent loop", async () => {
  const r = await call("IPL-042");
  const h = (m) => 180 * 1.03 ** m,
    t = (m) => 420 * 1.04 ** m;
  for (const row of r.timeline) {
    assert.equal(row.hosts, Math.ceil(h(row.month))); // whole hosts, rounded up for a capacity plan
    near(row.portUtilPct, (h(row.month) / 240) * 100, 0.06);
    near(row.trafficMbps, t(row.month), 0.6);
    near(row.uplinkUtilPct, (t(row.month) / 1000) * 100, 0.06);
  }
  const first = (f) => {
    for (let m = 0; m <= 36; m++) if (f(m)) return m;
    return null;
  };
  assert.equal(
    r.portsWarnAtMonth,
    first((m) => h(m) / 240 >= 0.8),
  );
  assert.equal(
    r.portsExhaustedAtMonth,
    first((m) => h(m) > 240),
  );
  assert.equal(
    r.uplinkWarnAtMonth,
    first((m) => t(m) / 1000 >= 0.8),
  );
  assert.equal(
    r.uplinkSaturatedAtMonth,
    first((m) => t(m) > 1000),
  );
  const flat = await call("IPL-042", { growthPctPerMonth: 0, trafficGrowthPctPerMonth: 0 });
  assert.equal(flat.portsExhaustedAtMonth ?? null, null);
  assert.equal(flat.uplinkSaturatedAtMonth ?? null, null);
});

test("IPL-043 network BOM: gross/discount tier/tax arithmetic and the three compatibility checks", async () => {
  const r = await call("IPL-043");
  assert.equal(r.gross, 2 * 820 + 12 * 140 + 2 * 45 + 4 * 110);
  assert.equal(r.discount, 0);
  assert.equal(r.net, 3850);
  near(r.tax, 3850 * 0.16, 0.01);
  near(r.total, 3850 * 1.16, 0.01);
  assert.deepEqual(
    r.compatibility.map((c) => c.pass),
    [true, true, true],
  );
  assert.equal(r.compatible, true);
  assert.match(r.compatibility[1].detail, /300 W required vs 740 W available/);
  const big = await call("IPL-043", {
    items: [{ sku: "X", desc: "x", qty: 10, price: 700 }],
    drops: 1,
    discountTiers: [
      { over: 5000, pct: 3 },
      { over: 10000, pct: 6 },
    ],
  });
  assert.equal(big.gross, 7000);
  near(big.discount, 7000 * 0.03, 0.01);
  near(big.net, 7000 * 0.97, 0.01);
  near(big.total, 7000 * 0.97 * 1.16, 0.01);
  const huge = await call("IPL-043", {
    items: [{ sku: "X", desc: "x", qty: 20, price: 700 }],
    drops: 1,
  });
  near(huge.discount, 14000 * 0.06, 0.01);
  const poe = await call("IPL-043", {
    items: [
      { sku: "SW", desc: "sw", qty: 1, price: 500, ports: 24, poeWatts: 100, uplink: "SFP+" },
      { sku: "AP", desc: "ap", qty: 10, price: 100, poeDraw: 25 },
    ],
    drops: 30,
  });
  assert.deepEqual(
    poe.compatibility.map((c) => c.pass),
    [false, false, false],
  );
  assert.equal(poe.compatible, false);
  assert.match(poe.compatibility[1].detail, /250 W required vs 100 W available/);
});
