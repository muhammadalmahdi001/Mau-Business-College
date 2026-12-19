// Batch A4 — email and SMS are actually transmitted (was: log "would send" and report success).
import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { buildMessage, dotStuff, sendSmtp, smtpConfigFromEnv } from "../src/lib/smtp-client.js";
import { dispatchNotification, normaliseMsisdn, sendSms } from "../src/lib/notify.js";

function fakeSmtp(opts: { rejectRcpt?: boolean } = {}) {
  const log: string[] = [];
  let data = "";
  const server = net.createServer((s) => {
    s.setEncoding("utf8");
    s.write("220 fake ESMTP\r\n");
    let inData = false;
    let buf = "";
    s.on("data", (d: string) => {
      buf += d;
      let i: number;
      while (inData ? buf.includes("\r\n.\r\n") : (i = buf.indexOf("\r\n")) >= 0) {
        if (inData) {
          const end = buf.indexOf("\r\n.\r\n");
          data = buf.slice(0, end);
          buf = buf.slice(end + 5);
          inData = false;
          s.write("250 queued\r\n");
          continue;
        }
        const line = buf.slice(0, i!);
        buf = buf.slice(i! + 2);
        log.push(line);
        if (line.startsWith("EHLO")) s.write("250-fake\r\n250 AUTH PLAIN LOGIN\r\n");
        else if (line.startsWith("AUTH PLAIN"))
          s.write(
            Buffer.from(line.slice(11), "base64").toString() === "\0u\0p"
              ? "235 ok\r\n"
              : "535 bad\r\n",
          );
        else if (line.startsWith("RCPT"))
          s.write(opts.rejectRcpt ? "550 no such user\r\n" : "250 ok\r\n");
        else if (line.startsWith("DATA")) {
          inData = true;
          s.write("354 go\r\n");
        } else if (line.startsWith("QUIT")) {
          s.write("221 bye\r\n");
          s.end();
        } else s.write("250 ok\r\n");
      }
    });
  });
  return new Promise<{ port: number; log: string[]; data: () => string; close: () => void }>(
    (resolve) =>
      server.listen(0, "127.0.0.1", () =>
        resolve({
          port: (server.address() as net.AddressInfo).port,
          log,
          data: () => data,
          close: () => server.close(),
        }),
      ),
  );
}

test("message builder encodes UTF-8, blocks header injection and dot-stuffs", () => {
  const m = buildMessage({
    from: "Measur <no-reply@measur.ac.ke>",
    to: "a@b.com\r\nBcc: evil@x.com",
    subject: "Réinitialiser",
    text: ".leading dot\nline2",
  });
  assert.ok(!/\r\nBcc:/i.test(m));
  assert.match(m, /Subject: =\?UTF-8\?B\?/);
  assert.equal(dotStuff(".x\r\n.y"), "..x\r\n..y");
  const body = m.split("\r\n\r\n")[1].replace(/\r\n/g, "");
  assert.equal(Buffer.from(body, "base64").toString("utf8"), ".leading dot\r\nline2");
});

test("sendSmtp authenticates, addresses and delivers over a real socket", async () => {
  const srv = await fakeSmtp();
  try {
    await sendSmtp(
      { host: "127.0.0.1", port: srv.port, user: "u", pass: "p" },
      { from: "no-reply@measur.ac.ke", to: "student@example.com", subject: "Reset", text: "link" },
    );
    assert.ok(srv.log.some((l) => l === "MAIL FROM:<no-reply@measur.ac.ke>"));
    assert.ok(srv.log.some((l) => l === "RCPT TO:<student@example.com>"));
    assert.match(srv.data(), /Subject: Reset/);
  } finally {
    srv.close();
  }
});

test("sendSmtp rejects on a refused recipient and on bad credentials", async () => {
  const bad = await fakeSmtp({ rejectRcpt: true });
  try {
    await assert.rejects(
      sendSmtp(
        { host: "127.0.0.1", port: bad.port },
        { from: "a@b.c", to: "x@y.z", subject: "s", text: "t" },
      ),
      /550/,
    );
    await assert.rejects(
      sendSmtp(
        { host: "127.0.0.1", port: bad.port, user: "u", pass: "wrong" },
        { from: "a@b.c", to: "x@y.z", subject: "s", text: "t" },
      ),
      /535/,
    );
  } finally {
    bad.close();
  }
});

test("dispatchNotification email reports honest sent flag", async () => {
  const keep = { ...process.env };
  try {
    delete process.env.SMTP_HOST;
    assert.deepEqual(
      await dispatchNotification({ channel: "email", to: "a@b.c", title: "t", body: "b" }),
      { sent: false, reason: "SMTP not configured" },
    );
    const srv = await fakeSmtp();
    Object.assign(process.env, {
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(srv.port),
      SMTP_FROM: "no-reply@measur.ac.ke",
    });
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    assert.deepEqual(
      await dispatchNotification({ channel: "email", to: "a@b.c", title: "t", body: "b" }),
      { sent: true },
    );
    srv.close();
    process.env.SMTP_PORT = "1"; // refused connection
    assert.equal(
      (await dispatchNotification({ channel: "email", to: "a@b.c", title: "t", body: "b" })).sent,
      false,
    );
  } finally {
    process.env = keep;
  }
});

test("smtpConfigFromEnv defaults and implicit TLS on 465", () => {
  assert.equal(smtpConfigFromEnv({}), null);
  assert.equal(smtpConfigFromEnv({ SMTP_HOST: "h" } as NodeJS.ProcessEnv), null); // no From address
  const c = smtpConfigFromEnv({
    SMTP_HOST: "h",
    SMTP_PORT: "465",
    SMTP_USER: "me@x.y",
  } as NodeJS.ProcessEnv)!;
  assert.deepEqual([c.port, c.secure, c.from], [465, true, "me@x.y"]);
});

test("SMS normalises Kenyan numbers and checks the gateway's per-recipient status", async () => {
  assert.equal(normaliseMsisdn("0712 345 678"), "+254712345678");
  assert.equal(normaliseMsisdn("254112345678"), "+254112345678");
  assert.equal(normaliseMsisdn("12"), null);
  const env = {
    AFRICASTALKING_API_KEY: "k",
    AFRICASTALKING_USERNAME: "sandbox",
  } as NodeJS.ProcessEnv;
  let seen: { url: string; body: string } | null = null;
  const ok = (async (url: string, init: RequestInit) => {
    seen = { url, body: String(init.body) };
    return new Response(
      JSON.stringify({ SMSMessageData: { Recipients: [{ statusCode: 101, status: "Success" }] } }),
    );
  }) as unknown as typeof fetch;
  assert.deepEqual(
    await sendSms({ channel: "sms", to: "0712345678", title: "Fees", body: "Due" }, env, ok),
    { sent: true },
  );
  assert.match(seen!.url, /sandbox\.africastalking\.com\/version1\/messaging/);
  assert.match(seen!.body, /to=%2B254712345678/);
  const rejected = (async () =>
    new Response(
      JSON.stringify({
        SMSMessageData: { Recipients: [{ statusCode: 403, status: "InvalidPhoneNumber" }] },
      }),
    )) as unknown as typeof fetch;
  assert.equal(
    (await sendSms({ channel: "sms", to: "0712345678", title: "t", body: "b" }, env, rejected))
      .sent,
    false,
  );
  assert.equal(
    (
      await sendSms(
        { channel: "sms", to: "0712345678", title: "t", body: "b" },
        {} as NodeJS.ProcessEnv,
      )
    ).sent,
    false,
  );
});
