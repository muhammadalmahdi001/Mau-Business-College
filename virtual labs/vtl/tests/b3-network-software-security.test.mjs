import test from "node:test";
import assert from "node:assert/strict";
import { call, mkStore, ctxFor } from "./helpers.mjs";
import { erlangB } from "../services/iplab/IPL-206.mjs";
import { hotp } from "../services/cyblab/CYB-201.mjs";
import { crc32 } from "../core/lib/crc.mjs";
const rejects = async (id, over, re) => {
  await assert.rejects(() => call(id, over), re);
};
// ---------------- IPLAB ----------------
test("IPL-201 IPv6: RFC 5952 compression, subnet plan, EUI-64 link-local and solicited-node", async () => {
  const r = await call("IPL-201");
  assert.equal(r.canonical, "2001:db8::ff00:42:8329");
  assert.equal(r.expanded, "2001:0db8:0000:0000:0000:ff00:0042:8329");
  assert.equal(r.classification, "documentation");
  assert.equal(r.subnetCount, "16");
  assert.equal(r.subnets[0].network, "2001:db8:abcd::/52");
  assert.equal(r.subnets[1].network, "2001:db8:abcd:1000::/52");
  assert.equal(r.eui64.linkLocal, "fe80::225:96ff:fe12:3456");
  assert.equal(r.solicitedNodeMulticast, "ff02::1:ff42:8329");
  assert.equal((await call("IPL-201", { address: "::1" })).classification, "loopback");
  assert.equal((await call("IPL-201", { address: "1:0:0:2:0:0:0:3" })).canonical, "1:0:0:2::3");
  await rejects("IPL-201", { address: "2001:::1" }, /Invalid IPv6/);
});
test("IPL-202 BGP: MED decides among same-AS paths, unreachable next hop removed first", async () => {
  const r = await call("IPL-202"),
    a = r.decisions.find((d) => d.prefix === "41.89.0.0/16"),
    b = r.decisions.find((d) => d.prefix === "196.200.0.0/16");
  assert.equal(a.best, "ISP-C");
  assert.equal(a.decidedBy, "lowest MED (same neighbouring AS only)");
  assert.ok(a.trace.some((t) => t.step === "shortest AS path" && t.eliminated.includes("ISP-B")));
  assert.equal(b.best, "IBGP-R2");
  assert.equal(b.decidedBy, "next hop unreachable");
});
test("IPL-203 Ethernet: CRC-32 check value, padding to 64 bytes, VLAN TCI and corruption detection", async () => {
  const r = await call("IPL-203");
  assert.equal(r.crc32Of_123456789, "cbf43926");
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  assert.equal(r.vlanTag.tciHex, "a014");
  assert.equal(r.frameBytes, 64);
  assert.equal(r.padBytes, 33);
  assert.equal(r.fcsValid, true);
  assert.equal(r.corruption.receiverAccepts, false);
  const u = await call("IPL-203", { vlanId: 0, flipBit: -1 });
  assert.equal(u.frameBytes, 64);
  assert.equal(u.padBytes, 37);
  assert.equal(u.vlanTag, null);
  assert.equal(u.corruption, undefined);
});
test("IPL-204 EIGRP: metric formula, successor and feasibility condition", async () => {
  const one = await call("IPL-204", {
    paths: [
      { via: "X", linkBwKbps: 10000, linkDelayUsec: 600, nbrMinBwKbps: 10000, nbrDelayUsec: 400 },
    ],
  });
  assert.equal(one.feasibleDistance, 281600);
  const r = await call("IPL-204");
  assert.equal(r.successor, "R2");
  assert.equal(r.feasibleDistance, 33280);
  assert.match(r.paths.find((p) => p.via === "R3").role, /not feasible/);
  assert.ok(r.paths.find((p) => p.via === "R3").reportedDistance >= 33280);
  await rejects("IPL-204", { k: [1, 0] }, /five non-negative/);
});
test("IPL-205 link budget: free-space path loss and RSSI at 100 m on 2437 MHz", async () => {
  const r = await call("IPL-205");
  assert.equal(r.fsplAtDistanceDb, 80.18);
  assert.equal(r.eirpDbm, 22);
  assert.equal(r.rssiAtDistanceDbm, -58.2);
  assert.equal(r.bestUsableRate, "54 Mbps");
  assert.ok(r.rates[0].maxRangeM < r.rates[3].maxRangeM);
  const far = await call("IPL-205", { distanceM: 5000 });
  assert.match(far.bestUsableRate, /unusable/);
});
test("IPL-206 Erlang-B: recursion matches closed form, 10 E needs 18 trunks at 1%", async () => {
  assert.ok(Math.abs(erlangB(2, 3) - 8 / 6 / (1 + 2 + 2 + 8 / 6)) < 1e-12);
  assert.equal(erlangB(1, 1), 0.5);
  const r = await call("IPL-206");
  assert.equal(r.offeredErlangs, 10);
  assert.equal(r.trunksNeededForTarget, 18);
  assert.ok(r.blockingProbabilityPct > 11.9 && r.blockingProbabilityPct < 12.1);
  assert.ok(r.maxTrafficAtTargetErlangs < 12 * 0.9);
});
test("IPL-207 IPv4: header checksum b861, fragment offsets/MF, DF drops, lost fragment kills datagram", async () => {
  const r = await call("IPL-207");
  assert.equal(r.headerChecksumComputedHex, "b861");
  assert.equal(r.headerChecksumValid, true);
  assert.deepEqual(
    r.fragments.map((x) => x.offsetUnits),
    [0, 185, 370],
  );
  assert.deepEqual(
    r.fragments.map((x) => x.mf),
    [1, 1, 0],
  );
  assert.equal(r.fragments[2].totalLength, 1040);
  assert.equal(r.reassembly.complete, true);
  const lost = await call("IPL-207", { lostFragments: [2] });
  assert.equal(lost.reassembly.complete, false);
  assert.deepEqual(lost.reassembly.missingByteRanges, ["1480-2959"]);
  const df = await call("IPL-207", { df: 1 });
  assert.equal(df.fragmentCount, 0);
  assert.match(df.note, /ICMP type 3 code 4/);
});
test("IPL-208 policer vs shaper: burst beyond CBS dropped by policer, delayed by shaper", async () => {
  const r = await call("IPL-208");
  assert.deepEqual(
    r.policer.verdicts.slice(0, 3).map((v) => v.verdict),
    ["conform", "conform", "drop"],
  );
  const third = r.shaper.verdicts[2];
  assert.ok(third.delayMs > 100 && third.verdict === "delayed");
  assert.ok(r.shaper.maxDelayMs >= third.delayMs);
  assert.ok(r.policer.droppedBytes > 0);
});
test("IPL-209 NTP: offset and delay from four timestamps, drift in ppm, server ranking", async () => {
  const r = await call("IPL-209");
  assert.equal(r.samples[0].offsetMs, 50);
  assert.equal(r.samples[0].delayMs, 24);
  assert.equal(r.selected, "ntp-a");
  const a = r.servers.find((s) => s.server === "ntp-a");
  assert.ok(a.driftPpm > 300 && a.driftPpm < 450);
  await rejects(
    "IPL-209",
    {
      samples: [
        { server: "x", t0: 10, t1: 5, t2: 4, t3: 1 },
        { server: "x", t0: 1, t1: 1, t2: 1, t3: 1 },
      ],
    },
    /inconsistent/,
  );
});
// ---------------- SDLAB ----------------
test("SDL-201 expression parser: precedence, right-associative power, unary minus, errors with positions", async () => {
  assert.equal((await call("SDL-201", { expression: "2+3*4", vars: {} })).value, 14);
  assert.equal((await call("SDL-201", { expression: "2^3^2", vars: {} })).value, 512);
  assert.equal((await call("SDL-201", { expression: "-2^2", vars: {} })).value, -4);
  const r = await call("SDL-201");
  assert.ok(Math.abs(r.value - -0.25) < 1e-12);
  assert.equal(r.rpn, "2 2 ^ neg x 3 max/2 4 1 - * 16 sqrt/1 / +");
  assert.equal(r.folded, "(-4 + ((max(x, 3) * 3) / 4))");
  await rejects("SDL-201", { expression: "(1+2" }, /Expected "\)"/);
  await rejects("SDL-201", { expression: "1/0", vars: {} }, /division by zero/);
  await rejects("SDL-201", { expression: "foo(1)", vars: {} }, /Unknown function/);
  await rejects("SDL-201", { expression: "2 $ 3", vars: {} }, /position 2/);
  await rejects("SDL-201", { expression: "max(1)", vars: {} }, /takes 2 argument/);
});
test("SDL-202 graph lab: shortest path 13, MST 13 by Kruskal and Prim, negative cycle detected", async () => {
  const r = await call("SDL-202");
  assert.equal(r.dijkstra.find((x) => x.to === "F").dist, 13);
  assert.equal(r.dijkstra.find((x) => x.to === "F").path, "A→C→B→D→E→F");
  assert.equal(r.floydWarshall.A.F, 13);
  assert.equal(r.mst.kruskalTotal, 13);
  assert.equal(r.mst.primTotal, 13);
  assert.equal(r.mst.agree, true);
  const neg = await call("SDL-202", {
    directed: "yes",
    edges: [
      ["A", "B", 1],
      ["B", "C", -3],
      ["C", "A", 1],
    ],
  });
  assert.equal(neg.bellmanFord.negativeCycleReachable, true);
  assert.match(neg.dijkstra, /negative/);
});
test("SDL-203 hash table: every key stored, load factor, probe counts at least one", async () => {
  const r = await call("SDL-203");
  assert.equal(r.loadFactor, 0.769);
  assert.equal(
    r.chaining.buckets
      .join(",")
      .split(",")
      .filter((x) => x !== "·").length,
    10,
  );
  for (const k of ["linearProbing", "quadraticProbing", "doubleHashing"]) {
    const t = r[k];
    assert.equal(t.table.filter((x) => x !== "·").length + t.failedInsertions.length, 10, k);
    assert.ok(t.avgInsertProbes >= 1, k);
  }
  const full = await call("SDL-203", { size: 3, keys: ["a", "b", "c", "d"] });
  assert.ok(full.linearProbing.failedInsertions.length === 1);
});
test("SDL-204 AVL: first rotation on 10,20,30 is RR, height stays logarithmic, in-order sorted", async () => {
  const r = await call("SDL-204");
  assert.equal(r.rotations[0].case, "RR");
  assert.ok(r.avlHeight < r.plainBstHeight);
  assert.deepEqual(r.inOrder, [3, 4, 5, 10, 20, 25, 30, 40, 50]);
  assert.ok(r.maxAbsBalanceFactor <= 1);
  const seq = await call("SDL-204", { keys: Array.from({ length: 64 }, (_, k) => k + 1) });
  assert.equal(seq.plainBstHeight, 64);
  assert.ok(seq.avlHeight <= 7);
  const lr = await call("SDL-204", { keys: [30, 10, 20] });
  assert.equal(lr.rotations[0].case, "LR");
});
test("SDL-205 encoding: UTF-8 length, round trip, mojibake and invalid-sequence detection", async () => {
  const r = await call("SDL-205");
  assert.equal(r.codePoints, 16);
  assert.equal(r.utf8Bytes, 22);
  assert.equal(r.utf16CodeUnits, 17);
  assert.equal(r.base64RoundTrip, true);
  assert.equal(r.table[3].utf8Bytes, "c3 a9");
  assert.ok(r.mojibakeVisible);
  assert.equal(r.decodeCheck.valid, false);
  assert.equal(r.decodeCheck.errors[0].at, 0);
  const ok = await call("SDL-205", { text: "A€😀", hexToDecode: "41 e2 82 ac f0 9f 98 80" });
  assert.equal(ok.utf8Bytes, 8);
  assert.equal(ok.decodeCheck.valid, true);
  assert.equal(ok.table[2].surrogatePair, true);
});
test("SDL-206 conventional commits: breaking change bumps major, pre-1.0 rule, invalid commits listed", async () => {
  const r = await call("SDL-206");
  assert.equal(r.next, "2.0.0");
  assert.equal(r.bump, "major");
  assert.equal(r.invalid.length, 2);
  assert.ok(r.changelog.Features.some((x) => /SSO/.test(x)));
  const z = await call("SDL-206", { current: "0.3.1", commits: ["feat!: new api"] });
  assert.equal(z.next, "0.4.0");
  const p = await call("SDL-206", { current: "1.2.3", commits: ["fix: typo", "perf: faster"] });
  assert.equal(p.next, "1.2.4");
  const none = await call("SDL-206", { current: "1.2.3", commits: ["docs: readme"] });
  assert.equal(none.bump, "none");
});
test("SDL-207 query planner: pages, fan-out, B-tree height and index vs scan break-even", async () => {
  const r = await call("SDL-207");
  assert.equal(r.rowsPerPage, 40);
  assert.equal(r.tablePages, 50000);
  assert.equal(r.indexFanout, 512);
  assert.equal(r.btreeHeight, 3);
  assert.equal(r.cheapest, "Clustered index range scan");
  const hi = await call("SDL-207", { selectivityPct: 60 });
  const cost = (n) => hi.plans.find((p) => p.plan === n).cost;
  assert.ok(cost("Unclustered index + heap fetches") > cost("Full table scan"));
  assert.equal(hi.cheapest, "Clustered index range scan");
  assert.ok(hi.breakEvenSelectivityPctForUnclusteredIndex < 60);
  assert.ok(r.breakEvenSelectivityPctForUnclusteredIndex > 0.1);
});
test("SDL-208 allocators: coalescing merges adjacent holes, strategies compared on one script", async () => {
  const r = await call("SDL-208");
  assert.equal(r.results.length, 4);
  const ff = r.results.find((x) => x.strategy === "first-fit");
  assert.match(ff.log[5].result, /650\+350/);
  assert.equal(ff.failedAllocations, 1);
  for (const x of r.results) assert.equal(x.log.length, 9);
  assert.ok(r.results.every((x) => x.totalFree + 0 >= 0 && x.largestHole <= x.totalFree));
});
test("SDL-209 race explorer: 20 interleavings, only 2 correct; lock makes all correct", async () => {
  const r = await call("SDL-209");
  assert.equal(r.totalInterleavings, 20);
  assert.equal(r.expectedFinalValue, 2);
  assert.equal(r.raceCondition, true);
  assert.equal(r.outcomes.find((o) => o.finalValue === 2).interleavings, 2);
  assert.equal(r.outcomes.find((o) => o.finalValue === 1).interleavings, 18);
  const l = await call("SDL-209", { lock: "on" });
  assert.equal(l.totalInterleavings, 2);
  assert.equal(l.raceCondition, false);
  const three = await call("SDL-209", {
    threads: [
      ["LOAD", "ADD 1", "STORE"],
      ["LOAD", "ADD 1", "STORE"],
      ["LOAD", "ADD 1", "STORE"],
    ],
  });
  assert.equal(three.totalInterleavings, 1680);
});
test("SDL-210 clone detector: renamed copy-paste found, unrelated code not", async () => {
  const r = await call("SDL-210");
  assert.equal(r.clonePairs.length, 1);
  assert.ok(r.clonePairs[0].similarityPct > 50);
  assert.ok(r.clonePairs[0].fragments.length >= 1);
  const d = await call("SDL-210", {
    files: {
      "x.js": "const a = 1; const b = 2; function f(q) { return q * 7 + b; }",
      "y.py": "import os\nfor i in range(10):\n    print(os.getcwd(), i)\nclass Z:\n    pass",
    },
  });
  assert.equal(d.clonePairs.length, 0);
});
// ---------------- CYBLAB ----------------
test("CYB-201 OTP: RFC 4226 and RFC 6238 vectors, drift detection, replay rule", async () => {
  assert.deepEqual(
    [0, 1, 2].map((c) => hotp(Buffer.from("12345678901234567890"), c)),
    ["755224", "287082", "359152"],
  );
  const r = await call("CYB-201");
  assert.equal(r.totp, "94287082");
  assert.equal(r.hotpAtCounter, "84755224");
  assert.equal(r.submittedAccepted, true);
  assert.equal(r.detectedClockDriftSteps, 0);
  const b32 = (buf) => {
    const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = "",
      o = "";
    for (const x of buf) bits += x.toString(2).padStart(8, "0");
    for (let k = 0; k < bits.length; k += 5)
      o += A[parseInt(bits.slice(k, k + 5).padEnd(5, "0"), 2)];
    return o;
  };
  const s256 = await call("CYB-201", {
    secret: b32(Buffer.from("12345678901234567890123456789012")),
    algorithm: "sha256",
    submittedCode: "46119246",
  });
  assert.equal(s256.totp, "46119246");
  const late = await call("CYB-201", { unixTime: 89, submittedCode: "94287082" });
  assert.equal(late.detectedClockDriftSteps, -1);
  const bad = await call("CYB-201", { submittedCode: "00000000" });
  assert.equal(bad.submittedAccepted, false);
  await rejects("CYB-201", { secret: "abc" }, /Base32/);
});
test("CYB-202 KDF calibrator: iterations scale with target time; attacker years grow with entropy", async () => {
  const a = await call("CYB-202", { targetMs: 100 }),
    b = await call("CYB-202", { targetMs: 1000 });
  assert.ok(
    a.pbkdf2.recommendedIterationsForTarget % 1000 === 0 &&
      a.pbkdf2.recommendedIterationsForTarget >= 1000,
  );
  assert.ok(b.pbkdf2.recommendedIterationsForTarget > a.pbkdf2.recommendedIterationsForTarget * 3);
  assert.equal(a.pbkdf2.owaspMinimumIterations, 600000);
  assert.ok(a.scrypt.measuredMs > 0 && a.scrypt.memoryMiB === 16);
  const lo = await call("CYB-202", { passwordEntropyBits: 30 }),
    hi = await call("CYB-202", { passwordEntropyBits: 60 });
  assert.ok(
    hi.attacker.yearsToCrackOneAccountOnAverage > lo.attacker.yearsToCrackOneAccountOnAverage * 1e6,
  );
});
test("CYB-203 certificate chain: weak SHA-1 intermediate and expiry rejected, valid chain accepted, hostname rules", async () => {
  const r = await call("CYB-203");
  assert.equal(r.verdict, "REJECT");
  assert.ok(r.failures.some((x) => /EXPIRED/.test(x)) && r.failures.some((x) => /sha1/i.test(x)));
  assert.equal(r.hostnameMatches, true);
  const chain = (await call("CYB-203")) && undefined;
  const mk = (over = {}) => [
    {
      subject: "portal.college.example",
      issuer: "ICA",
      notBefore: "2026-01-01",
      notAfter: "2027-01-01",
      isCA: false,
      keyUsage: ["digitalSignature"],
      san: ["portal.college.example", "*.lab.college.example"],
      sigAlg: "sha256WithRSA",
      keyBits: 2048,
    },
    {
      subject: "ICA",
      issuer: "Root",
      notBefore: "2020-01-01",
      notAfter: "2030-01-01",
      isCA: true,
      pathLen: 0,
      keyUsage: ["keyCertSign"],
      sigAlg: "sha256WithRSA",
      keyBits: 2048,
      ...over,
    },
    {
      subject: "Root",
      issuer: "Root",
      notBefore: "2015-01-01",
      notAfter: "2035-01-01",
      isCA: true,
      keyUsage: ["keyCertSign"],
      sigAlg: "sha256WithRSA",
      keyBits: 4096,
    },
  ];
  const ok = await call("CYB-203", { chain: mk(), trustedRoots: ["Root"] });
  assert.equal(ok.verdict, "ACCEPT");
  assert.equal(
    (await call("CYB-203", { chain: mk({ isCA: false }), trustedRoots: ["Root"] })).verdict,
    "REJECT",
  );
  assert.equal((await call("CYB-203", { chain: mk(), trustedRoots: ["Other"] })).verdict, "REJECT");
  const wc = await call("CYB-203", {
    chain: mk(),
    trustedRoots: ["Root"],
    hostname: "a.lab.college.example",
  });
  assert.equal(wc.hostnameMatches, true);
  assert.equal(
    (
      await call("CYB-203", {
        chain: mk(),
        trustedRoots: ["Root"],
        hostname: "a.b.lab.college.example",
      })
    ).hostnameMatches,
    false,
  );
  assert.equal(
    (await call("CYB-203", { chain: mk(), trustedRoots: ["Root"], revoked: ["ICA"] })).verdict,
    "REJECT",
  );
});
test("CYB-204 scan analyser: telnet and SMB score high, advisory match, firewall rules derived from allow-list", async () => {
  const r = await call("CYB-204");
  assert.equal(r.hostsAnalysed, 2);
  const h = r.hosts.find((x) => x.host === "10.0.0.15");
  assert.ok(h.findings.find((x) => x.port === "23/tcp").score >= 9);
  assert.ok(h.findings.some((x) => x.advisory && /upgrade/.test(x.advisory)));
  assert.equal(h.firewallRules[0], "permit tcp any host 10.0.0.15 eq 22");
  assert.equal(h.firewallRules.at(-1), "deny ip any host 10.0.0.15 log");
  const ftp = r.hosts.find((x) => x.host === "10.0.0.20").findings.find((x) => x.port === "21/tcp");
  assert.ok(/backdoor/.test(ftp.advisory));
  assert.equal(r.worstHost, "10.0.0.15");
  await rejects("CYB-204", { scanOutput: "no nmap here" }, /no hosts parsed/);
});
test("CYB-205 LSB steganography: exact extraction, capacity, chi-square separates cover from full embedding", async () => {
  const r = await call("CYB-205");
  assert.equal(r.extractionCorrect, true);
  assert.equal(r.extracted, "meet at lab 3 after class");
  assert.equal(r.capacityBits, 3968);
  assert.ok(r.chiSquareTest.cover.probabilityEmbedded < 0.01);
  assert.ok(r.chiSquareTest.stego.probabilityEmbedded > 0.5);
  assert.ok(r.samplesChanged > 0 && r.psnrDb > 40);
  const short = await call("CYB-205", { fillRemainingWithRandomBits: "no" });
  assert.equal(short.extractionCorrect, true);
  assert.ok(short.samplesChanged < 120);
  await rejects("CYB-205", { coverSamples: 300, message: "x".repeat(50) }, /capacity/);
});
test("CYB-206 quantitative risk: SLE, ALE and ROSI worked by hand", async () => {
  const r = await call("CYB-206");
  const rans = r.threatAnalysis.find((t) => t.threat === "Ransomware");
  assert.equal(rans.sle, 7200000);
  assert.equal(rans.ale, 1080000);
  const b = r.controls.find((c) => /backups/.test(c.control));
  assert.equal(b.aleReduction, 756000);
  assert.equal(b.netAnnualBenefit, 356000);
  assert.equal(b.rosiPct, 89);
  assert.equal(
    r.controls.find((c) => /DLP/.test(c.control)).verdict,
    "COSTS MORE THAN THE RISK IT REMOVES",
  );
  assert.equal(
    r.totalAle,
    r.threatAnalysis.reduce((a, b2) => a + b2.ale, 0),
  );
});
test("CYB-207 blacklist filter is bypassed by case and nesting; output encoding is always safe", async () => {
  const r = await call("CYB-207");
  assert.ok(r.blacklistBypasses >= 3);
  assert.equal(r.htmlEncodingAllSafe, true);
  assert.equal(
    r.results.find((x) => x.payload === "<ScRiPt>alert(1)</ScRiPt>").blacklistBypassed,
    true,
  );
  assert.equal(r.results.find((x) => x.payload === "plain harmless text").blacklistBypassed, false);
  assert.equal(r.results.find((x) => x.payload === "O'Brien").sqlConcatBreaksLiteral, true);
  const ci = await call("CYB-207", { caseSensitive: "no", removeOnce: "no" });
  assert.ok(ci.blacklistBypasses < r.blacklistBypasses);
});
test("CYB-208 PKCE: RFC 7636 test vector and request audit", async () => {
  const r = await call("CYB-208");
  assert.equal(r.computedS256Challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  assert.equal(r.presentedChallengeMatches, true);
  assert.equal(r.codeVerifier === undefined, true);
  assert.equal(r.verifierValid, true);
  assert.equal(r.verifierProblems.length, 0);
  const sh = await call("CYB-208", { codeVerifier: "short" });
  assert.match(sh.verifierProblems[0], /length 5/);
  const bad = await call("CYB-208", {
    codeVerifier: "x".repeat(50),
    request: {
      response_type: "token",
      client_id: "c",
      redirect_uri: "http://evil.example/cb",
      state: "abc",
      code_challenge_method: "plain",
      scope: "openid",
    },
  });
  assert.equal(bad.presentedChallengeMatches, false);
  assert.match(bad.tokenEndpointDecision, /REJECT/);
  for (const w of [/implicit/, /plain/, /state/, /plain http/, /not registered/, /nonce/])
    assert.ok(
      bad.requestIssues.some((x) => w.test(x)),
      String(w),
    );
});
