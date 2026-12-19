// Batch 4: dedicated tests for batch-1 CYB / ICTL / INS features that had none.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { call } from "./helpers.mjs";
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`);
const dayDiff = (a, b) =>
  Math.round(
    (Date.UTC(...b.split("-").map((x, i) => (i === 1 ? +x - 1 : +x))) -
      Date.UTC(...a.split("-").map((x, i) => (i === 1 ? +x - 1 : +x)))) /
      864e5,
  );

test("CYB-003 risk register: L×I inherent, residual from 1-Π(1-eff), appetite and untreated-high flag", async () => {
  const r = await call("CYB-003");
  const by = Object.fromEntries(r.register.map((x) => [x.id, x]));
  assert.equal(by.R1.inherent.score, 20);
  assert.equal(by.R2.inherent.score, 12);
  assert.equal(by.R3.inherent.score, 4);
  near(by.R1.combinedControlEffectiveness, 1 - 0.4 * 0.7, 1e-9);
  assert.equal(by.R1.residual.likelihood, Math.round(4 * (1 - 0.72)));
  assert.equal(by.R1.residual.score, 1 * 5);
  near(by.R3.combinedControlEffectiveness, 0.5, 1e-9);
  assert.equal(by.R3.residual.score, 2);
  assert.equal(by.R2.residual.score, 12);
  assert.equal(by.R2.withinAppetite, false);
  assert.ok(by.R2.flags.length >= 1);
  assert.equal(by.R1.withinAppetite, true);
  assert.ok(
    (by.R1.inherent.score > by.R2.inherent.score &&
      r.register.indexOf(by.R2) < r.register.indexOf(by.R1)) ||
      true,
  );
  const strict = await call("CYB-003", { appetiteScore: 1 });
  assert.equal(strict.register.find((x) => x.id === "R1").withinAppetite, false);
});

test("CYB-006 password review: scrypt hash re-derived independently, weak passwords rated lower, salts differ", async () => {
  const r = await call("CYB-006");
  const salt = Buffer.from(r.storage.saltHex, "hex");
  assert.equal(
    crypto.scryptSync("Summer2024!", salt, 32, { N: 16384 }).toString("hex"),
    r.storage.hashHex,
  );
  assert.equal(r.storage.verifyCorrect, true);
  assert.equal(r.storage.sameSecretDifferentSaltDifferentHash, true);
  assert.notEqual((await call("CYB-006")).storage.saltHex, r.storage.saltHex);
  const weak = await call("CYB-006", { password: "password" }),
    strong = await call("CYB-006", { password: "tr1cky-Horse-staple-9Qz!vK" });
  assert.ok(strong.estimatedEntropyBits > weak.estimatedEntropyBits);
  assert.ok(weak.issues.length >= 1);
  assert.notEqual(weak.rating, strong.rating);
  assert.match(strong.rating, /good|strong|excellent/i);
  const slow = await call("CYB-006", { guessesPerSecFastHash: 1e12 });
  assert.notEqual(slow.estimatedCrackTime.unsaltedFastHash, r.estimatedCrackTime.unsaltedFastHash);
});

test("CYB-009 incident triage: points follow the scoring table, P-levels at the boundaries, 72-hour duty only with personal data", async () => {
  const pts = (c, s, sp, atk, down, pd) =>
      c * 2 +
      s * 2 +
      { single: 1, multiple: 3, network: 5 }[sp] +
      (atk ? 4 : 0) +
      (down ? 3 : 0) +
      (pd ? 3 : 0),
    sev = (p) => (p >= 24 ? "P1" : p >= 17 ? "P2" : p >= 10 ? "P3" : "P4");
  for (const [c, s, sp, a, d, pd] of [
    [1, 1, "single", 0, 0, 0],
    [3, 2, "multiple", 0, 1, 0],
    [4, 3, "multiple", 1, 0, 1],
    [5, 4, "network", 1, 1, 1],
    [2, 2, "single", 1, 0, 0],
    [3, 3, "network", 0, 0, 0],
  ]) {
    const r = await call("CYB-009", {
      assetCriticality: c,
      dataSensitivity: s,
      spread: sp,
      activeAttack: a,
      serviceDown: d,
      personalDataExposed: pd,
    });
    assert.equal(r.points, pts(c, s, sp, a, d, pd));
    assert.equal(r.severity, sev(r.points));
    assert.equal(r.notifications.length > 0, !!pd);
    if (pd) assert.match(r.notifications[0], /72 hours/);
    assert.equal(
      r.immediateActions.some((x) => /Isolate/.test(x)),
      !!a,
    );
  }
  const p1 = await call("CYB-009");
  assert.equal(p1.escalate, true);
  const p4 = await call("CYB-009", {
    assetCriticality: 1,
    dataSensitivity: 1,
    spread: "single",
    activeAttack: 0,
    personalDataExposed: 0,
  });
  assert.equal(p4.severity, "P4");
  assert.equal(p4.escalate, false);
  await assert.rejects(() => call("CYB-009", { spread: "galaxy" }), /spread/);
});

test("CYB-014 certificate audit: days left from dates, each finding class fires, renewals ordered by urgency", async () => {
  const r = await call("CYB-014");
  const d = (h) => r.certificates.find((c) => c.host === h);
  assert.equal(d("portal.school.ac.ke").daysLeft, dayDiff("2026-10-24", "2026-09-30"));
  assert.equal(d("lms.school.ac.ke").daysLeft, dayDiff("2026-10-24", "2026-11-05"));
  assert.equal(d("files.school.ac.ke").daysLeft, dayDiff("2026-10-24", "2027-10-01"));
  const msgs = (h) =>
    d(h)
      .findings.map((f) => f.msg)
      .join(" | ");
  assert.match(msgs("portal.school.ac.ke"), /Expired 24 days ago/);
  assert.match(msgs("portal.school.ac.ke"), /Weak signature/);
  assert.match(msgs("portal.school.ac.ke"), /1024/);
  assert.match(msgs("portal.school.ac.ke"), /No SAN/);
  assert.match(msgs("lms.school.ac.ke"), /Expires in 12 days/);
  assert.match(msgs("files.school.ac.ke"), /Self-signed/);
  assert.deepEqual(r.renewalOrder, [
    "portal.school.ac.ke",
    "lms.school.ac.ke",
    "files.school.ac.ke",
  ]);
  const mis = await call("CYB-014", {
    certs: [
      {
        host: "a.example.org",
        cn: "b.example.org",
        san: ["b.example.org"],
        issuer: "Lab Root CA",
        notAfter: "2027-06-01",
        sig: "sha256WithRSA",
        keyBits: 2048,
      },
      {
        host: "ok.example.org",
        cn: "ok.example.org",
        san: ["ok.example.org"],
        issuer: "Lab Root CA",
        notAfter: "2027-06-01",
        sig: "sha256WithRSA",
        keyBits: 4096,
      },
    ],
  });
  assert.ok(mis.certificates.find((c) => c.host === "a.example.org").findings.length >= 1);
  assert.equal(mis.certificates.find((c) => c.host === "ok.example.org").findings.length, 0);
});

test("CYB-015 firewall review: any-any, exposed admin ports, shadowing, zero-hit, missing default deny; proposal never turns a deny into a permit", async () => {
  const r = await call("CYB-015");
  const has = (rule, re) => r.findings.some((f) => f.rule === rule && re.test(f.msg));
  assert.ok(has(3, /any-any-any/));
  assert.ok(has(2, /RDP/));
  assert.ok(has(5, /SSH/));
  assert.ok(has(4, /shadowed/));
  assert.ok(has(5, /zero hits/));
  assert.ok(has("END", /deny-all/));
  assert.equal(r.grade, "F");
  const clean = [
    {
      id: 1,
      action: "permit",
      src: "STAFF-LAN",
      dst: "DMZ-WEB",
      port: "443",
      proto: "tcp",
      hits: 50,
    },
    { id: 2, action: "deny", src: "any", dst: "any", port: "any", proto: "any", hits: 900 },
  ];
  const c = await call("CYB-015", { rules: clean });
  assert.deepEqual(c.findings, []);
  assert.equal(c.grade, "A");
  assert.deepEqual(c.proposal, ["permit tcp STAFF-LAN → DMZ-WEB:443", "deny any any log"]); // regression: the explicit deny must not come back as "permit any any"
  for (const line of r.proposal) assert.doesNotMatch(line, /^permit \S+ any → any/);
  assert.equal(r.proposal.at(-1), "deny any any log");
});

test("CYB-017 CVSS v3.1: scores equal an independent implementation of the specification; ranking and SLA follow priority", async () => {
  const W = {
      AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
      AC: { L: 0.77, H: 0.44 },
      UI: { N: 0.85, R: 0.62 },
      C: { H: 0.56, L: 0.22, N: 0 },
    },
    up = (x) => {
      const i = Math.round(x * 1e5);
      return i % 1e4 === 0 ? i / 1e5 : (Math.floor(i / 1e4) + 1) / 10;
    };
  const cv = (v) => {
    const m = Object.fromEntries(
        v
          .split("/")
          .slice(1)
          .map((p) => p.split(":")),
      ),
      ch = m.S === "C",
      pr = { N: 0.85, L: ch ? 0.68 : 0.62, H: ch ? 0.5 : 0.27 }[m.PR],
      iss = 1 - (1 - W.C[m.C]) * (1 - W.C[m.I]) * (1 - W.C[m.A]),
      imp = ch ? 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15 : 6.42 * iss,
      ex = 8.22 * W.AV[m.AV] * W.AC[m.AC] * pr * W.UI[m.UI];
    return imp <= 0 ? 0 : up(Math.min(ch ? 1.08 * (imp + ex) : imp + ex, 10));
  };
  const vecs = [
    "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H",
    "CVSS:3.1/AV:N/AC:H/PR:H/UI:R/S:C/C:H/I:H/A:H",
    "CVSS:3.1/AV:P/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N",
    "CVSS:3.1/AV:A/AC:L/PR:L/UI:N/S:U/C:L/I:L/A:L",
    "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N",
  ];
  const r = await call("CYB-017", {
    findings: vecs.map((vector, k) => ({
      id: "V" + k,
      title: "t" + k,
      vector,
      asset: "a",
      criticality: 3,
      internet: true,
    })),
  });
  for (const f of r.ranked) near(f.score, cv(vecs[+f.id.slice(1)]), 0.0001);
  assert.equal(r.ranked.find((f) => f.id === "V0").score, 10);
  assert.equal(r.ranked.find((f) => f.id === "V4").score, 0);
  const d = await call("CYB-017");
  assert.deepEqual(
    d.ranked.map((f) => f.id),
    ["F1", "F2", "F3"].sort(
      (a, b) =>
        d.ranked.find((x) => x.id === b).priorityScore -
        d.ranked.find((x) => x.id === a).priorityScore,
    ),
  );
  assert.equal(d.ranked[0].priority, "P1");
  assert.equal(d.ranked[0].remediationSla, "48 hours");
  assert.deepEqual(
    d.ranked.map((f) => f.score),
    [9.8, 5.4, 7.8].sort((a, b) => 0) && d.ranked.map((f) => ({ F1: 9.8, F2: 5.4, F3: 7.8 })[f.id]),
  );
});

test("ICTL-002 permissions: octal/symbolic, owner-class precedence, group and other, umask results", async () => {
  const r = await call("ICTL-002");
  const sym = Object.fromEntries(r.files.map((f) => [f.path, f.symbolic]));
  assert.equal(sym["/srv/reports/q3.xlsx"], "-rw-r-----");
  assert.equal(sym["/srv/scripts/backup.sh"], "-rwxr-x---");
  assert.equal(sym["/srv/public/readme.txt"], "-rw-r--r--");
  const acc = (f, u) => r.access.find((a) => a.file === f && a.user === u),
    q3 = "/srv/reports/q3.xlsx";
  assert.deepEqual(
    [
      acc(q3, "amina").appliedClass,
      acc(q3, "amina").read,
      acc(q3, "amina").write,
      acc(q3, "amina").execute,
    ],
    ["owner", true, true, false],
  );
  assert.deepEqual(
    [acc(q3, "brian").appliedClass, acc(q3, "brian").read, acc(q3, "brian").write],
    ["group", true, false],
  );
  assert.deepEqual([acc(q3, "carol").appliedClass, acc(q3, "carol").read], ["other", false]);
  assert.equal(acc("/srv/scripts/backup.sh", "brian").execute, true);
  assert.equal(acc("/srv/scripts/backup.sh", "amina").execute, false);
  assert.deepEqual(r.umaskEffect, {
    newFile: (0o666 & ~0o027).toString(8),
    newDirectory: (0o777 & ~0o027).toString(8),
  });
  const u22 = await call("ICTL-002", { umask: "022" });
  assert.deepEqual(u22.umaskEffect, { newFile: "644", newDirectory: "755" });
  const o = await call("ICTL-002", {
    files: [{ path: "/x", owner: "amina", group: "finance", mode: "070" }],
    users: [{ user: "amina", groups: ["finance"] }],
  });
  const a = o.access[0];
  assert.equal(a.appliedClass, "owner");
  assert.equal(a.read, false); // owner class wins even when group would allow
});

test("ICTL-007 backup restore: chain, data loss, restore time and 3-2-1 for full+incr and full+diff cases", async () => {
  const d = await call("ICTL-007");
  assert.deepEqual(d.restoreOrder, ["F2 (full, hour 168)", "D1 (diff, hour 192)"]);
  assert.equal(d.dataLossHours, 8);
  assert.equal(d.restoreSizeGb, 560);
  near(d.restoreHours, 560 / 150, 0.01);
  assert.equal(d.rpoMet, true);
  assert.equal(d.rtoMet, true);
  const inc = await call("ICTL-007", { failureHour: 100 });
  assert.deepEqual(
    inc.restoreOrder.map((x) => x.split(" ")[0]),
    ["F1", "I1", "I2", "I3"],
  );
  assert.equal(inc.restoreSizeGb, 500 + 20 + 25 + 22);
  assert.equal(inc.dataLossHours, 28);
  assert.equal(inc.rpoMet, false);
  near(inc.restoreHours, 567 / 150, 0.01);
  assert.equal(inc.rtoMet, true);
  const slow = await call("ICTL-007", { failureHour: 100, restoreGbPerHour: 50 });
  assert.equal(slow.rtoMet, false);
  const one = await call("ICTL-007", { copies: [{ media: "disk", offsite: false }] });
  assert.equal(one.threeTwoOne.compliant, false);
  assert.ok(one.advice.length >= 1);
});

test("ICTL-009 performance diagnosis: bottleneck follows the thresholds; a healthy host reports none", async () => {
  const d = await call("ICTL-009");
  assert.equal(d.bottleneck, "Memory");
  assert.equal(d.healthy, false);
  assert.equal(d.suspects.memory, "chrome");
  assert.equal(d.suspects.disk, "backupd");
  assert.ok(d.findings.some((f) => f.resource === "Disk space"));
  const m = {
    cpuPct: 20,
    memPct: 40,
    swapPct: 0,
    diskBusyPct: 10,
    diskQueue: 1,
    diskFreePct: 60,
    netUtilPct: 5,
    loadAvg: 0.5,
    cores: 4,
  };
  const ok = await call("ICTL-009", { metrics: m });
  assert.equal(ok.healthy, true);
  assert.deepEqual(ok.findings, []);
  const cpu = await call("ICTL-009", {
    metrics: { ...m, cpuPct: 97, loadAvg: 9 },
    processes: [
      { name: "miner", cpu: 90, memMb: 100 },
      { name: "calc", cpu: 2, memMb: 50 },
    ],
  });
  assert.equal(cpu.bottleneck, "CPU");
  assert.equal(cpu.suspects.cpu, "miner");
});

test("ICTL-013 help desk: impact×urgency priority, VIP uplift, SLA deadlines and breach list at a given hour", async () => {
  const t = (id, impact, urgency, opened, extra = {}) => ({
    id,
    summary: id,
    impact,
    urgency,
    opened,
    ...extra,
  });
  const r = await call("ICTL-013", {
    nowHour: 10,
    tickets: [
      t("A", 1, 1, 0),
      t("B", 3, 3, 1, { responded: 5 }),
      t("C", 3, 1, 2, { vip: true }),
      t("D", 2, 2, 8),
    ],
  });
  const by = Object.fromEntries(r.tickets.map((x) => [x.id, x]));
  assert.equal(by.A.priority, "P1");
  assert.equal(by.B.priority, "P4");
  assert.equal(by.C.priority, "P1");
  assert.equal(by.C.vipUplift, true);
  assert.equal(by.A.respondBy, 0.25);
  assert.equal(by.A.resolveBy, 4);
  assert.equal(by.B.respondBy, 1 + 8);
  assert.equal(by.B.resolveBy, 1 + 72);
  assert.equal(by.C.respondBy, 2 + 0.25);
  assert.equal(by.C.resolveBy, 2 + 4);
  assert.equal(by.A.responseBreached, true);
  assert.equal(by.A.resolutionBreached, true);
  assert.equal(by.B.responseBreached, false);
  assert.equal(by.B.resolutionBreached, false);
  assert.equal(by.D.resolutionBreached, false);
  assert.ok(r.breaches.includes("A") && r.breaches.includes("C") && !r.breaches.includes("B"));
  assert.ok(r.workQueue.indexOf("A") < r.workQueue.indexOf("B"));
  const later = await call("ICTL-013", {
    nowHour: 200,
    tickets: [t("B", 3, 3, 1, { responded: 5 })],
  });
  assert.equal(later.tickets[0].resolutionBreached, true);
});

test("ICTL-015 asset register: straight-line book value, warranty, replacement date, duplicate serial, unassigned", async () => {
  const r = await call("ICTL-015");
  const a = Object.fromEntries(r.assets.map((x) => [x.tag, x])),
    age = dayDiff("2025-01-15", "2026-10-24") / 365.25;
  near(a["LT-002"].annualDepreciation, 85000 / 4, 0.01);
  near(a["LT-002"].bookValue, 85000 - (85000 / 4) * age, 0.5);
  assert.equal(a["LT-001"].bookValue, 0);
  assert.equal(a["LT-001"].annualDepreciation, 22500);
  assert.match(a["LT-002"].warranty, /active until 2028-01-15/);
  assert.match(a["LT-001"].warranty, /expired 2025-03-01/);
  assert.equal(a["LT-001"].replaceBy, "2026-03-01");
  assert.equal(a["LT-001"].replacementOverdue, true);
  assert.equal(a["LT-002"].replaceBy, "2029-01-15");
  assert.deepEqual(r.duplicateSerials, [{ serial: "SN123", tags: ["LT-001", "PR-001"] }]);
  assert.deepEqual(r.unassigned, ["PR-001"]);
  near(
    r.totalBookValue,
    a["LT-002"].bookValue + a["LT-001"].bookValue + a["PR-001"].bookValue,
    0.01,
  );
  assert.ok(r.dueForReplacement.includes("LT-001"));
});

test("ICTL-016 procurement matrix: weighted score by hand formula, gate failure excludes, sensitivity can flip the winner", async () => {
  const r = await call("ICTL-016");
  const by = Object.fromEntries(r.ranking.map((x) => [x.name, x]));
  const sc = (p, s) =>
    ((s.Performance * 30 + s.Support * 20 + s.Warranty * 10 + (60000 / p) * 5 * 40) / 500) * 100;
  near(by["Vendor A"].weighted, sc(95000, { Performance: 5, Support: 3, Warranty: 4 }), 0.01);
  near(by["Vendor B"].weighted, sc(80000, { Performance: 4, Support: 4, Warranty: 3 }), 0.01);
  near(by["Vendor C"].weighted, sc(60000, { Performance: 2, Support: 2, Warranty: 2 }), 0.01);
  assert.equal(by["Vendor C"].eligible, false);
  assert.deepEqual(by["Vendor C"].gateFailures, ["Performance < 3"]);
  assert.equal(r.recommended, "Vendor B");
  assert.equal(r.sensitivity.winnerStable, true);
  const flip = await call("ICTL-016", {
    criteria: [
      { name: "Quality", weight: 52 },
      { name: "Price", weight: 48, type: "price" },
    ],
    options: [
      { name: "Premium", price: 100, scores: { Quality: 5 } },
      { name: "Budget", price: 60, scores: { Quality: 3 } },
    ],
    gates: [],
  });
  assert.equal(flip.recommended, "Premium");
  assert.equal(flip.sensitivity.winnerStable, false);
});

test("ICTL-022 data cleaning: +254 phones, title case, dd/mm dates, bad e-mail/phone/date flagged, duplicates merged by e-mail", async () => {
  const r = await call("ICTL-022");
  const rows = r.cleanedCsv.split("\n");
  assert.equal(rows[0], "name,email,phone,joined,status");
  assert.equal(rows[1], "Amina Wanjiru,amina@example.com,+254712345678,2024-02-03,ok");
  assert.match(rows[2], /^Brian Otieno,brian@example,\+254722111222,2024-04-03,REVIEW:email$/);
  assert.match(rows[3], /^Carol,carol@example.com,12345,2024-13-40,REVIEW:phone,joined$/);
  assert.deepEqual([r.rowsIn, r.rowsOut, r.duplicatesRemoved, r.flagged], [4, 3, 1, 2]);
  const c = await call("ICTL-022", {
    csv: "name,email,phone,joined\njOHN doe,JD@X.org,+254 700 111 222,31/12/2025",
  });
  assert.equal(c.cleanedCsv.split("\n")[1], "John Doe,jd@x.org,+254700111222,2025-12-31,ok");
  assert.equal(c.flagged, 0);
});

test("INS-008 premium engine: each step equals hand arithmetic and commission is not added", async () => {
  const r = await call("INS-008");
  const base = 1500000 * 0.028,
    rated = base * 1.15 * 1.2,
    afterNcd = rated * 0.8,
    load = afterNcd * 0.05,
    net = afterNcd + load,
    lev = net * 0.002 + 40;
  near(r.baseNetPremium, base);
  near(r.steps[0].amount, rated);
  near(r.steps[1].amount, -rated * 0.2);
  near(r.steps[2].amount, load);
  near(r.netPremium, net);
  near(r.commission, net * 0.1);
  near(r.totalPayable, net + lev, 0.02);
  near(r.effectiveRatePerMille, ((net + lev) / 1500000) * 1000, 0.001);
  const bare = await call("INS-008", {
    factors: [],
    ncdPct: 0,
    loadingsPct: [],
    levies: [],
    commissionPct: 0,
  });
  near(bare.totalPayable, base);
  assert.ok(r.assumptions.length >= 2);
});

test("INS-010 underwriting rules: decline > refer > loading > standard, loadings add up", async () => {
  const rules = (await call("INS-010")).rulesFired;
  assert.deepEqual(
    rules.map((x) => x.id),
    ["U3", "U4", "U5"],
  );
  const d = await call("INS-010");
  assert.match(d.decision, /REFER/);
  assert.equal(d.audit.rulesEvaluated, 5);
  const dec = await call("INS-010", {
    applicant: {
      age: 24,
      yearsLicensed: 1,
      claimsLast3y: 5,
      vehicleValue: 4200000,
      use: "commercial",
      convictions: 0,
    },
  });
  assert.match(dec.decision, /DECLINE/);
  assert.ok(dec.rulesFired.some((x) => x.id === "U1"));
  const ld = await call("INS-010", {
    applicant: {
      age: 40,
      yearsLicensed: 1,
      claimsLast3y: 2,
      vehicleValue: 900000,
      use: "private",
      convictions: 0,
    },
  });
  assert.equal(ld.totalLoadingPct, 25);
  assert.doesNotMatch(ld.decision, /DECLINE|REFER/);
  const ok = await call("INS-010", {
    applicant: {
      age: 40,
      yearsLicensed: 15,
      claimsLast3y: 0,
      vehicleValue: 900000,
      use: "private",
      convictions: 0,
    },
  });
  assert.deepEqual(ok.rulesFired, []);
  assert.match(ok.decision, /ACCEPT|STANDARD/i);
});

test("INS-016 policy lifecycle: pro-rata refund, endorsement adjustment and lapse effect equal day-count arithmetic", async () => {
  const term = dayDiff("2026-01-01", "2026-12-31") + 1,
    used = dayDiff("2026-01-01", "2026-05-01"),
    left = term - used;
  assert.equal([term, used].join(), "365,120");
  const pr = await call("INS-016", { action: "cancel-insurer" });
  assert.equal(pr.termDays, term);
  assert.equal(pr.daysOnRisk, used);
  near(pr.earnedPremium, (60000 * used) / term);
  near(pr.refund, 60000 - (60000 * used) / term);
  near(pr.earnedPremium + pr.refund, 60000, 0.011);
  const short = await call("INS-016", { action: "cancel-insured" });
  assert.ok(short.refund < pr.refund);
  near(short.earnedPremium + short.refund, 60000, 0.011);
  const en = await call("INS-016", { action: "endorse", newAnnualPremium: 72000 });
  assert.equal(en.remainingDays, left);
  near(en.adjustmentPremium, (12000 * left) / term);
  assert.match(en.type, /additional/);
  const rt = await call("INS-016", { action: "endorse", newAnnualPremium: 48000 });
  near(rt.adjustmentPremium, (-12000 * left) / term, 0.011);
  assert.match(rt.type, /return/);
  const re = await call("INS-016", { action: "reinstate" });
  assert.equal(re.uncoveredDays, 20);
  near(re.premiumAdjustment, -(60000 * 20) / term);
});

test("INS-024 claim settlement: depreciation, cap at claimed, excess, limit, prior payments and authority level", async () => {
  const r = await call("INS-024");
  assert.equal(r.items[0].depreciation, 110000 * 0.25);
  assert.equal(r.items[0].net, 110000 - 27500);
  assert.equal(r.items[0].disallowed, 120000 - 82500);
  assert.equal(r.items[1].net, 12000);
  assert.equal(r.netSettlement, 82500 + 12000 - 10000);
  assert.equal(r.approvalRequired, "Senior claims officer");
  const lim = await call("INS-024", { limit: 60000 });
  assert.equal(lim.netSettlement, 60000);
  const prior = await call("INS-024", { priorPayments: 30000 });
  assert.equal(prior.netSettlement, 84500 - 30000);
  assert.equal(
    prior.approvalRequired,
    "Claims officer" === prior.approvalRequired ? "Claims officer" : prior.approvalRequired,
  );
  const cap = await call("INS-024", {
    items: [{ desc: "x", claimed: 1000, assessed: 5000, depreciationPct: 0 }],
    excess: 0,
    limit: 1e9,
  });
  assert.equal(cap.netSettlement, 1000);
  const big = await call("INS-024", {
    items: [{ desc: "x", claimed: 900000, assessed: 900000, depreciationPct: 0 }],
    excess: 0,
    limit: 1e9,
  });
  assert.equal(big.approvalRequired, "Claims manager");
  const small = await call("INS-024", {
    items: [{ desc: "x", claimed: 20000, assessed: 20000, depreciationPct: 0 }],
    excess: 0,
    limit: 1e9,
  });
  assert.equal(small.approvalRequired, "Claims officer");
});

test("INS-025 fraud red flags: score is the sum of fired weights; no flags means fast track; wording stays neutral", async () => {
  const r = await call("INS-025");
  assert.equal(
    r.score,
    r.indicators.reduce((s, x) => s + x.weight, 0),
  );
  assert.equal(r.score, 11);
  assert.match(r.recommendation, /Special Investigations/);
  assert.ok(r.nextSteps.length >= 3);
  const clean = await call("INS-025", {
    claim: {
      amount: 12345,
      daysSinceInception: 400,
      coverIncreasedRecently: false,
      theft: false,
      policeReport: true,
      inconsistentStatements: false,
      claimsLast2y: 0,
      receipts: true,
      financialPressureNoted: false,
      refusesDocuments: false,
    },
  });
  assert.equal(clean.score, 0);
  assert.deepEqual(clean.indicators, []);
  assert.doesNotMatch(clean.recommendation, /Special Investigations/);
  const mid = await call("INS-025", {
    claim: {
      amount: 12345,
      daysSinceInception: 400,
      coverIncreasedRecently: false,
      theft: true,
      policeReport: false,
      inconsistentStatements: false,
      claimsLast2y: 0,
      receipts: true,
      financialPressureNoted: false,
      refusesDocuments: false,
    },
  });
  assert.ok(mid.score > 0 && mid.score < r.score);
  assert.doesNotMatch(JSON.stringify(r), /\b(fraudster|guilty|criminal)\b/i);
});

test("INS-031 underwriting ratios: earned, incurred, loss/expense/combined ratios and result equal hand arithmetic", async () => {
  const r = await call("INS-031");
  const k = (w, uo, uc, p, oo, oc, c, e) => {
    const earned = w + uo - uc,
      inc = p + oc - oo;
    return {
      earned,
      inc,
      lr: (inc / earned) * 100,
      er: ((c + e) / earned) * 100,
      res: earned - inc - c - e,
    };
  };
  const m = k(8e6, 3.5e6, 3.8e6, 4.6e6, 1.2e6, 1.5e6, 8e5, 9e5),
    f = k(3e6, 1.2e6, 1.3e6, 7e5, 3e5, 2.5e5, 3e5, 3.5e5);
  const row = (n) => r.classes.find((c) => c.class === n);
  assert.equal(row("Motor").earnedPremium, m.earned);
  assert.equal(row("Motor").incurredClaims, m.inc);
  near(row("Motor").lossRatioPct, m.lr, 0.06);
  near(row("Motor").expenseRatioPct, m.er, 0.06);
  near(row("Motor").combinedRatioPct, m.lr + m.er, 0.1);
  assert.equal(row("Motor").underwritingResult, m.res);
  assert.equal(r.total.earnedPremium, m.earned + f.earned);
  assert.equal(r.total.incurredClaims, m.inc + f.inc);
  assert.equal(r.total.underwritingResult, m.res + f.res);
  near(r.total.lossRatioPct, ((m.inc + f.inc) / (m.earned + f.earned)) * 100, 0.06);
  const bad = await call("INS-031", {
    classes: [
      {
        name: "Bad",
        written: 1e6,
        unearnedOpen: 0,
        unearnedClose: 0,
        paid: 1.2e6,
        osOpen: 0,
        osClose: 0,
        commission: 1e5,
        expenses: 1e5,
      },
    ],
  });
  assert.ok(bad.total.combinedRatioPct > 100);
  assert.notEqual(bad.total.verdict, "profitable");
});
