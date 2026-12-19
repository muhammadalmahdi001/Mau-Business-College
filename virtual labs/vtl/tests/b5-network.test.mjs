// Batch 5: IPL-301, IPL-302.
import test from "node:test";
import assert from "node:assert/strict";
import { call, call as callRaw } from "./helpers.mjs";
import { parseSurvey } from "../services/iplab/IPL-302.mjs";
const mk = (s) => {
  let a = s >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.norm = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  return r;
};
test("IPL-302 recovers a known AP (position, path-loss exponent, 1 m RSSI) from noisy synthetic readings; default survey finds both APs", async () => {
  const r = mk(42),
    truth = { x: 17.5, y: 9, A: -36, n: 3.1 },
    rows = [];
  for (let x = 1; x < 40; x += 4)
    for (let y = 1; y < 25; y += 4)
      rows.push(
        `${x},${y},de:ad:be:ef:00:01,Lab,${(truth.A - 10 * truth.n * Math.log10(Math.max(Math.hypot(x - truth.x, y - truth.y), 1)) + r.norm() * 1.2).toFixed(1)},6`,
      );
  const s = await call("IPL-302", { data: rows.join("\n"), floorW: 40, floorH: 25 });
  const ap = s.accessPoints[0];
  assert.ok(Math.hypot(ap.x - truth.x, ap.y - truth.y) < 1.2, `position off: ${ap.x},${ap.y}`);
  assert.ok(Math.abs(ap.n - truth.n) < 0.3, `n ${ap.n}`);
  assert.ok(Math.abs(ap.A - truth.A) < 4, `A ${ap.A}`);
  assert.ok(ap.r2 > 0.95 && ap.rmseDb < 2);
  const d = await call("IPL-302");
  assert.equal(d.accessPoints.length, 2);
  const a1 = d.accessPoints.find((p) => p.bssid.endsWith("01")),
    a2 = d.accessPoints.find((p) => p.bssid.endsWith("02"));
  assert.ok(Math.hypot(a1.x - 12, a1.y - 7) < 1.5 && Math.hypot(a2.x - 36, a2.y - 21) < 1.5);
  assert.ok(d.modelMeanAbsErrorDb < 3);
  assert.ok(
    d.channelIssues.some((x) => /overlap/.test(x)),
    "channels 1 and 3 overlap",
  );
  assert.match(d.svg, /^<svg/);
});
test("IPL-302 coverage numbers equal a direct recomputation from the fitted APs; percentages sum to 100; extra-AP recommendation shrinks dead area", async () => {
  const d = await call("IPL-302", { minRssi: -70, extraAps: 1 }),
    c = d.coverage;
  assert.ok(Math.abs(Object.values(c.classPct).reduce((a, b) => a + b, 0) - 100) < 0.3);
  let below = 0,
    total = 0;
  for (let a = 0; a < 30; a++)
    for (let b = 0; b < 50; b++) {
      const x = b + 0.5,
        y = a + 0.5,
        best = Math.max(
          ...d.accessPoints.map(
            (p) => p.A - 10 * p.n * Math.log10(Math.max(Math.hypot(x - p.x, y - p.y), 1)),
          ),
        );
      total++;
      if (best < -70) below++;
    }
  assert.ok(
    Math.abs(c.belowThresholdPct - (below / total) * 100) < 0.3,
    `${c.belowThresholdPct} vs ${(below / total) * 100}`,
  );
  if (below > 0) {
    assert.equal(d.recommendedExtraAps.length, 1);
    assert.ok(d.coverageAfterRecommendationPct > 100 - c.belowThresholdPct);
  }
  const strict = await call("IPL-302", { minRssi: -55 });
  assert.ok(strict.coverage.belowThresholdPct > c.belowThresholdPct);
});
test("IPL-302 parsers: CSV rejects bad lines, `iw scan` blocks with point labels give position, signal, channel and SSID; bad input is a validation error", async () => {
  const csv = parseSurvey(
    "x,y,bssid,ssid,rssi,channel\n1,2,aa:bb:cc:dd:ee:ff,Net,-55,6\n3,4,not-a-mac,Net,-60,6\n5,6,aa:bb:cc:dd:ee:ff,Net,+20,6\n",
    "csv",
  );
  assert.equal(csv.rows.length, 1);
  assert.equal(csv.rejected.length, 2);
  const iw = `# point 3.5 7\nBSS 00:11:22:33:44:55(on wlan0)\n\tfreq: 2437\n\tsignal: -48.00 dBm\n\tSSID: Campus\nBSS 66:77:88:99:aa:bb(on wlan0) -- associated\n\tfreq: 5180\n\tsignal: -71.00 dBm\n\tSSID: Campus5\n# point 10 2\nBSS 00:11:22:33:44:55(on wlan0)\n\tfreq: 2437\n\tsignal: -63.00 dBm\n\tSSID: Campus\n`;
  const p = parseSurvey(iw, "iw");
  assert.equal(p.rows.length, 3);
  assert.deepEqual(p.rows[0], {
    x: 3.5,
    y: 7,
    bssid: "00:11:22:33:44:55",
    ssid: "Campus",
    rssi: -48,
    channel: 6,
  });
  assert.equal(p.rows[1].channel, 36);
  assert.equal(p.rows[2].x, 10);
  await assert.rejects(
    () => call("IPL-302", { data: "1,1,aa:bb:cc:dd:ee:ff,N,-50,1" }),
    /at least 6/,
  );
  await assert.rejects(() => call("IPL-302", { format: "xml" }), /format/);
});
// ---------------- IPL-301 ----------------
import { FakeDevice } from "../core/lib/fakedevice.mjs";
import { parseConfig, diffConfig, lint, isLabAddress } from "../core/lib/devconfig.mjs";
import { CliSession } from "../core/lib/telnet.mjs";
import { mkStore, ctxFor } from "./helpers.mjs";
const withDevice = async (opts, fn) => {
  const d = new FakeDevice(opts),
    port = await d.listen(0);
  try {
    return await fn(d, port);
  } finally {
    await d.close();
  }
};
test("IPL-301 default cycle against the sandbox: plan → push → verify (no residual diff) → rollback restores the original exactly", async () => {
  const r = await call("IPL-301");
  assert.ok(r.additions >= 8);
  assert.equal(r.failed, null);
  assert.equal(r.verified, true);
  assert.deepEqual(r.residualDiff, []);
  assert.equal(r.rollbackDemo.restoredToBackup, true);
  assert.ok(r.commandsApplied > 10);
  assert.ok(r.sessionTranscript.length);
});
test("IPL-301 diff engine: only missing lines are sent, singleton lines replace instead of duplicating, removeExtra negates, idempotent when already compliant", () => {
  const run = parseConfig(
      "hostname R1\ninterface Gi0/0\n description old\n ip address 10.0.0.1 255.255.255.0\n no shutdown\nip route 0.0.0.0 0.0.0.0 10.0.0.254\n",
    ),
    want = parseConfig(
      "hostname R1\ninterface Gi0/0\n description new\n ip address 10.0.0.1 255.255.255.0\n no shutdown\nntp server 10.0.0.10\n",
    );
  const d = diffConfig(run, want);
  assert.deepEqual(d.commands, [
    "interface Gi0/0",
    " description new",
    "exit",
    "ntp server 10.0.0.10",
  ]);
  assert.equal(d.replacements, 1);
  assert.equal(d.additions, 1);
  const x = diffConfig(run, want, { removeExtra: true });
  assert.ok(x.commands.includes("no ip route 0.0.0.0 0.0.0.0 10.0.0.254"));
  assert.equal(diffConfig(want, want, { removeExtra: true }).commands.length, 0);
  const ls = lint([
    "hostname x",
    "reload",
    " no username admin",
    "write erase",
    "crypto key zeroize rsa",
  ]);
  assert.deepEqual(
    ls.map((l) => l.command),
    ["reload", "no username admin", "write erase", "crypto key zeroize rsa"],
  );
  assert.ok(
    isLabAddress("192.168.1.5") &&
      isLabAddress("10.2.3.4") &&
      isLabAddress("172.20.0.1") &&
      isLabAddress("127.0.0.1") &&
      !isLabAddress("8.8.8.8") &&
      !isLabAddress("172.32.0.1") &&
      !isLabAddress("example.com"),
  );
});
test("IPL-301 telnet client: refuses IAC options, logs in with enable, reads config, reports device errors, wrong password is a 401, paging handled", async () => {
  await withDevice({}, async (d, port) => {
    const s = await CliSession.connect({ host: "127.0.0.1", port });
    const p = await s.login({ username: "admin", password: "lab123", enable: "enable123" });
    assert.equal(p.mode, "#");
    assert.equal(p.host, "R1");
    const cfg = await s.run("show running-config");
    assert.match(cfg.output, /hostname R1/);
    assert.match(cfg.output, /ip address 10\.0\.0\.1 255\.255\.255\.0/);
    assert.equal((await s.run("configure terminal")).prompt.config, true);
    const bad = await s.run("bogus nonsense");
    assert.match(bad.error, /Invalid input/);
    const badIp = await s.run("ip route 1.2.3.4 999.0.0.0 1.1.1.1");
    assert.ok(badIp.error);
    await s.run("end");
    s.close();
    await assert.rejects(async () => {
      const t = await CliSession.connect({ host: "127.0.0.1", port });
      try {
        await t.login({ username: "admin", password: "wrong" });
      } finally {
        t.close();
      }
    }, /login failed/);
  });
  await assert.rejects(
    () => CliSession.connect({ host: "127.0.0.1", port: 1, timeoutMs: 500 }),
    /cannot connect/,
  );
});
test("IPL-301 failure handling: a rejected command auto-rolls back to the backup; dangerous commands blocked; real hosts need lab range, confirm and staff role", async () => {
  await withDevice({}, async (d, port) => {
    const C = ctxFor(mkStore(), "trainer1", "trainer"),
      call = (id, o) => callRaw(id, o, C);
    const base = { host: "127.0.0.1", port, confirm: "yes" },
      before = JSON.stringify(parseConfig(d.configText()));
    const r = await call("IPL-301", {
      ...base,
      action: "push",
      desired:
        "ntp server 10.1.1.1\ninterface GigabitEthernet0/1\n description ok\n ip address 300.1.1.1 255.0.0.0",
    });
    assert.ok(r.failed);
    assert.match(r.failed.error, /Invalid input/);
    assert.equal(r.rolledBack.restored, true);
    assert.equal(JSON.stringify(parseConfig(d.configText())), before);
    await assert.rejects(
      () => call("IPL-301", { ...base, action: "push", desired: "hostname R1\nreload" }),
      /dangerous command blocked/,
    );
    const ok = await call("IPL-301", {
      ...base,
      action: "push",
      desired: "ntp server 10.1.1.1",
      saveStartup: "yes",
    });
    assert.equal(ok.verified, true);
    assert.equal(ok.savedToStartup, true);
    assert.equal(d.startupSaved, true);
    const aud = await call("IPL-301", {
      ...base,
      action: "audit",
      desired: "ntp server 10.1.1.1\nhostname R9",
    });
    assert.equal(aud.compliant, false);
    const pl = await call("IPL-301", { ...base, action: "plan", desired: "ntp server 10.1.1.1" });
    assert.equal(pl.upToDate, true);
    const rb = await call("IPL-301", {
      ...base,
      action: "rollback",
      desired: "ntp server 10.1.1.1",
    });
    assert.equal(rb.restored, true);
    assert.ok(
      !d.configText().includes("10.1.1.1\nntp") && !/ntp server 10\.1\.1\.1/.test(d.configText()),
    );
    await assert.rejects(
      () =>
        call("IPL-301", {
          host: "127.0.0.1",
          port,
          action: "push",
          desired: "ntp server 10.1.1.2",
        }),
      /confirm/,
    );
    await assert.rejects(
      () => call("IPL-301", { host: "8.8.8.8", action: "plan" }),
      /outside the allowed lab ranges/,
    );
    await assert.rejects(
      () => call("IPL-301", { host: "127.0.0.1", port, action: "cycle" }),
      /sandbox/,
    );
    await assert.rejects(
      () => callRaw("IPL-301", {}, ctxFor(mkStore(), "student1", "student")),
      /Trainer\/admin/,
    );
    await assert.rejects(
      () => call("IPL-301", { ...base, action: "plan", password: "nope" }),
      /login failed/,
    );
  });
});
