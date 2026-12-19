// Batch-10 network helpers (NOT a feature): AWS Signature V4, SNTP query, small HTTP JSON client. No third-party packages.
import crypto from 'node:crypto';
import dgram from 'node:dgram';
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const hex = d => crypto.createHash('sha256').update(d).digest('hex');
// AWS SigV4. Returns the headers to send (including authorization). service 's3' adds x-amz-content-sha256.
export function sigv4({
  method,
  url,
  headers = {},
  body = '',
  region,
  service = 's3',
  accessKey,
  secretKey,
  sessionToken,
  now = new Date(),
}) {
  const u = new URL(url);
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amz.slice(0, 8);
  const h = {
    ...Object.fromEntries(
      Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, ' ')]),
    ),
    host: u.host,
    'x-amz-date': amz,
  };
  if (service === 's3') h['x-amz-content-sha256'] = hex(body);
  if (sessionToken) h['x-amz-security-token'] = sessionToken;
  const names = Object.keys(h).sort();
  const canonH = names.map(k => k + ':' + h[k] + '\n').join('');
  const q = [...u.searchParams]
    .map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(x => x.join('='))
    .join('&');
  const path =
    service === 's3'
      ? u.pathname
          .split('/')
          .map(s => encodeURIComponent(decodeURIComponent(s)))
          .join('/')
      : u.pathname || '/';
  const canon = [method, path, q, canonH, names.join(';'), hex(body)].join('\n');
  const scope = `${date}/${region}/${service}/aws4_request`;
  const sts = ['AWS4-HMAC-SHA256', amz, scope, hex(canon)].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + secretKey, date), region), service), 'aws4_request');
  const signature = crypto.createHmac('sha256', key).update(sts).digest('hex');
  return {
    signature,
    headers: {
      ...h,
      authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
    },
  };
}
// SNTP (RFC 4330) client: returns the offset (ms, server minus local) and round-trip delay.
const NTP_EPOCH = 2208988800;
export const sntp = (host, port = 123, timeoutMs = 3000) =>
  new Promise((ok, no) => {
    const s = dgram.createSocket('udp4');
    const pkt = Buffer.alloc(48);
    pkt[0] = 0x1b;
    const t1 = Date.now();
    const to = setTimeout(() => {
      s.close();
      no(new Error('ntp_timeout'));
    }, timeoutMs);
    s.on('error', e => {
      clearTimeout(to);
      try {
        s.close();
      } catch {}
      no(e);
    });
    s.on('message', m => {
      clearTimeout(to);
      const t4 = Date.now();
      s.close();
      if (m.length < 48) return no(new Error('ntp_short_reply'));
      const ts = o =>
        (m.readUInt32BE(o) - NTP_EPOCH) * 1000 + Math.round(m.readUInt32BE(o + 4) / 4294967.296);
      const t2 = ts(32),
        t3 = ts(40);
      if (!m.readUInt32BE(40)) return no(new Error('ntp_unsynchronised'));
      ok({ offsetMs: Math.round((t2 - t1 + (t3 - t4)) / 2), delayMs: t4 - t1 - (t3 - t2), stratum: m[1] });
    });
    s.send(pkt, port, host, e => {
      if (e) {
        clearTimeout(to);
        try {
          s.close();
        } catch {}
        no(e);
      }
    });
  });
// Minimal SNTP server reply builder (used by tests and by the optional stub): answers with `nowMs` as both receive and transmit time.
export const sntpReply = (nowMs, stratum = 2) => {
  const b = Buffer.alloc(48);
  b[0] = 0x24;
  b[1] = stratum;
  const put = (o, ms) => {
    b.writeUInt32BE(Math.floor(ms / 1000) + NTP_EPOCH, o);
    b.writeUInt32BE(Math.round((ms % 1000) * 4294967.296), o + 4);
  };
  put(32, nowMs);
  put(40, nowMs);
  return b;
};
export const httpJson = async (url, { method = 'GET', headers = {}, body, timeoutMs = 8000 } = {}) => {
  const r = await fetch(url, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const t = await r.text();
  let j = null;
  try {
    j = JSON.parse(t);
  } catch {}
  return { status: r.status, ok: r.ok, json: j, text: t, headers: r.headers };
};
