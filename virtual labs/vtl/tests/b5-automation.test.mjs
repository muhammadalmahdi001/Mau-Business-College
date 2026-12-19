// Batch 5: AUTLAB 301-303.
import test from "node:test";
import assert from "node:assert/strict";
import { call, mkStore, ctxFor } from "./helpers.mjs";
const admin = (st) => ctxFor(st, "admin1", "admin");
test("AUT-302 soft-constraint timetable: cost never worse, strictly better on the default, hard rules independently re-audited, reproducible, preference honoured", async () => {
  const a = await call("AUT-302"),
    b = await call("AUT-302");
  assert.equal(a.feasible, true);
  assert.ok(a.costAfter.total <= a.costBefore.total);
  assert.ok(a.costAfter.total < a.costBefore.total, `no improvement: ${a.costBefore.total}`);
  assert.equal(JSON.stringify(a.placed), JSON.stringify(b.placed));
  // independent audit written from scratch for this test
  const i = { days: ["Mon", "Tue", "Wed", "Thu", "Fri"], periods: 6, max: 4 },
    blocked = { Otieno: ["Mon:1", "Mon:2"], Hassan: ["Fri:5", "Fri:6"] },
    cap = { R101: 40, R102: 25, LAB1: 40, LAB2: 30 },
    type = { R101: "lecture", R102: "lecture", LAB1: "lab", LAB2: "lab" },
    grp = { "ICT-1": 35, "ICT-2": 28, "ENG-1": 22 };
  assert.equal(a.placed.length, 14);
  const seen = new Set();
  for (const p of a.placed) {
    for (const k of ["lecturer", "group", "room"]) {
      const key = `${k}|${p[k]}|${p.day}|${p.period}`;
      assert.ok(!seen.has(key), "clash " + key);
      seen.add(key);
    }
    assert.ok(cap[p.room] >= grp[p.group] && p.period >= 1 && p.period <= 6);
    assert.ok(!(blocked[p.lecturer] || []).includes(`${p.day}:${p.period}`));
  }
  const load = {};
  a.placed.forEach((p) => {
    load[p.group + p.day] = (load[p.group + p.day] || 0) + 1;
  });
  assert.ok(Object.values(load).every((n) => n <= 4));
  assert.ok(
    !a.placed.some((p) => p.lecturer === "Otieno" && p.day === "Wed"),
    "Otieno asked to avoid Wednesday and it was feasible",
  );
  // cost recomputed by hand for the final timetable: group gaps
  let gaps = 0;
  for (const g of Object.keys(grp))
    for (const d of i.days) {
      const per = a.placed
        .filter((p) => p.group === g && p.day === d)
        .map((p) => p.period)
        .sort((x, y) => x - y);
      if (per.length) gaps += per.at(-1) - per[0] + 1 - per.length;
    }
  assert.equal(a.costAfter.groupGaps, gaps);
});
test("AUT-302 finds the known optimum on a tiny instance (adjacent classes, zero gaps) and reports infeasible hard problems without optimising", async () => {
  const tiny = {
    days: ["Mon"],
    periods: 6,
    maxPerGroupPerDay: 4,
    rooms: [{ name: "A", capacity: 30, type: "lecture", building: "X" }],
    groups: { G: 20 },
    sessions: [
      { id: "P", unit: "U1", lecturer: "L", group: "G", roomType: "lecture", count: 1 },
      { id: "Q", unit: "U2", lecturer: "L", group: "G", roomType: "lecture", count: 1 },
      { id: "R", unit: "U3", lecturer: "L", group: "G", roomType: "lecture", count: 1 },
    ],
    blocked: {},
    weights: { gap: 3, lecturerGap: 1, travel: 4, pref: 2, edge: 0 },
    lecturerPrefs: {},
    iterations: 6000,
  };
  const r = await call("AUT-302", tiny);
  assert.equal(r.costAfter.total, 0);
  assert.equal(r.costAfter.groupGaps, 0);
  const per = r.placed.map((p) => p.period).sort((a, b) => a - b);
  assert.equal(per[2] - per[0], 2);
  const bad = await call("AUT-302", { ...tiny, maxPerGroupPerDay: 2 });
  assert.equal(bad.feasible, false);
  const trav = await call("AUT-302", {
    ...tiny,
    rooms: [
      { name: "A", capacity: 30, type: "lecture", building: "X" },
      { name: "B", capacity: 30, type: "lecture", building: "Y" },
    ],
    iterations: 9000,
  });
  assert.equal(trav.costAfter.travel, 0);
});
// ---------------- AUT-301 ----------------
import net from "node:net";
import tls from "node:tls";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { buildMime, sendMail, EMAIL_RE } from "../core/lib/smtp.mjs";
import { sendSms } from "../core/lib/sms.mjs";
import { normPhone } from "../services/autlab/AUT-301.mjs";
// In-process SMTP server: EHLO, optional STARTTLS (self-signed cert from openssl), AUTH PLAIN, MAIL/RCPT/DATA with dot-unstuffing.
class FakeSmtp {
  constructor({ tlsCtx, user = "mailer", pass = "pw", failMail = 0, failRcpt = null } = {}) {
    this.msgs = [];
    this.cmds = [];
    this.tlsCtx = tlsCtx;
    this.cred = { user, pass };
    this.failMail = failMail;
    this.failRcpt = failRcpt;
  }
  listen() {
    return new Promise((ok) => {
      this.srv = net.createServer((s) => this.#conn(s));
      this.srv.listen(0, "127.0.0.1", () => ok(this.srv.address().port));
    });
  }
  close() {
    return new Promise((ok) => {
      this.srv.close(ok);
      this.srv.closeAllConnections?.();
    });
  }
  #conn(raw) {
    let s = raw,
      buf = "",
      data = null,
      authed = false,
      from = null,
      rcpts = [],
      secure = false;
    const w = (t) => s.write(t + "\r\n");
    w("220 fake.smtp ESMTP ready");
    const onData = (d) => {
      buf += d.toString("utf8");
      for (;;) {
        if (data !== null) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          const body = buf
            .slice(0, end)
            .split("\r\n")
            .map((l) => (l.startsWith("..") ? l.slice(1) : l))
            .join("\r\n");
          buf = buf.slice(end + 5);
          this.msgs.push({ from, rcpts, body, secure, authed });
          data = null;
          w("250 2.0.0 queued as Q" + this.msgs.length);
          continue;
        }
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        this.cmds.push(line.split(" ")[0].toUpperCase());
        const u = line.toUpperCase();
        if (u.startsWith("EHLO")) {
          s.write(
            `250-fake.smtp\r\n${this.tlsCtx && !secure ? "250-STARTTLS\r\n" : ""}250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n`,
          );
        } else if (u === "STARTTLS") {
          w("220 go ahead");
          const t = new tls.TLSSocket(s, { isServer: true, secureContext: this.tlsCtx });
          s.removeAllListeners("data");
          s = t;
          secure = true;
          t.on("data", onData);
          t.on("error", () => {});
          buf = "";
          return;
        } else if (u.startsWith("AUTH PLAIN")) {
          const [, user, pass] = Buffer.from(line.split(" ")[2], "base64").toString().split("\0");
          if (user === this.cred.user && pass === this.cred.pass) {
            authed = true;
            w("235 2.7.0 ok");
          } else w("535 5.7.8 bad credentials");
        } else if (u.startsWith("MAIL FROM")) {
          if (this.failMail-- > 0) w("451 4.3.0 temporary local problem");
          else {
            from = /<(.*)>/.exec(line)[1];
            w("250 ok");
          }
        } else if (u.startsWith("RCPT TO")) {
          const a = /<(.*)>/.exec(line)[1];
          if (this.failRcpt && this.failRcpt.test(a)) w("550 5.1.1 no such user");
          else {
            rcpts.push(a);
            w("250 ok");
          }
        } else if (u === "DATA") {
          data = "";
          w("354 end with <CRLF>.<CRLF>");
        } else if (u === "QUIT") {
          w("221 bye");
          s.end();
          return;
        } else w("500 unknown");
      }
    };
    raw.on("data", onData);
    raw.on("error", () => {});
  }
}
const mkCert = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-cert-"));
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      path.join(d, "k.pem"),
      "-out",
      path.join(d, "c.pem"),
      "-days",
      "2",
      "-subj",
      "/CN=127.0.0.1",
    ],
    { stdio: "ignore" },
  );
  return tls.createSecureContext({
    key: fs.readFileSync(path.join(d, "k.pem")),
    cert: fs.readFileSync(path.join(d, "c.pem")),
  });
};
test("AUT-301 MIME + SMTP: headers, UTF-8 subject/body, HTML alternative, dot-stuffing round trip, header injection refused, AUTH over plain text refused", async () => {
  const m = buildMime({
    from: "vtl@college.example",
    to: ["a@x.org", "b@y.org"],
    subject: "Mtihani wa Jumatatu ✓",
    text: "Line one\n.\n..dots\nKaribu — café",
    html: "<p>Karibu</p>",
    date: new Date("2026-11-01T10:00:00Z"),
  });
  assert.match(
    m.raw,
    /^From: vtl@college\.example\r\nTo: a@x\.org, b@y\.org\r\nSubject: =\?UTF-8\?B\?/,
  );
  assert.match(m.raw, /multipart\/alternative/);
  assert.match(m.raw, /Date: Sun, 01 Nov 2026 10:00:00 \+0000/);
  assert.equal(
    Buffer.from(/=\?UTF-8\?B\?(.*?)\?=/.exec(m.raw)[1], "base64").toString(),
    "Mtihani wa Jumatatu ✓",
  );
  assert.throws(
    () => buildMime({ from: "a@b.co", to: "c@d.co", subject: "x\r\nBcc: evil@x.org", text: "t" }),
    /header injection/,
  );
  assert.throws(
    () => buildMime({ from: "a@b.co", to: "not-an-address", subject: "s", text: "t" }),
    /invalid email/,
  );
  assert.ok(
    EMAIL_RE.test("o'brien+tag@sub.college.ac.ke") &&
      !EMAIL_RE.test("a@b") &&
      !EMAIL_RE.test("a b@c.de"),
  );
  const srv = new FakeSmtp(),
    port = await srv.listen();
  try {
    const r = await sendMail({
      host: "127.0.0.1",
      port,
      starttls: "off",
      from: "vtl@college.example",
      to: ["a@x.org", "b@y.org"],
      subject: "Hi",
      text: "Line one\n.\n..dots\nend",
    });
    assert.equal(r.accepted.length, 2);
    assert.equal(srv.msgs.length, 1);
    assert.deepEqual(srv.msgs[0].rcpts, ["a@x.org", "b@y.org"]);
    assert.ok(
      srv.msgs[0].body.includes("\r\n.\r\n..dots\r\nend"),
      "dot-stuffing must be reversed exactly",
    );
    await assert.rejects(
      () =>
        sendMail({
          host: "127.0.0.1",
          port,
          starttls: "off",
          user: "mailer",
          pass: "pw",
          from: "a@b.co",
          to: "c@d.co",
          subject: "s",
          text: "t",
        }),
      /unencrypted/,
    );
    const ok = await sendMail({
      host: "127.0.0.1",
      port,
      starttls: "off",
      allowPlainAuth: true,
      user: "mailer",
      pass: "pw",
      from: "a@b.co",
      to: "c@d.co",
      subject: "s",
      text: "t",
    });
    assert.equal(srv.msgs.at(-1).authed, true);
    assert.ok(ok.messageId);
    await assert.rejects(
      () =>
        sendMail({
          host: "127.0.0.1",
          port,
          starttls: "off",
          allowPlainAuth: true,
          user: "mailer",
          pass: "WRONG",
          from: "a@b.co",
          to: "c@d.co",
          subject: "s",
          text: "t",
        }),
      (e) => e.smtpCode === 535 && e.permanent === true,
    );
  } finally {
    await srv.close();
  }
});
test("AUT-301 STARTTLS: connection is upgraded before credentials are sent; required-but-missing STARTTLS is refused; 4xx is transient, 5xx permanent, partial recipient refusal reported", async () => {
  const ctx = mkCert(),
    srv = new FakeSmtp({ tlsCtx: ctx, failRcpt: /bad/ }),
    port = await srv.listen();
  try {
    const r = await sendMail({
      host: "127.0.0.1",
      port,
      starttls: "required",
      rejectUnauthorized: false,
      user: "mailer",
      pass: "pw",
      from: "a@b.co",
      to: ["good@x.org", "bad@x.org"],
      subject: "s",
      text: "secret body",
    });
    assert.equal(r.encrypted, true);
    assert.equal(srv.msgs.at(-1).secure, true);
    assert.equal(srv.msgs.at(-1).authed, true);
    assert.equal(r.refused[0].recipient, "bad@x.org");
    assert.equal(r.accepted.length, 1);
    await assert.rejects(
      () =>
        sendMail({
          host: "127.0.0.1",
          port,
          starttls: "required",
          rejectUnauthorized: true,
          from: "a@b.co",
          to: "g@x.org",
          subject: "s",
          text: "t",
        }),
      /TLS upgrade failed/,
    );
    await assert.rejects(
      () =>
        sendMail({
          host: "127.0.0.1",
          port,
          from: "a@b.co",
          to: "bad@x.org",
          subject: "s",
          text: "t",
          rejectUnauthorized: false,
        }),
      (e) => e.permanent === true && e.smtpCode === 550,
    );
  } finally {
    await srv.close();
  }
  const plain = new FakeSmtp(),
    p2 = await plain.listen();
  try {
    await assert.rejects(
      () =>
        sendMail({
          host: "127.0.0.1",
          port: p2,
          starttls: "required",
          from: "a@b.co",
          to: "c@d.co",
          subject: "s",
          text: "t",
        }),
      /STARTTLS but it is required/,
    );
  } finally {
    await plain.close();
  }
  const tmp = new FakeSmtp({ failMail: 1 }),
    p3 = await tmp.listen();
  try {
    await assert.rejects(
      () =>
        sendMail({
          host: "127.0.0.1",
          port: p3,
          starttls: "off",
          from: "a@b.co",
          to: "c@d.co",
          subject: "s",
          text: "t",
        }),
      (e) => e.smtpCode === 451 && e.permanent === false,
    );
  } finally {
    await tmp.close();
  }
  await assert.rejects(
    () =>
      sendMail({
        host: "127.0.0.1",
        port: 1,
        from: "a@b.co",
        to: "c@d.co",
        subject: "s",
        text: "t",
        timeoutMs: 500,
      }),
    /cannot connect/,
  );
});
test("AUT-301 SMS adapters: Africa's Talking, Twilio and generic requests match the documented formats; failures classified; non-E.164 and http refused", async () => {
  const seen = [];
  let mode = "ok";
  const srv = http.createServer((q, s) => {
    let b = "";
    q.on("data", (c) => {
      b += c;
    });
    q.on("end", () => {
      seen.push({ url: q.url, h: q.headers, b });
      if (mode === "500") {
        s.statusCode = 503;
        return s.end("down");
      }
      if (mode === "400") {
        s.statusCode = 400;
        return s.end(JSON.stringify({ message: "invalid To", code: 21211 }));
      }
      s.setHeader("content-type", "application/json");
      if (q.url.includes("africastalking") || q.url.includes("/version1/"))
        s.end(
          JSON.stringify({
            SMSMessageData: {
              Recipients: [
                {
                  statusCode: mode === "at-bad" ? 403 : 101,
                  status: mode === "at-bad" ? "InvalidPhoneNumber" : "Success",
                  messageId: "ATXid_1",
                  cost: "KES 0.8000",
                },
              ],
            },
          }),
        );
      else if (q.url.includes("/Messages.json"))
        s.end(JSON.stringify({ sid: "SM123", status: "queued" }));
      else s.end(JSON.stringify({ id: "g1", status: "accepted" }));
    });
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${srv.address().port}`,
    L = { allowInsecureLocal: true };
  try {
    const at = await sendSms({
      provider: "africastalking",
      baseUrl: base,
      apiKey: "KEY",
      username: "sandbox",
      from: "VTL",
      to: "+254712345678",
      message: "Hello é",
      ...L,
    });
    assert.equal(at.id, "ATXid_1");
    const a = seen.at(-1);
    assert.equal(a.url, "/version1/messaging");
    assert.equal(a.h.apikey, "KEY");
    assert.deepEqual(Object.fromEntries(new URLSearchParams(a.b)), {
      username: "sandbox",
      to: "+254712345678",
      message: "Hello é",
      from: "VTL",
    });
    assert.equal(at.segments, 1);
    const tw = await sendSms({
      provider: "twilio",
      baseUrl: base,
      accountSid: "ACxyz",
      authToken: "tok",
      from: "+15005550006",
      to: "+254712345678",
      message: "Hi",
      ...L,
    });
    assert.equal(tw.id, "SM123");
    const t = seen.at(-1);
    assert.equal(t.url, "/2010-04-01/Accounts/ACxyz/Messages.json");
    assert.equal(t.h.authorization, "Basic " + Buffer.from("ACxyz:tok").toString("base64"));
    assert.equal(new URLSearchParams(t.b).get("Body"), "Hi");
    assert.equal(
      (
        await sendSms({
          provider: "generic",
          baseUrl: base + "/send",
          apiKey: "k",
          to: "+254712345678",
          message: "x",
          ...L,
        })
      ).id,
      "g1",
    );
    assert.equal(JSON.parse(seen.at(-1).b).to, "+254712345678");
    mode = "500";
    await assert.rejects(
      () =>
        sendSms({
          provider: "generic",
          baseUrl: base + "/send",
          to: "+254712345678",
          message: "x",
          ...L,
        }),
      (e) => e.permanent === false,
    );
    mode = "400";
    await assert.rejects(
      () =>
        sendSms({
          provider: "twilio",
          baseUrl: base,
          accountSid: "A",
          authToken: "t",
          from: "+1",
          to: "+254712345678",
          message: "x",
          ...L,
        }),
      (e) => e.permanent === true && /invalid To/.test(e.message),
    );
    mode = "at-bad";
    await assert.rejects(
      () =>
        sendSms({
          provider: "africastalking",
          baseUrl: base,
          apiKey: "k",
          username: "u",
          to: "+254712345678",
          message: "x",
          ...L,
        }),
      (e) => e.permanent === true && e.smsCode === 403,
    );
    await assert.rejects(
      () =>
        sendSms({
          provider: "generic",
          baseUrl: base + "/send",
          to: "0712345678",
          message: "x",
          ...L,
        }),
      /E\.164/,
    );
    await assert.rejects(
      () =>
        sendSms({
          provider: "generic",
          baseUrl: base + "/send",
          to: "+254712345678",
          message: "x",
        }),
      /https/,
    );
    await assert.rejects(
      () => sendSms({ provider: "carrierpigeon", to: "+254712345678", message: "x" }),
      /unknown SMS provider/,
    );
    assert.equal(normPhone("0712345678"), "+254712345678");
    assert.equal(normPhone("254722000111"), "+254722000111");
    assert.equal(normPhone("+447700900123"), "+447700900123");
  } finally {
    srv.closeAllConnections?.();
    srv.close();
  }
});
test("AUT-301 service: dry run renders every message and sends none; live run delivers via SMTP, resolves directory, honours opt-out/quiet hours, retries transient, fails permanent, idempotent", async () => {
  const dry = await call("AUT-301");
  assert.equal(dry.sent, 0);
  assert.equal(dry.outboxSize, 0);
  assert.match(dry.providers.email, /dry run/);
  const st = mkStore(),
    c = admin(st);
  c.sys.put("directory", {
    users: {
      brian: { id: "brian", phone: "0712345678", email: "brian@c.example" },
      chebet: { id: "chebet", email: "chebet@c.example" },
      ghost: { id: "ghost" },
    },
    version: 1,
  });
  c.sys.put("optout", { chebet: { email: true } });
  const dr = await call(
    "AUT-301",
    {
      outbox: [
        {
          to: "amina@college.example",
          channel: "email",
          stage: "Fee reminder",
          message: "Pay",
          queuedAt: "t1",
        },
        { to: "brian", channel: "sms", stage: "Exam", message: "Mon 9am", queuedAt: "t1" },
        { to: "ghost", channel: "sms", stage: "x", message: "hi", queuedAt: "t1" },
        { to: "x", channel: "portal", stage: "x", message: "y", queuedAt: "t1" },
      ],
      asOf: "2026-11-01T09:00:00Z",
    },
    c,
  );
  assert.equal(dr.dryRun, 2);
  assert.equal(dr.undeliverable, 1);
  assert.equal(dr.unsupported, 1);
  assert.equal(dr.detail.find((d) => d.to === "brian").resolved, "+254712345678");
  const smtp = new FakeSmtp({ failMail: 0, failRcpt: /reject@/ }),
    port = await smtp.listen();
  try {
    const outbox = [
        {
          to: "amina@college.example",
          channel: "email",
          stage: "Fee reminder 1",
          message: "Dear Amina,\n.\nPay now",
          queuedAt: "q1",
        },
        { to: "chebet", channel: "digest", stage: "digest", message: "d", queuedAt: "q1" },
        {
          to: "reject@college.example",
          channel: "email",
          stage: "x",
          message: "y",
          queuedAt: "q1",
        },
        { to: "brian", channel: "sms", stage: "Exam", message: "Mon", queuedAt: "q1" },
      ],
      cfg = {
        smtp: { host: "127.0.0.1", port, starttls: "off", from: "vtl@college.example" },
        outbox,
        allowInsecureLocal: "yes",
        asOf: "2026-11-01T09:00:00Z",
      };
    const r1 = await call("AUT-301", cfg, c);
    assert.equal(r1.sent, 1);
    assert.equal(r1.optedOut, 1);
    assert.equal(r1.failed, 1);
    assert.equal(r1.dryRun, 1, "SMS has no provider so it stays a dry run");
    assert.equal(smtp.msgs.length, 1);
    assert.ok(
      smtp.msgs[0].body.includes("Subject: [VTL] Fee reminder 1") &&
        smtp.msgs[0].body.includes("\r\n.\r\nPay now"),
    );
    const r2 = await call("AUT-301", cfg, c);
    assert.equal(r2.sent, 0);
    assert.equal(r2.alreadyDone, 3);
    assert.equal(smtp.msgs.length, 1, "no duplicate delivery");
    smtp.failMail = 1;
    const o2 = [
      {
        to: "late@college.example",
        channel: "email",
        stage: "Retry me",
        message: "z",
        queuedAt: "q2",
      },
    ];
    const a1 = await call("AUT-301", { ...cfg, outbox: o2 }, c);
    assert.equal(a1.retry, 1);
    assert.equal(a1.detail[0].retryInMinutes, 2);
    const w = await call("AUT-301", { ...cfg, outbox: o2 }, c);
    assert.equal(w.waiting, 1);
    const a2 = await call("AUT-301", { ...cfg, outbox: o2, asOf: "2026-11-01T09:05:00Z" }, c);
    assert.equal(a2.sent, 1);
    smtp.failMail = 99;
    const o3 = [
      { to: "dead@college.example", channel: "email", stage: "Dead", message: "z", queuedAt: "q3" },
    ];
    let t = Date.parse("2026-11-01T10:00:00Z"),
      last;
    for (let k = 0; k < 3; k++) {
      last = await call(
        "AUT-301",
        { ...cfg, outbox: o3, maxAttempts: 3, asOf: new Date(t).toISOString() },
        c,
      );
      t += 3600000;
    }
    assert.equal(last.dead, 1);
    const sms = new FakeSmtp();
    void sms;
  } finally {
    await smtp.close();
  }
  const quiet = await call(
    "AUT-301",
    {
      sms: { provider: "generic", baseUrl: "http://127.0.0.1:9/x" },
      outbox: [
        { to: "+254712345678", channel: "sms", stage: "s", message: "night", queuedAt: "q9" },
      ],
      asOf: "2026-11-01T20:30:00Z",
      allowInsecureLocal: "yes",
    },
    c,
  );
  assert.equal(quiet.deferred, 1);
  assert.equal(quiet.quietHoursNow, true);
  await assert.rejects(() => call("AUT-301", { maxAttempts: 0 }), /maxPerRun/);
});
// ---------------- AUT-303 ----------------
import { scoreSession } from "../core/lib/proctor.mjs";
import { ProctorClient } from "../web/proctor-client.js";
test("AUT-303 scoring rules: each signal adds exactly its documented points, caps hold, clean session is NO CONCERN, thresholds map to verdicts", () => {
  const sc = (events, o = {}) =>
      scoreSession(events, { durationMs: 3600000, endedMs: 600000, ...o }),
    hb = Array.from({ length: 60 }, (_, k) => ({ t: "hb", ms: (k + 1) * 10000 }));
  assert.equal(sc(hb).riskScore, 0);
  assert.equal(sc(hb).verdict, "NO CONCERN");
  assert.equal(
    sc([...hb, { t: "blur", ms: 1000 }, { t: "focus", ms: 3000 }]).riskScore,
    0,
    "2 s away is below the 3 s noise floor",
  );
  assert.equal(sc([...hb, { t: "blur", ms: 1000 }, { t: "focus", ms: 6000 }]).riskScore, 3);
  assert.equal(
    sc([...hb, { t: "hidden", ms: 1000 }, { t: "visible", ms: 41000 }]).riskScore,
    10 + 0,
  );
  assert.equal(sc([...hb, { t: "paste", ms: 5000, d: { len: 41 } }]).byRule.paste, 8);
  assert.equal(sc([...hb, { t: "paste", ms: 5000, d: { len: 40 } }]).riskScore, 0);
  assert.equal(
    sc([...hb, ...[1, 2, 3, 4, 5].map((k) => ({ t: "paste", ms: k * 1000, d: { len: 100 } }))])
      .byRule.paste,
    24,
    "paste capped",
  );
  assert.equal(
    sc([
      ...hb,
      { t: "devtools", ms: 9, d: { open: true } },
      { t: "devtools", ms: 99, d: { open: false } },
      { t: "devtools", ms: 199, d: { open: true } },
    ]).byRule.devtools,
    30,
  );
  assert.equal(
    sc([...hb, { t: "input", ms: 5, d: { chars: 80, ms: 1000 } }]).byRule["typing-burst"],
    10,
  );
  assert.equal(sc([...hb, { t: "input", ms: 5, d: { chars: 80, ms: 9000 } }]).riskScore, 0);
  assert.equal(sc([...hb, { t: "fs-exit", ms: 5 }, { t: "fs-exit", ms: 6 }]).byRule.fullscreen, 10);
  assert.equal(
    sc([
      ...hb,
      { t: "copy", ms: 1 },
      { t: "cut", ms: 2 },
      { t: "copy", ms: 3 },
      { t: "copy", ms: 4 },
    ]).byRule.copy,
    6,
  );
  const noHb = sc([]);
  assert.ok(noHb.byRule["client-silent"] >= 20, "a session with no heartbeats is suspicious");
  const gap = sc([...hb.filter((e) => e.ms < 100000 || e.ms > 200000)]);
  assert.equal(gap.byRule["client-silent"], 20, "120 s of silence = four 30-second blocks");
  const cam = (arr) =>
    sc(
      [
        ...hb,
        ...arr.map(([ms, faces, brightness = 0.5]) => ({ t: "cam", ms, d: { faces, brightness } })),
      ],
      { camRequired: true },
    );
  assert.equal(
    cam([
      [1000, 1],
      [6000, 0],
      [30000, 1],
    ]).byRule["face-absent"],
    10,
  );
  assert.equal(
    cam([
      [1000, 1],
      [6000, 0],
      [16000, 1],
    ]).riskScore,
    0,
  );
  assert.equal(
    cam([
      [1000, 2],
      [6000, 2],
      [11000, 1],
      [20000, 2],
    ]).byRule["multiple-faces"],
    40,
  );
  assert.equal(
    cam([
      [1000, 1, 0.01],
      [30000, 1, 0.01],
      [40000, 1, 0.5],
    ]).byRule["camera-covered"],
    5,
  );
  assert.equal(
    sc([...hb, { t: "cam-denied", ms: 1 }], { camRequired: true }).byRule["camera-denied"],
    15,
  );
  assert.equal(sc([...hb, { t: "cam-denied", ms: 1 }], { camRequired: false }).riskScore, 0);
  const heavy = sc([
    ...hb,
    { t: "devtools", ms: 1, d: { open: true } },
    { t: "paste", ms: 2, d: { len: 99 } },
  ]);
  assert.equal(heavy.riskScore, 33);
  assert.equal(heavy.verdict, "REVIEW RECOMMENDED");
  const worst = sc([
    ...hb,
    { t: "devtools", ms: 1, d: { open: true } },
    { t: "paste", ms: 2, d: { len: 99 } },
    { t: "paste", ms: 3, d: { len: 99 } },
  ]);
  assert.equal(worst.riskScore, 41);
  assert.equal(
    sc([
      ...hb,
      { t: "devtools", ms: 1, d: { open: true } },
      { t: "devtools", ms: 2, d: { open: false } },
      { t: "devtools", ms: 3, d: { open: true } },
      { t: "paste", ms: 2, d: { len: 99 } },
      { t: "paste", ms: 3, d: { len: 99 } },
      { t: "input", ms: 4, d: { chars: 99, ms: 100 } },
    ]).verdict,
    "LIKELY VIOLATION: reviewer must confirm",
  );
  assert.ok(
    sc([
      ...hb,
      ...Array.from({ length: 12 }, (_, k) => ({ t: "blur", ms: k * 20000 })).flatMap((e) => [
        e,
        { t: "focus", ms: e.ms + 50000 },
      ]),
    ]).riskScore <= 100,
  );
});
test("AUT-303 service: consent required; event validation (types, future timestamps, size); token binding; report explains every flag; review/appeal workflow; chain tamper detection; purge", async () => {
  const d = await call("AUT-303");
  assert.deepEqual(
    Object.keys(d.byRule).sort(),
    ["away", "camera-covered"]
      .filter((k) => k !== "camera-covered")
      .concat(["devtools", "face-absent", "fullscreen", "multiple-faces", "paste", "typing-burst"])
      .sort(),
  );
  assert.ok(d.riskScore >= 50 && /LIKELY/.test(d.verdict));
  assert.ok(d.flags.every((f) => f.why && f.at));
  assert.equal(d.evidenceChainIntact, true);
  const st = mkStore(),
    amy = ctxFor(st, "student1", "student"),
    tr = ctxFor(st, "trainer1", "trainer"),
    ad = ctxFor(st, "admin1", "admin"),
    ben = ctxFor(st, "student2", "student");
  let t = Date.parse("2026-11-01T08:00:00Z");
  for (const c of [amy, tr, ad, ben]) c.now = () => new Date(t);
  const A = (o, c = amy) => call("AUT-303", o, c);
  await assert.rejects(() => A({ action: "start" }), /informed consent/);
  const s = await A({
    action: "start",
    consent: "yes",
    exam: "NET-101",
    durationMin: 30,
    camRequired: "yes",
  });
  assert.ok(s.token.length > 20);
  assert.ok(s.collected.some((x) => /no images/.test(x)));
  t += 20000;
  let r = await A({
    action: "event",
    session: s.session,
    token: s.token,
    events: [
      { t: "hb", ms: 10000 },
      { t: "blur", ms: 12000 },
      { t: "focus", ms: 19000 },
      { t: "bogus", ms: 1 },
      { t: "paste", ms: 99999999 },
      { t: "paste", ms: 15000, d: { len: 300, secret: "text", nested: { a: 1 } } },
    ],
  });
  assert.equal(r.accepted, 4);
  assert.equal(r.rejected.length, 2);
  assert.match(r.rejected.join(), /unknown event type "bogus"/);
  assert.match(r.rejected.join(), /outside the session/);
  await assert.rejects(
    () => A({ action: "event", session: s.session, token: "wrong", events: [{ t: "hb", ms: 1 }] }),
    /wrong session token/,
  );
  await assert.rejects(
    () =>
      A({ action: "event", session: s.session, token: s.token, events: [{ t: "hb", ms: 1 }] }, ben),
    /not your session/,
  );
  await assert.rejects(
    () => A({ action: "event", session: s.session, token: s.token, events: [] }),
    /1-500/,
  );
  await assert.rejects(() => A({ action: "report", session: s.session }, ben), /not your session/);
  const stored = st.scope("proctor").get("sess:" + s.session);
  assert.deepEqual(
    stored.events.find((e) => e.t === "paste").d,
    { len: 300 },
    "only numeric/boolean details are kept: no free text",
  );
  t += 40000;
  const end = await A({ action: "end", session: s.session, token: s.token });
  assert.equal(end.status, "ENDED");
  assert.equal(end.byRule.away, 3);
  assert.equal(end.byRule.paste, 8);
  assert.ok(end.flags.some((f) => /pasted 300/.test(f.why)));
  assert.equal(end.evidenceChainIntact, true);
  await assert.rejects(
    () => A({ action: "event", session: s.session, token: s.token, events: [{ t: "hb", ms: 1 }] }),
    /ENDED/,
  );
  await assert.rejects(
    () =>
      A(
        { action: "review", session: s.session, decision: "cleared", note: "ok long enough note" },
        amy,
      ),
    /trainer/,
  );
  await assert.rejects(
    () => A({ action: "review", session: s.session, note: "short" }, tr),
    /at least 10/,
  );
  const rv = await A(
    {
      action: "review",
      session: s.session,
      decision: "cleared",
      note: "Paste was the exam question template.",
    },
    tr,
  );
  assert.equal(rv.review.decision, "cleared");
  await assert.rejects(
    () =>
      A(
        {
          action: "review",
          session: s.session,
          decision: "confirmed",
          note: "changing my mind later",
        },
        tr,
      ),
    /already reviewed/,
  );
  await assert.rejects(
    () => A({ action: "appeal", session: s.session, note: "not my report really" }, ben),
    /Only the student/,
  );
  const ap = await A({
    action: "appeal",
    session: s.session,
    note: "I switched windows by accident.",
  });
  assert.ok(ap.appeal.text);
  await A(
    {
      action: "review",
      session: s.session,
      decision: "inconclusive",
      note: "Re-examined after the appeal.",
    },
    tr,
  );
  const copy = structuredClone(st.scope("proctor").get("sess:" + s.session));
  copy.chain[1].hash = "0".repeat(40);
  st.scope("proctor").put("sess:" + s.session, copy);
  assert.equal((await A({ action: "report", session: s.session }, tr)).evidenceChainIntact, false);
  assert.equal((await A({ action: "list" }, tr)).sessions.length, 1);
  assert.equal((await A({ action: "list", examFilter: "OTHER" }, tr)).sessions.length, 0);
  await assert.rejects(() => A({ action: "list" }, amy), /Staff only/);
  t += 40 * 86400000;
  await assert.rejects(() => A({ action: "purge" }, tr), /Admin only/);
  assert.equal((await A({ action: "purge" }, ad)).purged, 1);
  assert.equal(st.scope("proctor").keys("sess:").length, 0, "purged sessions are really gone");
});
test("AUT-303 browser module: with a simulated DOM it captures focus, visibility, full-screen, clipboard, devtools, typing bursts and heartbeats, batches them, retries a failed send and detaches cleanly", async () => {
  const mkTarget = () => {
      const m = {};
      return {
        addEventListener: (t, f) => (m[t] ||= []).push(f),
        removeEventListener: (t, f) => {
          m[t] = (m[t] || []).filter((x) => x !== f);
        },
        fire: (t, e = {}) => (m[t] || []).forEach((f) => f(e)),
        count: (t) => (m[t] || []).length,
      };
    },
    doc = Object.assign(mkTarget(), { visibilityState: "visible", fullscreenElement: {} }),
    win = Object.assign(mkTarget(), {
      outerWidth: 1200,
      innerWidth: 1200,
      outerHeight: 800,
      innerHeight: 800,
    });
  let clock = 1000,
    sent = [],
    fail = false;
  const p = new ProctorClient({
    send: async (b) => {
      if (fail) throw new Error("offline");
      sent.push(...b);
    },
    doc,
    win,
    now: () => clock,
    heartbeatMs: 1e9,
    flushMs: 1e9,
  });
  p.start();
  clock += 5000;
  win.fire("blur");
  clock += 3000;
  win.fire("focus");
  doc.visibilityState = "hidden";
  doc.fire("visibilitychange");
  doc.visibilityState = "visible";
  doc.fire("visibilitychange");
  doc.fullscreenElement = null;
  doc.fire("fullscreenchange");
  doc.fire("paste", { clipboardData: { getData: () => "x".repeat(250) } });
  doc.fire("copy");
  doc.fire("contextmenu");
  win.innerWidth = 700;
  win.fire("resize");
  for (let k = 0; k < 7; k++) {
    clock += 100;
    doc.fire("input", { data: "abcdefghij" });
  }
  p.push("hb");
  fail = true;
  await p.flush();
  assert.equal(sent.length, 0);
  assert.ok(p.q.length >= 10, "unsent events are kept for the next flush");
  fail = false;
  await p.flush();
  const types = sent.map((e) => e.t);
  assert.deepEqual(
    types.filter((t) =>
      ["blur", "focus", "hidden", "visible", "fs-exit", "copy", "ctx", "devtools", "hb"].includes(
        t,
      ),
    ),
    ["blur", "focus", "hidden", "visible", "fs-exit", "copy", "ctx", "devtools", "hb"],
  );
  assert.equal(sent.find((e) => e.t === "paste").d.len, 250);
  assert.equal(sent.find((e) => e.t === "blur").ms, 5000);
  assert.equal(sent.find((e) => e.t === "focus").ms, 8000);
  assert.equal(sent.find((e) => e.t === "input").d.chars >= 60, true);
  assert.equal(sent.find((e) => e.t === "devtools").d.open, true);
  assert.ok(sent.every((e, k, a) => !k || e.ms >= a[k - 1].ms));
  await p.stop();
  assert.equal(doc.count("paste"), 0);
  assert.equal(win.count("blur"), 0);
  const flat = JSON.stringify(sent);
  assert.ok(!flat.includes("abcdefghij"), "typed characters are never sent");
  const sc = scoreSession(sent, { durationMs: 3600000, endedMs: 9000 });
  assert.ok(sc.byRule.paste && sc.byRule.devtools && sc.byRule.fullscreen);
});
