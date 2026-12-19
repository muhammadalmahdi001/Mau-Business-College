import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
test("IPL-003 subnet maths", async () => {
  const r = await call("IPL-003", { cidr: "172.16.35.77/20", newPrefix: 22 });
  assert.equal(r.network, "172.16.32.0");
  assert.equal(r.broadcast, "172.16.47.255");
  assert.equal(r.usableHosts, 4094);
  assert.equal(r.subnetCount, 4);
  assert.equal(r.subnets[1].cidr, "172.16.36.0/22");
  assert.equal(r.private, true);
});
test("IPL-003 /31 and /32", async () => {
  assert.equal((await call("IPL-003", { cidr: "10.0.0.0/31", newPrefix: 0 })).usableHosts, 2);
  assert.equal((await call("IPL-003", { cidr: "10.0.0.5/32", newPrefix: 0 })).usableHosts, 1);
});
test("IPL-004 IPv6 compress/expand/EUI-64", async () => {
  const r = await call("IPL-004", {
    address: "2001:0db8:0000:0000:0000:ff00:0042:8329",
    prefix: 48,
    mac: "00:1A:2B:3C:4D:5E",
  });
  assert.equal(r.compressed, "2001:db8::ff00:42:8329");
  assert.equal(r.network, "2001:db8::/48");
  assert.equal(r.subnets64, "65536");
  assert.equal(r.eui64InterfaceId, "21a:2bff:fe3c:4d5e");
});
test("IPL-015 VLSM allocation is aligned, non-overlapping and efficient", async () => {
  const r = await call("IPL-015");
  assert.deepEqual(
    r.allocations.map((a) => a.subnet),
    [
      "192.168.100.0/25",
      "192.168.100.128/26",
      "192.168.100.192/27",
      "192.168.100.224/28",
      "192.168.100.240/30",
    ],
  );
  assert.ok(r.feasible);
  const big = await call("IPL-015", { requirements: [{ name: "X", hosts: 300 }] });
  assert.equal(big.feasible, false);
});
test("IPL-007 longest prefix, then AD, then metric", async () => {
  const r = await call("IPL-007");
  assert.equal(r.selected[0].via, "192.168.1.4");
});
test("IPL-008 traces path and detects missing return route", async () => {
  const ok = await call("IPL-008");
  assert.deepEqual(ok.forward.path, ["R1", "R2", "R3"]);
  assert.equal(ok.forward.reached, true);
  const bad = await call("IPL-008", {
    routers: {
      R1: {
        interfaces: { g: "10.0.0.1/30" },
        routes: [{ prefix: "0.0.0.0/0", nextHop: "10.0.0.2" }],
      },
      R2: {
        interfaces: { g: "10.0.0.2/30" },
        routes: [{ prefix: "0.0.0.0/0", nextHop: "10.0.0.1" }],
      },
    },
    src: "R1",
    dest: "8.8.8.8",
  });
  assert.equal(bad.forward.reached, false);
  assert.match(bad.forward.verdict, /loop/i);
});
test("IPL-013 ACL first-match, implicit deny and shadow detection", async () => {
  const r = await call("IPL-013");
  assert.deepEqual(
    r.results.map((x) => x.decision),
    ["permit", "permit", "permit"],
  );
  assert.ok(r.warnings.some((w) => w.rule === 2 && /shadowed/.test(w.issue)));
  const imp = await call("IPL-013", {
    rules: [{ action: "permit", proto: "tcp", src: "10.0.0.0/8", dst: "any", dport: 80 }],
    packets: [{ proto: "tcp", src: "1.1.1.1", dst: "2.2.2.2", dport: 80 }],
  });
  assert.equal(imp.results[0].matchedRule, "implicit deny");
});
test("IPL-009 count-to-infinity without split horizon, none with", async () => {
  const a = await call("IPL-009", { splitHorizon: 0 }),
    b = await call("IPL-009", { splitHorizon: 1 });
  assert.ok(a.phases[1].rounds > 10);
  assert.equal(b.phases[1].countToInfinity, false);
});
test("IPL-006 learning switch floods then forwards and flags MAC move", async () => {
  const r = await call("IPL-006");
  assert.match(r.steps[0].action, /flood/);
  assert.equal(r.steps[1].action, "forward");
  assert.ok(r.steps[3].notes.some((n) => /MAC MOVE/.test(n)));
});
test("IPL-010 DHCP exhausts pool and honours reservation", async () => {
  const r = await call("IPL-010");
  assert.ok(r.exhaustedEvents >= 1);
  assert.ok(r.log.some((l) => l.reserved && l.ip === "192.168.50.7"));
});
test("IPL-011 DNS CNAME loop, NXDOMAIN, wildcard and zone issues", async () => {
  const r = await call("IPL-011");
  assert.equal(r.answers[0].answers[0], "10.0.0.10");
  assert.equal(r.answers[1].answers[0], "10.0.5.5");
  assert.equal(r.answers[2].rcode, "SERVFAIL");
  assert.equal(r.answers[4].rcode, "NXDOMAIN");
  assert.ok(r.zoneIssues.some((x) => /MX target/.test(x)));
  assert.ok(r.zoneIssues.some((x) => /cannot coexist/.test(x)));
});
test("IPL-012 PAT exhaustion and timeout", async () => {
  const r = await call("IPL-012");
  assert.ok(r.log.some((l) => /exhausted/.test(l.result)));
  assert.ok(r.log.some((l) => l.event === "timeout"));
});
test("IPL-020 console emulator enforces modes and rejects invalid input", async () => {
  const r = await call("IPL-020");
  assert.equal(r.state.host, "EDGE1");
  assert.ok(r.transcript.at(-1).out.startsWith("% Invalid"));
  const wrong = await call("IPL-020", { commands: "configure terminal" });
  assert.match(wrong.transcript[0].out, /Invalid/);
});
test("IPL-025 wire map: split pair detected, crossover recognised, open reported", async () => {
  const split = await call("IPL-025", { wiremap: [1, 2, 3, 4, 5, 7, 6, 8] });
  assert.ok(split.faults.some((f) => f.type === "SPLIT_PAIR"));
  const sp = await call("IPL-025", { wiremap: [1, 3, 2, 4, 5, 6, 7, 8] });
  assert.ok(sp.faults.some((f) => f.type === "SPLIT_PAIR"));
  const x = await call("IPL-025", { wiremap: [3, 6, 1, 4, 5, 2, 7, 8] });
  assert.match(x.classification, /Crossover/);
  const open = await call("IPL-025", { wiremap: [1, 2, 3, null, 5, 6, 7, 8] });
  assert.ok(open.faults.some((f) => f.type === "OPEN"));
});
test("IPL-026 down link makes dst unreachable and names the link", async () => {
  const r = await call("IPL-026");
  assert.equal(r.reachable, true);
  const d = await call("IPL-026", {
    links: [
      { a: "PC1", b: "SW1", ms: 1 },
      { a: "SW1", b: "R1", ms: 1, up: false },
      { a: "R1", b: "SRV", ms: 1 },
    ],
    dst: "SRV",
  });
  assert.equal(d.reachable, false);
  assert.ok(d.suspectDownLinks.includes("SW1 — R1"));
});
test("IPL-035 faults are deterministic per seed; key is trainer-only", async () => {
  const a = await call("IPL-035", { seed: "s1" }),
    b = await call("IPL-035", { seed: "s1" }),
    c = await call("IPL-035", { seed: "other" });
  assert.equal(a.faultyConfig, b.faultyConfig);
  assert.notEqual(a.faultyConfig, c.faultyConfig);
  const { ctxFor, mkStore } = await import("./helpers.mjs");
  await assert.rejects(
    () => call("IPL-035", { revealKey: 1 }, ctxFor(mkStore(), "student1", "student")),
    (e) => e.status === 403,
  );
  const t = await call("IPL-035", { revealKey: 1, seed: "s1" }, ctxFor(mkStore(), "t", "trainer"));
  assert.ok(t.answerKey.length >= 1);
});
test("IPL-034 acceptance test runner marks failures", async () => {
  const r = await call("IPL-034");
  assert.equal(r.summary.accepted, false);
  assert.equal(r.results.find((x) => x.id === "AT-01").pass, true);
});
