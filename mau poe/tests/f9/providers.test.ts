import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import tls from "node:tls";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  smtpSend,
  smtpVerify,
  smsSend,
  smsVerify,
  normalisePhone,
  providersFromEnv,
} from "../../src/backend/runtime/providers";
import { makeNotifier } from "../../src/backend/runtime/host-notifier";

interface Got {
  mailFrom?: string;
  rcpt: string[];
  data?: string;
  auth?: string;
  tlsUsed: boolean;
}
function cert() {
  const d = mkdtempSync(join(tmpdir(), "cert-"));
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      join(d, "k.pem"),
      "-out",
      join(d, "c.pem"),
      "-days",
      "2",
      "-subj",
      "/CN=localhost",
    ],
    { stdio: "ignore" },
  );
  return {
    key: readFileSync(join(d, "k.pem")),
    cert: readFileSync(join(d, "c.pem")),
    done: () => rmSync(d, { recursive: true, force: true }),
  };
}
/** A small SMTP server: EHLO, optional STARTTLS, AUTH PLAIN, MAIL, RCPT, DATA, QUIT. `rejectRcpt` and `badAuth` simulate refusals. */
async function smtpServer(
  o: { starttls?: boolean; implicitTls?: boolean; requireAuth?: string; rejectRcpt?: boolean } = {},
) {
  const c = cert();
  const got: Got = { rcpt: [], tlsUsed: false };
  const handle = (sock: net.Socket) => {
    let inData = false;
    let buf = "";
    let current: net.Socket = sock;
    const w = (s: string) => current.write(s + "\r\n");
    let secured = !!o.implicitTls;
    const onData = (d: Buffer) => {
      buf += d.toString("utf8");
      let i;
      while (!inData && (i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        cmd(line);
      }
      if (inData && buf.includes("\r\n.\r\n")) {
        got.data = buf.slice(0, buf.indexOf("\r\n.\r\n"));
        buf = "";
        inData = false;
        w("250 queued");
      }
    };
    const cmd = (line: string) => {
      const u = line.toUpperCase();
      if (u.startsWith("EHLO")) {
        current.write(
          `250-localhost\r\n${o.starttls && !secured ? "250-STARTTLS\r\n" : ""}250 AUTH PLAIN\r\n`,
        );
      } else if (u === "STARTTLS") {
        w("220 go");
        current.removeListener("data", onData);
        const t = new tls.TLSSocket(current, { isServer: true, key: c.key, cert: c.cert });
        current = t;
        secured = true;
        got.tlsUsed = true;
        t.on("data", onData);
      } else if (u.startsWith("AUTH PLAIN")) {
        got.auth = Buffer.from(line.slice(11), "base64").toString("utf8");
        w(o.requireAuth && got.auth !== o.requireAuth ? "535 bad credentials" : "235 ok");
      } else if (u.startsWith("MAIL FROM")) {
        got.mailFrom = line.slice(10);
        w("250 ok");
      } else if (u.startsWith("RCPT TO")) {
        if (o.rejectRcpt) w("550 no such user");
        else {
          got.rcpt.push(line.slice(8));
          w("250 ok");
        }
      } else if (u === "DATA") {
        inData = true;
        w("354 go");
      } else if (u === "QUIT") {
        w("221 bye");
        current.end();
      } else w("502 what");
    };
    w("220 localhost ready");
    sock.on("data", onData);
    sock.on("error", () => {});
  };
  const server = o.implicitTls
    ? tls.createServer({ key: c.key, cert: c.cert }, (s) => {
        got.tlsUsed = true;
        handle(s as unknown as net.Socket);
      })
    : net.createServer(handle);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: (server.address() as net.AddressInfo).port,
    got,
    close: () =>
      new Promise<void>((r) => {
        server.close(() => r());
        c.done();
      }),
  };
}
const body = Buffer.from("Habari. Your portfolio was verified ✓", "utf8").toString("base64");

test("POE-F9-MAIL-001: a message goes through SMTP with sign-in, correct envelope and a readable UTF-8 body", async () => {
  const s = await smtpServer({ requireAuth: "\0mailer\0s3cret" });
  try {
    const r = await smtpSend(
      {
        host: "127.0.0.1",
        port: s.port,
        secure: false,
        user: "mailer",
        pass: "s3cret",
        from: "MEASUR <no-reply@college.ac.ke>",
      },
      {
        to: "learner@example.com",
        subject: "Matokeo ✓ ready",
        body: "Habari. Your portfolio was verified ✓",
      },
    );
    assert.match(r.ref, /^smtp:</);
    assert.equal(s.got.mailFrom, "<no-reply@college.ac.ke>");
    assert.deepEqual(s.got.rcpt, ["<learner@example.com>"]);
    assert.match(s.got.data!, /Subject: =\?UTF-8\?B\?/);
    assert.ok(s.got.data!.replace(/\r\n/g, "").includes(body));
    assert.match(s.got.data!, /From: MEASUR <no-reply@college.ac.ke>/);
  } finally {
    await s.close();
  }
});
test("POE-F9-MAIL-002: STARTTLS is used when offered, and implicit TLS works on its own port", async () => {
  const a = await smtpServer({ starttls: true });
  try {
    await smtpSend(
      {
        host: "127.0.0.1",
        port: a.port,
        secure: false,
        from: "a@college.ac.ke",
        rejectUnauthorized: false,
      },
      { to: "x@example.com", subject: "s", body: "b" },
    );
    assert.equal(a.got.tlsUsed, true);
  } finally {
    await a.close();
  }
  const b = await smtpServer({ implicitTls: true });
  try {
    await smtpSend(
      {
        host: "127.0.0.1",
        port: b.port,
        secure: true,
        from: "a@college.ac.ke",
        rejectUnauthorized: false,
      },
      { to: "x@example.com", subject: "s", body: "b" },
    );
    assert.equal(b.got.tlsUsed, true);
  } finally {
    await b.close();
  }
});
test("POE-F9-MAIL-003: wrong password, refused recipient and an unreachable server each fail with a clear reason (so the outbox retries)", async () => {
  const a = await smtpServer({ requireAuth: "\0u\0right" });
  try {
    await assert.rejects(
      () =>
        smtpVerify({
          host: "127.0.0.1",
          port: a.port,
          secure: false,
          user: "u",
          pass: "wrong",
          from: "a@b.co",
        }),
      /sign-in to the mail server was refused/,
    );
  } finally {
    await a.close();
  }
  const b = await smtpServer({ rejectRcpt: true });
  try {
    await assert.rejects(
      () =>
        smtpSend(
          { host: "127.0.0.1", port: b.port, secure: false, from: "a@college.ac.ke" },
          { to: "nobody@example.com", subject: "s", body: "b" },
        ),
      /recipient refused: 550/,
    );
  } finally {
    await b.close();
  }
  await assert.rejects(() =>
    smtpSend(
      { host: "127.0.0.1", port: 1, secure: false, from: "a@college.ac.ke", timeoutMs: 1000 },
      { to: "x@example.com", subject: "s", body: "b" },
    ),
  );
});
test("POE-F9-MAIL-004: header injection and non-local servers without encryption are refused", async () => {
  const cfg = { host: "127.0.0.1", port: 1, secure: false, from: "a@college.ac.ke" };
  await assert.rejects(
    () => smtpSend(cfg, { to: "x@example.com", subject: "hi\r\nBcc: evil@example.com", body: "b" }),
    /line breaks/,
  );
  await assert.rejects(
    () =>
      smtpSend(cfg, { to: "x@example.com\r\nRCPT TO:<evil@example.com>", subject: "s", body: "b" }),
    /line breaks/,
  );
  await assert.rejects(
    () => smtpSend(cfg, { to: "not-an-address", subject: "s", body: "b" }),
    /valid email/,
  );
});

/** Stand-in for Africa's Talking. */
async function smsServer(o: { statusCode?: number; http?: number; badKey?: boolean } = {}) {
  const calls: Array<{ path: string; apiKey?: string; form: URLSearchParams }> = [];
  const srv = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      calls.push({
        path: req.url!,
        apiKey: String(req.headers.apikey),
        form: new URLSearchParams(b),
      });
      if (o.badKey) {
        res.writeHead(401);
        return void res.end('{"message":"bad key"}');
      }
      if (req.url!.startsWith("/version1/user")) {
        res.writeHead(200);
        return void res.end('{"UserData":{"balance":"KES 120.5000"}}');
      }
      res.writeHead(o.http ?? 201, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          SMSMessageData: {
            Message: "Sent to 1/1",
            Recipients: [
              {
                statusCode: o.statusCode ?? 101,
                status: o.statusCode ? "InvalidPhoneNumber" : "Success",
                messageId: "ATXid_1",
                number: "+254712345678",
              },
            ],
          },
        }),
      );
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${(srv.address() as net.AddressInfo).port}`,
    calls,
    close: () =>
      new Promise<void>((r) => {
        srv.closeAllConnections?.();
        srv.close(() => r());
      }),
  };
}
const smsCfg = (url: string) => ({
  provider: "africastalking" as const,
  username: "college",
  apiKey: "KEY123",
  senderId: "MEASUR",
  baseUrl: url,
  defaultCountryCode: "254",
});

test("POE-F9-SMS-001: an SMS is sent with the key in the header, a normalised number and the sender id; credentials can be checked without sending", async () => {
  const s = await smsServer();
  try {
    const r = await smsSend(smsCfg(s.url), {
      to: "0712 345 678",
      body: "Your portfolio was verified.",
    });
    assert.equal(r.ref, "sms:ATXid_1");
    const c = s.calls[0];
    assert.equal(c.apiKey, "KEY123");
    assert.equal(c.form.get("to"), "+254712345678");
    assert.equal(c.form.get("from"), "MEASUR");
    assert.equal(c.form.get("username"), "college");
    assert.deepEqual(await smsVerify(smsCfg(s.url)), { ok: true, balance: "KES 120.5000" });
  } finally {
    await s.close();
  }
});
test("POE-F9-SMS-002: a rejected number, a bad key and a server error all throw with a clear message", async () => {
  const a = await smsServer({ statusCode: 403 });
  try {
    await assert.rejects(
      () => smsSend(smsCfg(a.url), { to: "+254712345678", body: "x" }),
      /SMS was not sent: InvalidPhoneNumber/,
    );
  } finally {
    await a.close();
  }
  const b = await smsServer({ badKey: true });
  try {
    await assert.rejects(() => smsVerify(smsCfg(b.url)), /refused the username or API key/);
    await assert.rejects(
      () => smsSend(smsCfg(b.url), { to: "+254712345678", body: "x" }),
      /HTTP 401/,
    );
  } finally {
    await b.close();
  }
  await assert.rejects(() =>
    smsSend(smsCfg("http://127.0.0.1:1"), { to: "+254712345678", body: "x" }),
  );
});
test("POE-F9-SMS-003: phone numbers are normalised and nonsense is refused", () => {
  for (const [i, o] of [
    ["+254712345678", "+254712345678"],
    ["0712345678", "+254712345678"],
    ["254712345678", "+254712345678"],
    ["0712-345-678", "+254712345678"],
    ["00254712345678", "+254712345678"],
  ])
    assert.equal(normalisePhone(i, "254"), o);
  for (const bad of ["abc", "123", "071234"]) assert.throws(() => normalisePhone(bad, "254"));
});

test("POE-F9-NOTIFY-001: the notifier delivers by SMTP and SMS when configured, and a failure throws so the outbox keeps the message", async () => {
  const m = await smtpServer();
  const s = await smsServer();
  const rt: any = { store: { get: () => null }, clock: () => new Date() };
  try {
    const n = makeNotifier(() => rt, null, {
      smtp: { host: "127.0.0.1", port: m.port, secure: false, from: "a@college.ac.ke" },
      sms: smsCfg(s.url),
    });
    assert.match(
      (
        await n.send({
          channel: "email",
          to: "x@example.com",
          subject: "S",
          body: "B",
          dedupeKey: "k1",
        })
      ).ref,
      /^smtp:/,
    );
    assert.match(
      (await n.send({ channel: "sms", to: "0712345678", subject: "", body: "B", dedupeKey: "k2" }))
        .ref,
      /^sms:/,
    );
    const down = makeNotifier(() => rt, null, {
      smtp: { host: "127.0.0.1", port: 1, secure: false, from: "a@college.ac.ke", timeoutMs: 800 },
    });
    await assert.rejects(() =>
      down.send({
        channel: "email",
        to: "x@example.com",
        subject: "S",
        body: "B",
        dedupeKey: "k3",
      }),
    );
  } finally {
    await m.close();
    await s.close();
  }
});

test("POE-F9-NOTIFY-002: environment settings are validated by name; the sandbox and clear-text endpoints are refused in production", () => {
  const ok = providersFromEnv(
    {
      POE_SMTP_HOST: "smtp.example.com",
      POE_SMTP_FROM: "MEASUR <no-reply@college.ac.ke>",
      POE_SMTP_USER: "u",
      POE_SMTP_PASSWORD: "p",
      POE_AT_USERNAME: "college",
      POE_AT_API_KEY: "k",
    },
    true,
  );
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.providers.smtp?.port, 587);
  assert.equal(ok.providers.sms?.baseUrl, "https://api.africastalking.com");
  const bad = providersFromEnv(
    {
      POE_SMTP_HOST: "smtp.example.com",
      POE_SMTP_USER: "u",
      POE_AT_USERNAME: "sandbox",
      POE_AT_API_KEY: "k",
    },
    true,
  ).errors.join("\n");
  assert.match(bad, /POE_SMTP_FROM/);
  assert.match(bad, /POE_SMTP_PASSWORD/);
  assert.match(bad, /sandbox/);
  assert.match(providersFromEnv({}, true).warnings.join("\n"), /notifications\.log/);
  assert.deepEqual(providersFromEnv({}, false).warnings, []);
});
