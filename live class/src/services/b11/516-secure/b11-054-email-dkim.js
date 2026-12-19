// B11-054: outgoing e-mail is DKIM-signed (RSA-SHA256, relaxed/relaxed) and the sender's DNS (SPF, DKIM key, DMARC) is checked, so mail reaches inboxes (LC-355).
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { readFileSync } from 'node:fs';
import { multi, act } from '../../../lib/b11.js';
const relaxHeader = (name, value) =>
  name.toLowerCase() +
  ':' +
  String(value)
    .replace(/\r?\n[ \t]+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
const relaxBody = body => {
  let b = String(body)
    .replace(/\r?\n/g, '\r\n')
    .split('\r\n')
    .map(l => l.replace(/[ \t]+/g, ' ').replace(/ $/, ''))
    .join('\r\n');
  b = b.replace(/(\r\n)*$/, '');
  return b ? b + '\r\n' : '';
};
export function dkimSign(
  message,
  {
    domain,
    selector,
    privateKeyPem,
    headers = ['from', 'to', 'subject', 'date', 'mime-version'],
    now = Math.floor(Date.now() / 1000),
  },
) {
  const i = message.indexOf('\r\n\r\n');
  const head = message.slice(0, i),
    body = message.slice(i + 4);
  const lines = head.split('\r\n').reduce((a, l) => {
    if (/^[ \t]/.test(l) && a.length) a[a.length - 1] += '\r\n' + l;
    else a.push(l);
    return a;
  }, []);
  const map = new Map();
  for (const l of lines) {
    const k = l.slice(0, l.indexOf(':')).toLowerCase();
    map.set(k, l.slice(l.indexOf(':') + 1));
  }
  const signed = headers.filter(h => map.has(h));
  const bh = crypto.createHash('sha256').update(relaxBody(body)).digest('base64');
  const tag = `v=1; a=rsa-sha256; c=relaxed/relaxed; d=${domain}; s=${selector}; t=${now}; h=${signed.join(':')}; bh=${bh}; b=`;
  const toSign =
    signed.map(h => relaxHeader(h, map.get(h))).join('\r\n') + '\r\n' + relaxHeader('dkim-signature', tag);
  const sig = crypto.sign('RSA-SHA256', Buffer.from(toSign), privateKeyPem).toString('base64');
  return 'DKIM-Signature: ' + tag + sig.replace(/(.{70})/g, '$1\r\n ') + '\r\n' + message;
}
export function dkimVerify(message, publicKeyPem) {
  const m = /^DKIM-Signature:([\s\S]*?)\r\n(?=[A-Za-z-]+:)/i.exec(message);
  if (!m) return { ok: false, why: 'no_signature' };
  const raw = m[1];
  const tags = Object.fromEntries(
    raw
      .replace(/\r\n[ \t]+/g, '')
      .split(';')
      .map(x => x.trim())
      .filter(Boolean)
      .map(x => {
        const k = x.indexOf('=');
        return [x.slice(0, k).trim(), x.slice(k + 1).trim()];
      }),
  );
  const rest = message.slice(m[0].length);
  const i = rest.indexOf('\r\n\r\n');
  const head = rest.slice(0, i),
    body = rest.slice(i + 4);
  if (crypto.createHash('sha256').update(relaxBody(body)).digest('base64') !== tags.bh)
    return { ok: false, why: 'body_hash_mismatch' };
  const lines = head.split('\r\n').reduce((a, l) => {
    if (/^[ \t]/.test(l) && a.length) a[a.length - 1] += '\r\n' + l;
    else a.push(l);
    return a;
  }, []);
  const map = new Map();
  for (const l of lines) map.set(l.slice(0, l.indexOf(':')).toLowerCase(), l.slice(l.indexOf(':') + 1));
  const withoutB = 'DKIM-Signature:' + raw.replace(/\r\n[ \t]+/g, '').replace(/b=[^;]*$/, 'b=');
  const data =
    tags.h
      .split(':')
      .map(h => relaxHeader(h, map.get(h) ?? ''))
      .join('\r\n') +
    '\r\n' +
    relaxHeader('dkim-signature', withoutB.slice('DKIM-Signature:'.length));
  return {
    ok: crypto.verify('RSA-SHA256', Buffer.from(data), publicKeyPem, Buffer.from(tags.b, 'base64')),
    why: 'signature',
  };
}
export default multi({
  id: 'email-dkim',
  code: 'B11-054',
  group: 'secure11',
  order: 4154,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS THE REAL MAIL PROVIDER AND DNS: publish the DKIM public key as a TXT record, set LC_SMTP_HOST, LC_DKIM_DOMAIN, LC_DKIM_SELECTOR and LC_DKIM_KEY_FILE, press “Check my mail setup”, then send a test to a Gmail and an Outlook address and read the headers (dkim=pass, spf=pass).',
  closes: {
    'LC-355': [
      'K',
      'E-mail goes out through SMTP with a DKIM signature and the sender DNS is checked (SPF, DKIM key, DMARC); the signature is verified by an independent verifier in the tests, but a real provider has not been used',
    ],
  },
  name: 'E-mail DKIM signing and sender DNS check',
  summary:
    'Signs every outgoing message with the college’s DKIM key (relaxed canonicalisation, RSA-SHA256) so inbox providers accept it, generates the key pair and the DNS record to publish when asked, and checks the SPF, DKIM and DMARC records of the sending domain.',
  actions: [
    act(
      'check',
      'Check my mail setup',
      'POST',
      '/api/v1/b11/mail/check',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Check' },
          { key: 'ok', label: 'OK' },
          { key: 'detail', label: 'Detail' },
        ],
      },
      { who: ['admin'] },
    ),
    act(
      'keygen',
      'Generate a DKIM key',
      'POST',
      '/api/v1/b11/mail/dkim-keygen',
      { type: 'kv', path: 'result' },
      { who: ['admin'], confirm: 'Create a new DKIM key pair?' },
    ),
  ],
  routes(ctx) {
    const env = () => ({
      domain: process.env.LC_DKIM_DOMAIN || '',
      selector: process.env.LC_DKIM_SELECTOR || 'measur',
      keyFile: process.env.LC_DKIM_KEY_FILE || '',
    });
    ctx.b11 = ctx.b11 || {};
    ctx.b11.dkim = {
      sign: msg => {
        const e = env();
        if (!e.domain || !e.keyFile) return msg;
        try {
          return dkimSign(msg, {
            domain: e.domain,
            selector: e.selector,
            privateKeyPem: readFileSync(e.keyFile, 'utf8'),
          });
        } catch (err) {
          ctx.log.error('dkim_sign_failed', { msg: err.message });
          return msg;
        }
      },
    };
    const txt = async name => {
      try {
        return (await dns.resolveTxt(name)).map(x => x.join(''));
      } catch {
        return [];
      }
    };
    ctx.route('POST', '/api/v1/b11/mail/dkim-keygen', { need: 'admin' }, async r => {
      const e = env();
      const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
      const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
      const fs = await import('node:fs');
      const path = await import('node:path');
      const dir = path.join(ctx.cfg.dataDir, 'keys');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = path.join(dir, `dkim-${e.selector}.pem`);
      fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
      ctx.log.audit(r, 'mail.dkim_keygen', { selector: e.selector });
      return {
        result: {
          keyFile: file,
          dnsName: `${e.selector}._domainkey.${e.domain || 'your-domain'}`,
          dnsType: 'TXT',
          dnsValue: `v=DKIM1; k=rsa; p=${pub}`,
          then: 'Set LC_DKIM_KEY_FILE to keyFile, LC_DKIM_DOMAIN and LC_DKIM_SELECTOR, then restart.',
        },
      };
    });
    ctx.route('POST', '/api/v1/b11/mail/check', { need: 'admin' }, async r => {
      const e = env();
      const rows = [];
      const add = (name, ok, detail) => rows.push({ name, ok: !!ok, detail: detail ?? null });
      add(
        'SMTP host configured',
        !!process.env.LC_SMTP_HOST,
        process.env.LC_SMTP_HOST || 'not set: mail goes to the outbox file',
      );
      add('DKIM domain and key configured', !!(e.domain && e.keyFile), e.domain || 'not set');
      if (e.domain) {
        const spf = (await txt(e.domain)).find(x => /^v=spf1/i.test(x));
        add('SPF record published', !!spf, spf || 'none');
        const k = (await txt(`${e.selector}._domainkey.${e.domain}`)).find(x => /v=DKIM1/i.test(x));
        add('DKIM public key published', !!k, k ? 'found' : 'none');
        const dm = (await txt('_dmarc.' + e.domain)).find(x => /^v=DMARC1/i.test(x));
        add('DMARC record published', !!dm, dm || 'none');
      }
      return { result: { rows } };
    });
  },
});
