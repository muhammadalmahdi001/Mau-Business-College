import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
test("IPL-101 OSPF: ECMP to R4, then single path after the R2-R4 failure", async () => {
  const r = await call("IPL-101");
  const t = Object.fromEntries(r.routingTable.map((x) => [x.destination, x]));
  assert.equal(t.R4.cost, 200);
  assert.deepEqual(t.R4.nextHops, ["R2", "R3"]);
  assert.equal(t.R5.cost, 350);
  assert.deepEqual(r.afterFailure.routingTable.find((x) => x.destination === "R4").nextHops, [
    "R3",
  ]);
});
test("IPL-102 STP elects the lowest bridge ID and blocks exactly the redundant links", async () => {
  const r = await call("IPL-102");
  assert.equal(r.rootBridge, "SW4");
  assert.equal(r.rootPathCost.SW2, 38);
  assert.equal(r.blockedLinks.length, 2);
  assert.equal(r.forwardingLinks, 3);
  assert.equal(r.loopFree, true);
});
test("IPL-103 route summarisation: exact aggregates and over-summarisation maths", async () => {
  const r = await call("IPL-103");
  assert.deepEqual(r.exactAggregates, ["192.168.0.0/22", "192.168.4.0/25", "192.168.6.0/24"]);
  assert.equal(r.singleSummary, "192.168.0.0/21");
  assert.equal(r.addressesOwned + r.overSummarisedAddresses, r.addressesInSummary);
  assert.equal(r.overSummarisedAddresses, 640);
});
test("IPL-104 ACL generator finds shadowed conflicts and duplicates", async () => {
  const r = await call("IPL-104");
  assert.ok(r.findings.some((x) => x.rule === 3 && x.type === "SHADOWED-CONFLICT" && x.by === 2));
  assert.ok(r.findings.some((x) => x.rule === 5 && x.type === "DUPLICATE"));
  assert.equal(r.clean, false);
  assert.match(r.config, /ip access-list extended/);
});
test("IPL-105 ECMP hash: all flows placed, fairness in (0,1], elephant flow identified", async () => {
  const r = await call("IPL-105");
  assert.equal(
    r.perLink.reduce((a, b) => a + b.flows, 0),
    400,
  );
  assert.ok(r.jainFairness > 0.25 && r.jainFairness < 1);
  assert.equal(r.elephantOnLink, 1);
  assert.ok(Math.abs(r.perLink.reduce((a, b) => a + b.loadMbps, 0) - r.totalMbps) < 0.5);
});
test("IPL-106 TCP: bandwidth-delay product and slow start doubling", async () => {
  const r = await call("IPL-106");
  assert.equal(r.bdpBytes, 200000);
  assert.deepEqual(
    r.tahoe.slice(0, 5).map((x) => x.cwnd),
    [1, 2, 4, 8, 16],
  );
  assert.equal(r.tahoe[4].phase, "congestion-avoidance");
  assert.ok(r.renoAvgMbps > r.tahoeAvgMbps);
});
test("IPL-107 QoS: priority protects voice, DRR keeps it bounded; bulk queues under congestion", async () => {
  const r = await call("IPL-107");
  assert.equal(r.congested, true);
  const v = r.comparison.find((x) => x.class === "voice");
  assert.ok(v.maxDelayPriorityMs < v.maxDelayDrrMs);
  assert.ok(r.comparison.find((x) => x.class === "bulk").maxDelayPriorityMs > 100);
  const light = await call("IPL-107", { linkKbps: 20000 });
  assert.equal(light.congested, false);
  assert.ok(light.comparison.every((x) => x.maxDelayPriorityMs < 5));
});
test("IPL-108 fibre budget: loss sum, received power and margin", async () => {
  const r = await call("IPL-108");
  const b = r.lossBreakdownDb;
  assert.ok(Math.abs(b.fibre + b.connectors + b.splices - b.total) < 0.01);
  assert.ok(Math.abs(r.marginDb - (r.powerBudgetDb - b.total)) < 0.01);
  assert.equal(r.status, "PASS");
  const far = await call("IPL-108", { lengthKm: 80 });
  assert.notEqual(far.status, "PASS");
});
test("IPL-109 topology analyser: SPOFs, critical links and shortest path", async () => {
  const r = await call("IPL-109");
  assert.equal(r.components, 1);
  assert.deepEqual(r.singlePointsOfFailure, ["CORE1", "SW1", "SW2"]);
  assert.ok(r.criticalLinks.includes("CORE1-FW1"));
  assert.equal(r.path.hops, 3);
  assert.deepEqual(r.path.route, ["PC1", "SW1", "CORE1", "FW1"]);
  assert.equal(r.redundancy, "WEAK");
});
test("IPL-110 ARP simulator: cache hit, expiry and duplicate-IP detection", async () => {
  const r = await call("IPL-110");
  assert.equal(r.log[0].arp, "cache MISS");
  assert.equal(r.log[1].arp, "cache HIT");
  assert.match(r.log[3].arp, /expired/);
  assert.match(r.log[0].warning, /different MACs/);
});
test("IPL-111 availability: series multiplies, parallel redundancy improves", async () => {
  const r = await call("IPL-111");
  assert.ok(Math.abs(r.systemAvailabilityPct - 99.5 * 0.9995 * (1 - 0.00016 ** 2)) < 0.001);
  assert.equal(r.slaMet, false);
  assert.equal(r.weakestTopLevelBlock, "ISP link A");
  assert.ok(r.systemAvailabilityPct < 99.5);
});
test("IPL-112 IPAM audit: overlap, duplicate IP and gateway outside subnet", async () => {
  const r = await call("IPL-112");
  const p = r.issues.map((x) => x.problem).join("|");
  assert.match(p, /overlap/);
  assert.match(p, /duplicate IP 10.20.4.10/);
  assert.match(p, /gateway 10.20.2.1 is outside/);
  assert.equal(r.errors, 3);
  assert.equal(r.parentSize, 65536);
});
test("IPL-113 PoE budget: port count and oversubscription denial", async () => {
  const r = await call("IPL-113");
  assert.equal(r.portsNeeded, 45);
  assert.equal(r.portShortfall, 0);
  assert.equal(r.classBasedFits, false);
  assert.ok(r.measuredW > r.budgetW);
  assert.ok(r.deniedWhenOversubscribed.length >= 1);
});
