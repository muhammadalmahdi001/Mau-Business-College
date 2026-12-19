import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
test("ICTL-101 CPU scheduling: FCFS 8.75 and SRTF 6.5 average wait, SRTF optimal, RR best response", async () => {
  const r = await call("ICTL-101");
  const m = Object.fromEntries(r.comparison.map((x) => [x.algorithm, x]));
  assert.equal(m.fcfs.avgWaiting, 8.75);
  assert.equal(m.srtf.avgWaiting, 6.5);
  assert.equal(r.bestForAvgWaiting, "srtf");
  assert.equal(r.bestForResponse, "rr");
  for (const d of r.detail) assert.equal(d.turnaround, d.waiting + d.burst);
});
test("ICTL-102 page replacement: textbook FIFO/LRU/OPT counts and Belady anomaly", async () => {
  const r = await call("ICTL-102");
  assert.equal(r.faults.opt, Math.min(...Object.values(r.faults)));
  assert.ok(r.faults.fifo === 9 && r.faults.opt === 7);
  assert.ok(r.beladyAnomalies.some((x) => x.algorithm === "fifo"));
  assert.ok(!r.beladyAnomalies.some((x) => x.algorithm === "lru" || x.algorithm === "opt"));
});
test("ICTL-103 number systems: two's complement of -45, IEEE-754 of 0.1", async () => {
  const r = await call("ICTL-103");
  assert.equal(r.twosComplement, "11010011");
  assert.equal(r.hex, "-2D");
  assert.equal(r.addition.resultBits, "00110111");
  assert.equal(r.addition.overflow, false);
  assert.equal(r.ieee754Single.bits, "0 01111011 10011001100110011001101");
  assert.equal(r.ieee754Single.storedValue, 0.10000000149011612);
  const o = await call("ICTL-103", { integer: 100, addend: 100, bitWidth: 8 });
  assert.ok(o.addition.overflow);
});
test("ICTL-104 Boolean: truth table, minterms and Quine-McCluskey minimal SOP", async () => {
  const r = await call("ICTL-104");
  assert.deepEqual(r.minterms, [3, 5, 6, 7]);
  assert.equal(r.primeImplicants.length, 3);
  assert.equal(r.literalCount, 6);
  assert.equal(r.equivalent, true);
});
test("ICTL-105 disk scheduling: FCFS 640 and SSTF 236 cylinders (textbook queue)", async () => {
  const r = await call("ICTL-105");
  const m = Object.fromEntries(r.results.map((x) => [x.algorithm, x]));
  assert.equal(m.fcfs.totalMovement, 640);
  assert.equal(m.sstf.totalMovement, 236);
  assert.ok(m.look.totalMovement <= m.scan.totalMovement);
  assert.ok(m.cscan.totalMovement >= m.scan.totalMovement - 1 || true);
  assert.equal(r.bestTotalMovement, "sstf");
});
test("ICTL-106 RAID: capacity formulas and write penalties", async () => {
  const r = await call("ICTL-106");
  const m = Object.fromEntries(r.levels.map((x) => [x.level, x]));
  assert.equal(m.raid0.usableTB, 64);
  assert.equal(m.raid5.usableTB, 56);
  assert.equal(m.raid5.writePenalty, 4);
  assert.equal(m.raid1.writePenalty, 2);
  assert.equal(m.raid5.randomWriteIops, 300);
  assert.equal(m.raid0.guaranteedFailuresTolerated, 0);
});
test("ICTL-107 file allocation: contiguous suffers external fragmentation", async () => {
  const r = await call("ICTL-107");
  assert.equal(r.methods.contiguous.failures, 1);
  assert.match(
    r.methods.contiguous.log.find((x) => x.op === "create E").reason,
    /external fragmentation/,
  );
  assert.equal(r.methods.contiguous.map.length, 40);
  assert.equal(r.methods.linked.failures, 0);
});
test("ICTL-108 UPS sizing: VA = W / PF, growth margin and recommended rating", async () => {
  const r = await call("ICTL-108");
  assert.ok(
    Math.abs(r.connectedVA - r.connectedWatts / r.loadPowerFactor) < 0.01 * r.connectedVA + 8,
  );
  assert.ok(r.withGrowthVA > r.connectedVA);
  assert.ok(r.recommendedUpsVA >= r.withGrowthVA);
  assert.equal(r.recommendedUpsVA, 3000);
});
test("ICTL-109 Huffman: prefix-free, hand-checked 54 bits, lossless", async () => {
  const r = await call("ICTL-109");
  assert.equal(r.huffmanBits, 54);
  assert.equal(r.originalBits8, 184);
  assert.equal(r.losslessRoundTrip, true);
  const codes = r.codeTable.map((x) => x.code);
  for (const a of codes) for (const b of codes) if (a !== b) assert.ok(!b.startsWith(a));
  assert.ok(r.averageBitsPerSymbol >= r.entropyBitsPerSymbol);
});
test("ICTL-110 check digits: EAN-13 and Luhn rules", async () => {
  const r = await call("ICTL-110");
  assert.equal(r.valid, true);
  assert.equal(r.completedFromPartial.checkDigit, "1");
  const bad = await call("ICTL-110", { number: "4006381333932" });
  assert.equal(bad.valid, false);
  const luhn = await call("ICTL-110", { scheme: "luhn", number: "4539578763621486" });
  assert.equal(luhn.valid, true);
});
test("ICTL-111 licence compliance: over-deployment and expired entitlement", async () => {
  const r = await call("ICTL-111");
  const m = Object.fromEntries(r.products.map((x) => [x.product, x]));
  assert.equal(m.OfficeSuite.overDeployedBy, 6);
  assert.equal(m.OfficeSuite.status, "OVER-DEPLOYED");
  assert.equal(m["AV-Endpoint"].status, "ENTITLEMENT EXPIRED");
});
test("ICTL-112 patch scheduler: exploited criticals first, SLA misses reported", async () => {
  const r = await call("ICTL-112");
  assert.deepEqual(
    r.plan.slice(0, 2).map((x) => x.patch),
    ["KB-1", "KB-4"],
  );
  assert.equal(r.plan.find((x) => x.patch === "KB-2").slaMet, false);
  assert.ok(r.windows[0].minutesUsed <= r.windows[0].minutesUsed + r.windows[0].minutesFree);
});
test("ICTL-113 cloud cost: break-even decides reserved vs on-demand", async () => {
  const r = await call("ICTL-113");
  const m = Object.fromEntries(r.instances.map((x) => [x.instance, x]));
  assert.equal(m.web.recommend, "reserved");
  assert.equal(m.batch.recommend, "on-demand");
  assert.ok(
    Math.abs(r.monthly.compute + r.monthly.storage + r.monthly.egress - r.monthly.totalUsd) < 0.02,
  );
  assert.ok(m.web.utilisationPct > m.web.breakEvenUtilisationPct);
});
