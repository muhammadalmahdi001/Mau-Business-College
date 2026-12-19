// Batch 5: CYB-301 authorised vulnerability assessment.
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import tls from "node:tls";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { call, mkStore, ctxFor } from "./helpers.mjs";
import {
  inCidr,
  isLabIp,
  validScopeEntry,
  authorise,
  findings,
  rate,
  tcpProbe,
  httpAudit,
  tlsInfo,
  matchesScope,
} from "../core/lib/vulnscope.mjs";
const listen = (srv) =>
    new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv.address().port))),
  now = Date.now(),
  eng = (o = {}) => ({
    status: "APPROVED",
    scope: ["127.0.0.1", "10.1.0.0/24"],
    exclusions: ["10.1.0.9"],
    ports: [21, 80, 8080],
    allowedChecks: ["tcp-connect", "banner", "http-headers"],
    window: { start: new Date(now - 1e6).toISOString(), end: new Date(now + 1e6).toISOString() },
    external: false,
    ...o,
  });
test("CYB-301 scope maths: CIDR matching, lab ranges, scope-entry validation", () => {
  assert.ok(
    inCidr("10.1.0.77", "10.1.0.0/24") &&
      !inCidr("10.1.1.1", "10.1.0.0/24") &&
      inCidr("192.168.5.5", "192.168.0.0/16") &&
      inCidr("1.2.3.4", "0.0.0.0/0") &&
      !inCidr("10.0.0.1", "10.0.0.2/32") &&
      inCidr("10.0.0.2", "10.0.0.2/32"),
  );
  for (const ip of [
    "127.0.0.1",
    "10.20.30.40",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.1.1",
  ])
    assert.ok(isLabIp(ip), ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "172.15.0.1", "11.0.0.1", "192.169.0.1"])
    assert.ok(!isLabIp(ip), ip);
  assert.ok(
    validScopeEntry("lab-pc.college.ac.ke") &&
      validScopeEntry("10.0.0.0/24") &&
      !validScopeEntry("10.0.0.0/33") &&
      !validScopeEntry("a b") &&
      !validScopeEntry("http://x") &&
      !validScopeEntry("10.0.0.0/") &&
      !validScopeEntry(""),
  );
  assert.ok(
    matchesScope("10.1.0.5", "x", ["10.1.0.0/24"]) &&
      matchesScope("9.9.9.9", "Host.Local", ["host.local"]) &&
      !matchesScope("10.2.0.5", "x", ["10.1.0.0/24"]),
  );
});
test("CYB-301 authorisation gate: every rule independently blocks a scan before any packet is sent", () => {
  const a = (e, ip = "127.0.0.1", name = "127.0.0.1", o = {}) =>
    authorise(e, ip, name, { now, checks: ["tcp-connect"], ports: [21], env: {}, ...o });
  assert.equal(a(eng()).ok, true);
  for (const st of ["DRAFT", "SUBMITTED", "REVOKED", "CLOSED"])
    assert.equal(a(eng({ status: st })).ok, false, st);
  assert.match(a(eng({ status: "DRAFT" })).reasons[0], /APPROVED by an administrator/);
  assert.match(
    a(
      eng({
        window: {
          start: new Date(now + 1e6).toISOString(),
          end: new Date(now + 2e6).toISOString(),
        },
      }),
    ).reasons[0],
    /opens/,
  );
  assert.match(
    a(
      eng({
        window: {
          start: new Date(now - 2e6).toISOString(),
          end: new Date(now - 1e6).toISOString(),
        },
      }),
    ).reasons[0],
    /closed/,
  );
  assert.match(a(eng(), "127.0.0.2", "127.0.0.2").reasons.join(), /not in the signed scope/);
  assert.match(a(eng(), "10.1.0.9", "10.1.0.9").reasons.join(), /explicitly excluded/);
  assert.equal(a(eng(), "10.1.0.5", "10.1.0.5").ok, true);
  assert.match(
    a(eng({ scope: ["8.8.8.8"] }), "8.8.8.8", "8.8.8.8").reasons.join(),
    /only lab\/private/,
  );
  assert.match(
    a(eng({ scope: ["8.8.8.8"], external: true }), "8.8.8.8", "8.8.8.8").reasons.join(),
    /VTL_ALLOW_EXTERNAL_SCANS/,
  );
  assert.equal(
    a(eng({ scope: ["8.8.8.8"], external: true }), "8.8.8.8", "8.8.8.8", {
      env: { VTL_ALLOW_EXTERNAL_SCANS: "1" },
    }).ok,
    true,
  );
  assert.equal(
    a(eng({ scope: ["8.8.8.8"], external: false }), "8.8.8.8", "8.8.8.8", {
      env: { VTL_ALLOW_EXTERNAL_SCANS: "1" },
    }).ok,
    false,
  );
  assert.match(
    a(eng(), "127.0.0.1", "127.0.0.1", { checks: ["tls-info"] }).reasons[0],
    /check "tls-info" is not authorised/,
  );
  assert.match(
    a(eng(), "127.0.0.1", "127.0.0.1", { ports: [22] }).reasons[0],
    /port 22 is not authorised/,
  );
  assert.equal(authorise(null, "1.1.1.1", "x", { now, checks: [], ports: [] }).ok, false);
});
test("CYB-301 probes against real sockets: connect/closed port, banner capture, HTTP header and cookie audit, TLS certificate review (self-signed, via openssl)", async () => {
  const ftp = net.createServer((c) => {
      c.on("error", () => {});
      c.write("220 (vsFTPd 2.3.4)\r\n");
      setTimeout(() => c.end(), 200);
    }),
    fp = await listen(ftp);
  const web = http.createServer((q, r) => {
      r.setHeader("Server", "Apache/2.2.15");
      r.setHeader("Set-Cookie", "sid=1; Path=/");
      r.end("x");
    }),
    wp = await listen(web),
    hardened = http.createServer((q, r) => {
      for (const [k, v] of Object.entries({
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "content-security-policy": "default-src 'self'",
        "referrer-policy": "no-referrer",
      }))
        r.setHeader(k, v);
      r.setHeader("Set-Cookie", "sid=1; HttpOnly; SameSite=Lax");
      r.end("ok");
    }),
    hp = await listen(hardened);
  try {
    assert.equal((await tcpProbe("127.0.0.1", fp)).open, true);
    assert.equal((await tcpProbe("127.0.0.1", fp, { banner: true })).banner, "220 (vsFTPd 2.3.4)");
    const closed = await tcpProbe("127.0.0.1", 1, { timeoutMs: 500 });
    assert.equal(closed.open, false);
    assert.equal(closed.reason, "ECONNREFUSED");
    const h = await httpAudit("127.0.0.1", wp);
    assert.equal(h.status, 200);
    const f1 = findings({
        ip: "127.0.0.1",
        name: "lab",
        ports: { [fp]: { open: true, banner: "220 (vsFTPd 2.3.4)" }, [wp]: { open: true } },
        http: { [wp]: { ...h, secure: false } },
        roles: { [fp]: 21, [wp]: 80 },
      }),
      T = (s) => f1.filter((x) => x.severity === s).map((x) => x.title);
    assert.ok(T("critical").some((t) => /backdoor/.test(t)));
    assert.ok(T("high").some((t) => /Apache 2\.2/.test(t)));
    assert.ok(
      T("medium").some((t) => /FTP is open/.test(t)) &&
        T("medium").some((t) => /clickjacking/.test(t)) &&
        T("medium").some((t) => /Cookie "sid" lacks HttpOnly, SameSite/.test(t)),
    );
    assert.ok(T("info").some((t) => /version disclosed/.test(t)));
    const clean = findings({
      ip: "127.0.0.1",
      name: "lab",
      ports: { [hp]: { open: true } },
      http: { [hp]: { ...(await httpAudit("127.0.0.1", hp)), secure: false } },
      roles: { [hp]: 80 },
    });
    assert.deepEqual(
      clean.filter((x) => x.severity !== "info").map((x) => x.title),
      [],
    );
    assert.equal(rate(clean).level, "CLEAN");
    assert.equal(rate(f1).level, "CRITICAL");
    assert.equal(
      rate([
        { severity: "medium" },
        { severity: "medium" },
        { severity: "medium" },
        { severity: "low" },
      ]).level,
      "MEDIUM",
    );
    assert.equal(rate([{ severity: "low" }]).level, "LOW");
    let cert = null;
    try {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-c-"));
      execFileSync(
        "openssl",
        [
          "req",
          "-x509",
          "-newkey",
          "rsa:2048",
          "-nodes",
          "-keyout",
          path.join(d, "k"),
          "-out",
          path.join(d, "c"),
          "-days",
          "10",
          "-subj",
          "/CN=lab.local",
        ],
        { stdio: "ignore" },
      );
      cert = { key: fs.readFileSync(path.join(d, "k")), cert: fs.readFileSync(path.join(d, "c")) };
    } catch {
      /* openssl missing: skip */
    }
    if (cert) {
      const ts = tls.createServer(cert, (c) => {
          c.on("error", () => {});
          c.end();
        }),
        tp = await listen(ts);
      try {
        const t = await tlsInfo("127.0.0.1", tp);
        assert.equal(t.subject, "lab.local");
        assert.equal(t.selfSigned, true);
        assert.ok(t.daysLeft >= 9 && t.daysLeft <= 10);
        assert.match(t.protocol, /TLSv1\.[23]/);
        const fl = findings({
          ip: "x",
          name: "lab",
          ports: { [tp]: { open: true } },
          tls: { [tp]: t },
          roles: {},
        });
        assert.ok(fl.some((x) => x.title === "Self-signed certificate"));
        assert.ok(fl.some((x) => /expires soon/.test(x.title)));
        assert.ok(
          findings({ ip: "x", name: "l", ports: {}, tls: { 1: { ...t, daysLeft: -3 } } }).some(
            (x) => x.severity === "high" && /expired/.test(x.title),
          ),
        );
      } finally {
        ts.close();
      }
    }
  } finally {
    ftp.close();
    web.close();
    hardened.close();
  }
});
test("CYB-301 default demo: all seven refusals happen before any packet, the authorised scan finds the planted weaknesses, and a revoked engagement stops mid-scan", async () => {
  const r = await call("CYB-301");
  for (const k of [
    "1 before approval",
    "2 out-of-scope host",
    "3 excluded host",
    "4 external address",
    "5 check not authorised",
    "6 port not authorised",
    "7 outside the window",
  ])
    assert.match(r.gate[k], /^REFUSED/, k);
  assert.match(r.gate["1 before approval"], /APPROVED by an administrator/);
  assert.match(r.gate["8 authorised scan"], /^ALLOWED: 4 open/);
  assert.match(r.gate["9 revoked mid-scan"], /stopped immediately; probed 2 of 4/);
  assert.equal(r.assessment.rating.level, "CRITICAL");
  const T = r.assessment.findings.map((x) => x.title);
  assert.ok(
    T.some((t) => /backdoor/.test(t)) &&
      T.some((t) => /Telnet/.test(t)) &&
      T.some((t) => /Redis/.test(t)) &&
      T.some((t) => /Apache 2\.2/.test(t)),
  );
});
test("CYB-301 engagement workflow: validation, four-eyes approval, window, scan stored, report rolled up, revoke/close, student blocked, esign authorisation verified", async () => {
  const st = mkStore(),
    tr = ctxFor(st, "trainer1", "trainer"),
    ad = ctxFor(st, "admin1", "admin"),
    ad2 = ctxFor(st, "admin2", "admin"),
    stu = ctxFor(st, "student1", "student"),
    Y = (o, c = tr) => call("CYB-301", o, c),
    lab = net.createServer((c) => {
      c.on("error", () => {});
      c.write("SSH-2.0-OpenSSH_5.3\r\n");
      setTimeout(() => c.end(), 200);
    }),
    lp = await listen(lab);
  try {
    const base = {
      action: "create",
      authorisationRef: "CONTRACT-2026-17",
      scope: ["127.0.0.1"],
      ports: [lp],
      windowHours: 2,
    };
    await assert.rejects(() => Y({ ...base, authorisationRef: "" }), /authorisationRef/);
    await assert.rejects(() => Y({ ...base, scope: ["10.0.0.0/8"] }), /too wide/);
    await assert.rejects(() => Y({ ...base, scope: ["bad entry!"] }), /scope/);
    await assert.rejects(() => Y({ ...base, windowHours: 400 }), /14 days/);
    await assert.rejects(() => Y({ ...base, allowedChecks: ["exploit"] }), /allowedChecks/);
    await assert.rejects(() => Y({ ...base, ports: [70000] }), /ports/);
    await assert.rejects(() => call("CYB-301", base, stu), /Trainer\/admin only/);
    const e = await Y(base),
      id = e.id;
    assert.equal(e.status, "DRAFT");
    assert.equal(e.authorisationVerified, null);
    const sc = {
      action: "scan",
      engagement: id,
      target: "127.0.0.1",
      checks: ["tcp-connect", "banner"],
      scanPorts: [lp],
    };
    const refused = await Y(sc);
    assert.equal(refused.allowed, false);
    assert.match(refused.reasons[0], /DRAFT/);
    await assert.rejects(() => Y({ action: "approve", engagement: id }, ad), /SUBMITTED/);
    await assert.rejects(() => Y({ action: "submit", engagement: id }, ad2), /Only the creator/);
    await Y({ action: "submit", engagement: id });
    await assert.rejects(() => Y({ action: "approve", engagement: id }, tr), /administrator/);
    const mine = ad,
      e2 = await Y({ ...base }, mine),
      id2 = e2.id;
    await Y({ action: "submit", engagement: id2 }, mine);
    await assert.rejects(() => Y({ action: "approve", engagement: id2 }, mine), /Four-eyes/);
    assert.equal((await Y({ action: "approve", engagement: id2 }, ad2)).status, "APPROVED");
    const s = await Y({ ...sc, engagement: id2, portRoles: { [lp]: 22 } });
    assert.equal(s.allowed, true);
    assert.equal(s.open[0].banner, "SSH-2.0-OpenSSH_5.3");
    assert.ok(
      s.findings.some((x) => x.severity === "high" && /OpenSSH older than 7/.test(x.title)),
    );
    const rep = await Y({ action: "report", engagement: id2 });
    assert.equal(rep.scans, 1);
    assert.equal(rep.counts.high, 1);
    assert.equal(rep.overallRisk, "HIGH");
    assert.match(rep.executiveSummary, /Fix the critical and high items first/);
    assert.match(rep.limitations, /not proof of security/);
    const out = await Y({ ...sc, engagement: id2, target: "127.0.0.3" });
    assert.equal(out.allowed, false);
    assert.match(
      (await Y({ action: "show", engagement: id2 })).log.map((l) => l.what).join("|"),
      /refused/,
    );
    const ev = await Y({ ...sc, engagement: id2, scanPorts: [lp + 1] });
    assert.match(ev.reasons[0], /not authorised/);
    await Y({ action: "revoke", engagement: id2, reason: "client withdrew consent" });
    const after = await Y({ ...sc, engagement: id2 });
    assert.equal(after.allowed, false);
    assert.match(after.reasons[0], /REVOKED/);
    await assert.rejects(() => Y({ action: "close", engagement: id2 }), /already REVOKED/);
    assert.equal((await Y({ action: "list" })).engagements.length, 2);
    const es = st.scope("esign");
    es.put("req:esig-abc123", {
      id: "esig-abc123",
      status: "SIGNED",
      signature: { body: { signer: "Peter Kamau", signedAt: "2026-10-30T10:00:00Z" } },
    });
    assert.match(
      (await Y({ ...base, authorisationRef: "esig-abc123" })).authorisationVerified,
      /signed electronically by Peter Kamau/,
    );
    await assert.rejects(() => Y({ action: "scan", engagement: "eng-nope" }), /no such engagement/);
  } finally {
    lab.close();
  }
});
