import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { call } from "./helpers.mjs";
test("CYB-101 hashes match Node crypto; avalanche near 50%", async () => {
  const r = await call("CYB-101"),
    t = "Transfer KES 5,000 to account 12345";
  for (const a of ["md5", "sha1", "sha256", "sha512"])
    assert.equal(r.digests[a], crypto.createHash(a).update(t).digest("hex"));
  assert.equal(r.hmacSha256, crypto.createHmac("sha256", "lab-secret").update(t).digest("hex"));
  for (const x of r.avalanche)
    assert.ok(x.changedPct > 35 && x.changedPct < 65, `${x.algorithm} ${x.changedPct}`);
});
test("CYB-102 Vigenere cryptanalysis recovers the key by index of coincidence", async () => {
  const r = await call("CYB-102");
  assert.equal(r.recoveredKey, "LAB");
  assert.equal(r.estimatedKeyLength, 3);
  assert.match(r.plaintextPreview, /^THENETWORKENGINEER/);
});
test("CYB-103 password entropy: patterns reduce effective entropy and crack time is ordered", async () => {
  const r = await call("CYB-103");
  assert.ok(r.effectiveEntropyBits < r.naiveEntropyBits / 2);
  assert.equal(r.rating, "VERY WEAK");
  assert.ok(r.patternsFound.length >= 2);
  const strong = await call("CYB-103", { password: "vK9#qL2$wZ7!pR4@xM8%" });
  assert.ok(strong.effectiveEntropyBits > 100);
  assert.notEqual(strong.rating, "VERY WEAK");
});
test("CYB-104 RSA: n=p*q, e*d=1 mod phi, round trip, signature, tamper, factoring", async () => {
  const r = await call("CYB-104"),
    p = BigInt(r.primes.p),
    q = BigInt(r.primes.q),
    n = BigInt(r.publicKey.n),
    phi = (p - 1n) * (q - 1n);
  assert.equal(p * q, n);
  assert.equal(phi.toString(), r.privateKey.phi);
  assert.equal((BigInt(r.publicKey.e) * BigInt(r.privateKey.d)) % phi, 1n);
  assert.equal(r.decrypted, "PAY 500");
  assert.equal(r.signatureValid, true);
  assert.equal(r.tamperedMessageVerifies, false);
  assert.ok(r.factoringAttack.privateKeyRecoverable);
});
test("CYB-105 Diffie-Hellman agrees; man-in-the-middle splits the key", async () => {
  const r = await call("CYB-105");
  assert.equal(r.honestExchange.agree, true);
  assert.equal(r.honestExchange.aliceSecret, r.honestExchange.bobSecret);
  assert.equal(r.mitm.endToEndKeyShared, false);
  assert.notEqual(r.mitm.malloryWithAlice, r.mitm.malloryWithBob);
  assert.equal(r.discreteLogBruteForce.matchesAlicePrivate, true);
});
test("CYB-106 JWT inspector: weak secret is critical, long lifetime flagged", async () => {
  const r = await call("CYB-106");
  assert.equal(r.signatureValid, true);
  assert.equal(r.issues[0].severity, "CRITICAL");
  assert.ok(r.issues.some((x) => /lifetime/.test(x.issue)));
  assert.ok(r.issues.some((x) => /aud/.test(x.issue)));
});
test("CYB-107 security headers: weak HSTS, unsafe-inline CSP and CORS misconfig lower the grade", async () => {
  const r = await call("CYB-107");
  assert.equal(r.grade, "F");
  const h = r.findings.map((x) => x.header);
  assert.ok(
    h.includes("Strict-Transport-Security") &&
      h.includes("Content-Security-Policy") &&
      h.includes("CORS"),
  );
  assert.ok(r.scorePct < 60);
});
test("CYB-108 phishing analyser: lookalike domain, auth failures, link mismatch", async () => {
  const r = await call("CYB-108");
  assert.equal(r.score, 100);
  assert.match(r.verdict, /PHISHING/);
  const ev = r.evidence.map((x) => x.evidence).join("|");
  assert.match(ev, /imitates college\.ac\.ke/);
  assert.match(ev, /SPF failed/);
  assert.match(ev, /actually goes to co11ege-portal\.xyz/);
});
test("CYB-109 flow threat hunting finds each implanted behaviour exactly once", async () => {
  const r = await call("CYB-109");
  const t = r.detections.map((x) => `${x.type}:${x.source}`).sort();
  assert.deepEqual(t, [
    "BEACONING:10.0.0.23",
    "HOST SWEEP:10.0.0.77",
    "PORT SCAN:10.0.0.66",
    "POSSIBLE EXFILTRATION:10.0.0.31",
  ]);
  assert.equal(r.flowsAnalysed, 806);
});
test("CYB-110 RBAC: effective permissions, denial and separation-of-duties violation", async () => {
  const r = await call("CYB-110");
  assert.ok(r.effectivePermissions.amina.includes("payment.release"));
  assert.equal(r.decisions[0].decision, "DENY");
  assert.equal(r.sodViolations[0].user, "amina");
  assert.deepEqual(r.sodViolations[0].via, ["accountant", "cashier"]);
});
test("CYB-111 STRIDE: each element gets applicable categories; risk = likelihood x impact", async () => {
  const r = await call("CYB-111");
  assert.equal(r.threatCount, 18);
  for (const x of r.topRisks)
    assert.equal(x.riskScore, x.likelihood * x.impact + (x.crossesTrustBoundary ? 3 : 0));
  assert.ok(r.topRisks[0].riskScore >= r.topRisks.at(-1).riskScore);
});
test("CYB-112 breach clock: 72h deadline in absolute time, hours elapsed/remaining", async () => {
  const r = await call("CYB-112");
  assert.equal(r.regulatorDeadline, "2026-10-27T05:30:00.000Z");
  assert.equal(r.hoursElapsed, 30.5);
  assert.equal(r.hoursRemaining, 41.5);
  const late = await call("CYB-112", { now: "2026-10-28T15:00:00+03:00" });
  assert.match(late.status, /OVERDUE|BREACH|LATE/i);
  const short = await call("CYB-112", { regulatorWindowHours: 24 });
  assert.ok(short.hoursRemaining < 0);
});
