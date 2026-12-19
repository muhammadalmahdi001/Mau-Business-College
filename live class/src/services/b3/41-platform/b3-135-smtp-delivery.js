// B3-135: real SMTP delivery for the e-mail job (EHLO, optional STARTTLS or implicit TLS, AUTH PLAIN/LOGIN, MAIL/RCPT/DATA with dot-stuffing and header-injection guard); falls back to the simulated outbox file when no SMTP host is configured.
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
export const clean = s =>
  String(s ?? '')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 250);
export const buildMessage = ({ from, to, subject, text }) =>
  [
    `From: ${clean(from)}`,
    `To: ${clean(to)}`,
    `Subject: =?UTF-8?B?${Buffer.from(clean(subject)).toString('base64')}?=`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    String(text ?? '')
      .replace(/\r?\n/g, '\r\n')
      .replace(/^\./gm, '..'),
  ].join('\r\n');
export function smtpSend(o, msg) {
  return new Promise((resolve, reject) => {
    let sock,
      buf = '',
      waiter = null,
      done = false;
    const fail = e => {
      if (!done) {
        done = true;
        try {
          sock?.destroy();
        } catch {}
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    };
    const onData = d => {
      buf += d.toString();
      const lines = buf.split('\r\n');
      if (lines.length > 1 && /^\d{3} /.test(lines[lines.length - 2] || '')) {
        const out = lines.slice(0, -1);
        buf = '';
        const w = waiter;
        waiter = null;
        w?.({ code: +out[out.length - 1].slice(0, 3), text: out.join('\n') });
      }
    };
    const read = () =>
      new Promise(res => {
        waiter = res;
      });
    const cmd = async (c, ok) => {
      sock.write(c + '\r\n');
      const r = await read();
      if (!ok.includes(r.code)) throw new Error(`SMTP ${r.code}: ${r.text.slice(0, 120)}`);
      return r;
    };
    const attach = s => {
      sock = s;
      s.setTimeout(15000, () => fail('smtp_timeout'));
      s.on('error', fail);
      s.on('data', onData);
    };
    const run = async () => {
      const g = await read();
      if (g.code !== 220) throw new Error('SMTP greeting ' + g.code);
      let e = await cmd('EHLO measur.local', [250]);
      if (!o.secure && /STARTTLS/i.test(e.text) && o.starttls !== false) {
        await cmd('STARTTLS', [220]);
        sock.removeAllListeners('data');
        const t = tls.connect({
          socket: sock,
          servername: o.host,
          rejectUnauthorized: o.rejectUnauthorized !== false,
        });
        await new Promise((ok, no) => {
          t.once('secureConnect', ok);
          t.once('error', no);
        });
        attach(t);
        e = await cmd('EHLO measur.local', [250]);
      }
      if (o.user) {
        if (/AUTH[^\n]*PLAIN/i.test(e.text))
          await cmd('AUTH PLAIN ' + Buffer.from(`\0${o.user}\0${o.pass}`).toString('base64'), [235]);
        else {
          await cmd('AUTH LOGIN', [334]);
          await cmd(Buffer.from(o.user).toString('base64'), [334]);
          await cmd(Buffer.from(o.pass).toString('base64'), [235]);
        }
      }
      await cmd(`MAIL FROM:<${clean(o.from)}>`, [250]);
      await cmd(`RCPT TO:<${clean(o.to)}>`, [250, 251]);
      await cmd('DATA', [354]);
      sock.write(msg + '\r\n.\r\n');
      const r = await read();
      if (r.code !== 250) throw new Error(`SMTP ${r.code}: ${r.text.slice(0, 120)}`);
      await cmd('QUIT', [221]).catch(() => {});
      done = true;
      sock.end();
      return r.text;
    };
    const s = o.secure
      ? tls.connect({
          host: o.host,
          port: o.port,
          servername: o.host,
          rejectUnauthorized: o.rejectUnauthorized !== false,
        })
      : net.connect({ host: o.host, port: o.port });
    attach(s);
    run().then(resolve, fail);
  });
}
export default {
  id: 'smtp-delivery',
  order: 200.1,
  group: 'platform',
  codes: {
    'B3-135': [
      'P',
      'SMTP delivery: STARTTLS/TLS, AUTH, dot-stuffing, header-injection guard, simulated fallback',
      'verified only against a local test SMTP server, never against a real provider; no bounce handling, DKIM or SPF',
    ],
  },
  closes: {
    'LC-355': [
      'P',
      'Email via SMTP when LC_SMTP_HOST is set (else simulated outbox); untested against a live provider, no bounce handling',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'E-mail delivery',
    summary:
      'Set LC_SMTP_HOST, LC_SMTP_PORT, LC_SMTP_USER, LC_SMTP_PASS, LC_SMTP_FROM (and LC_SMTP_SECURE=1 for port 465). Until then mail goes to the simulated outbox file. "Send test" sends one message to your own address using the real configured path.',
    actions: [
      {
        id: 'status',
        label: 'Status',
        method: 'GET',
        path: '/api/v1/b3/smtp/status',
        fields: [],
        auto: true,
        render: { type: 'kv' },
      },
      {
        id: 'test',
        label: 'Send test to me',
        method: 'POST',
        path: '/api/v1/b3/smtp/test',
        fields: [{ name: 'to', label: 'Address' }],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const env = () => ({
      host: process.env.LC_SMTP_HOST,
      port: +(process.env.LC_SMTP_PORT || 587),
      user: process.env.LC_SMTP_USER,
      pass: process.env.LC_SMTP_PASS,
      from: process.env.LC_SMTP_FROM || 'no-reply@measur.local',
      secure: process.env.LC_SMTP_SECURE === '1',
      starttls: process.env.LC_SMTP_STARTTLS !== '0',
      rejectUnauthorized: process.env.LC_SMTP_INSECURE !== '1',
    });
    const stats = { sent: 0, failed: 0, lastError: null, lastOkAt: null };
    const outbox = path.join(ctx.cfg.dataDir, 'outbox');
    fs.mkdirSync(outbox, { recursive: true });
    const emailOf = p =>
      String(p.to).includes('@') ? p.to : ctx.db.t('users').find(u => u.externalId === p.to)?.email;
    ctx.b3.smtp = {
      send: (to, subject, text) =>
        smtpSend({ ...env(), to }, buildMessage({ from: env().from, to, subject, text })),
    };
    ctx.jobs.handle('email', async p => {
      const o = env();
      const rec = p.notificationId ? ctx.db.t('notifications').get(p.notificationId) : null;
      if (!o.host) {
        fs.appendFileSync(
          path.join(outbox, 'email.jsonl'),
          JSON.stringify({ ...p, sentAt: Date.now(), simulated: true }) + '\n',
        );
        if (rec) ctx.db.t('notifications').update(rec.id, { emailStatus: 'delivered' });
        return;
      }
      const to = emailOf(p);
      if (!to || !/^[^@\s]+@[^@\s]+$/.test(to)) {
        if (rec) ctx.db.t('notifications').update(rec.id, { emailStatus: 'no_address' });
        return;
      }
      try {
        await smtpSend(
          { ...o, to },
          (ctx.b11?.dkim?.sign || (m => m))(
            buildMessage({ from: o.from, to, subject: p.subject, text: p.preview }),
          ),
        );
        stats.sent++;
        stats.lastOkAt = Date.now();
        if (rec) ctx.db.t('notifications').update(rec.id, { emailStatus: 'delivered' });
      } catch (e) {
        stats.failed++;
        stats.lastError = String(e.message).slice(0, 160);
        throw e;
      }
    });
    ctx.route('GET', '/api/v1/b3/smtp/status', { need: 'any', roles: ['admin'] }, () => {
      const o = env();
      return {
        mode: o.host ? 'smtp' : 'simulated outbox',
        host: o.host || null,
        port: o.host ? o.port : null,
        auth: !!o.user,
        tls: o.secure ? 'implicit' : o.starttls ? 'STARTTLS if offered' : 'none',
        ...stats,
      };
    });
    ctx.route('POST', '/api/v1/b3/smtp/test', { need: 'any', roles: ['admin'] }, async r => {
      const b = ctx.validate(r.body, { to: 'str:3..120' });
      if (!env().host) return { delivered: false, note: 'No SMTP host configured: nothing sent.' };
      const t = await ctx.b3.smtp
        .send(b.to, 'MAU Business College test message', 'If you can read this, SMTP delivery works.')
        .then(
          x => ({ delivered: true, reply: String(x).slice(0, 100) }),
          e => ({ delivered: false, error: String(e.message).slice(0, 160) }),
        );
      ctx.kit.audit('smtp.test', { ok: t.delivered }, { actorId: r.user.id, actorRole: 'admin' });
      return t;
    });
  },
};
