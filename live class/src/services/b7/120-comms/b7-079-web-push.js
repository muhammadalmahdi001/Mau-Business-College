// B7-079: browsers can subscribe to class alerts; important notifications are delivered as encrypted Web Push messages (VAPID, RFC 8291) even when the app is closed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, act, kv, b7t, b64u } from '../../../lib/b7.js';
const hkdf = (salt, ikm, info, len) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, len));
export const encryptPush = (
  payload,
  p256dhB64,
  authB64,
  eph = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }),
) => {
  const ua = Buffer.from(p256dhB64, 'base64url'),
    auth = Buffer.from(authB64, 'base64url');
  const uaKey = crypto.createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: b64u(ua.subarray(1, 33)), y: b64u(ua.subarray(33, 65)) },
    format: 'jwk',
  });
  const asPub = Buffer.from(
    eph.publicKey.export({ format: 'jwk' }).x
      ? Buffer.concat([
          Buffer.from([4]),
          Buffer.from(eph.publicKey.export({ format: 'jwk' }).x, 'base64url'),
          Buffer.from(eph.publicKey.export({ format: 'jwk' }).y, 'base64url'),
        ])
      : [],
  );
  const secret = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: uaKey });
  const ikm = hkdf(auth, secret, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32);
  const salt = crypto.randomBytes(16);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
    nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const pt = Buffer.concat([Buffer.from(payload), Buffer.from([2])]);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(pt), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, ct]);
};
export const decryptPush = (body, uaPriv, uaPubRaw, authB64) => {
  const salt = body.subarray(0, 16),
    idlen = body[20],
    asPub = body.subarray(21, 21 + idlen),
    ct = body.subarray(21 + idlen);
  const asKey = crypto.createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: b64u(asPub.subarray(1, 33)), y: b64u(asPub.subarray(33, 65)) },
    format: 'jwk',
  });
  const secret = crypto.diffieHellman({ privateKey: uaPriv, publicKey: asKey });
  const auth = Buffer.from(authB64, 'base64url');
  const ikm = hkdf(auth, secret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPubRaw, asPub]), 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
    nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return pt.subarray(0, pt.lastIndexOf(2)).toString();
};
export default svc({
  id: 'web-push',
  code: 'B7-079',
  group: 'comms7',
  order: 940,
  who: ['student', 'trainer', 'admin'],
  st: 'K',
  liveGlobal: 'live/b7-079-push-subscribe.js',
  name: 'Web Push: class alerts delivered to phones and browsers with the app closed (VAPID, RFC 8291)',
  limit:
    'TEST ON A REAL PHONE: sign in over HTTPS, tap “Enable class alerts”, close the browser, then cancel a class from the trainer account; the phone should show the alert. The encryption is verified by decrypting with a locally generated subscription; no real push service has been contacted, and the service worker (frontend/sw-push.js) has never run in a browser.',
  summary:
    'The server keeps a VAPID key pair (created on first use, private part in the data directory). A browser subscribes with its endpoint and keys; messages are encrypted per subscription with aes128gcm and sent with a signed VAPID header. Notifications of the chosen types (default: class cancelled, rescheduled, class starting) are pushed automatically. Dead subscriptions (404/410) are removed.',
  actions: [
    act('test', 'Send me a test push', 'POST', '/api/v1/b7/push/test', kv(), {
      who: ['student', 'trainer', 'admin'],
    }),
    get('My devices', '/api/v1/b7/push/mine', kv(), { who: ['student', 'trainer', 'admin'], auto: true }),
  ],
  init(ctx) {
    const T = b7t(ctx)('push_subs');
    const cfg = ctx.kit.cfg('web-push', {
      types: ['session.cancelled', 'session.rescheduled', 'session.started', 'class.missed'],
      subject: 'mailto:admin@measur.example',
    });
    const kf = path.join(ctx.cfg.dataDir, 'keys', 'vapid.json');
    let kp;
    if (fs.existsSync(kf)) {
      const j = JSON.parse(fs.readFileSync(kf, 'utf8'));
      kp = {
        privateKey: crypto.createPrivateKey({ key: j.priv, format: 'jwk' }),
        publicKey: crypto.createPublicKey({ key: j.pub, format: 'jwk' }),
      };
    } else {
      kp = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      fs.mkdirSync(path.dirname(kf), { recursive: true });
      fs.writeFileSync(
        kf,
        JSON.stringify({
          priv: kp.privateKey.export({ format: 'jwk' }),
          pub: kp.publicKey.export({ format: 'jwk' }),
        }),
        { mode: 0o600 },
      );
    }
    const pj = kp.publicKey.export({ format: 'jwk' });
    const pubRaw = Buffer.concat([
      Buffer.from([4]),
      Buffer.from(pj.x, 'base64url'),
      Buffer.from(pj.y, 'base64url'),
    ]);
    const pubB64 = b64u(pubRaw);
    const vapid = aud => {
      const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })),
        b = b64u(
          JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: cfg.get().subject }),
        );
      const sig = crypto.sign('sha256', Buffer.from(h + '.' + b), {
        key: kp.privateKey,
        dsaEncoding: 'ieee-p1363',
      });
      return `vapid t=${h}.${b}.${b64u(sig)}, k=${pubB64}`;
    };
    const send = async (sub, payload) => {
      const body = encryptPush(JSON.stringify(payload), sub.p256dh, sub.auth);
      const u = new URL(sub.endpoint);
      const res = await fetch(sub.endpoint, {
        method: 'POST',
        headers: {
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          ttl: '3600',
          urgency: 'high',
          authorization: vapid(u.origin),
        },
        body,
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 404 || res.status === 410) {
        T.remove(sub.id);
        return { gone: true };
      }
      if (!res.ok) throw new Error('push_http_' + res.status);
      return { ok: true };
    };
    ctx.b7 = ctx.b7 || {};
    ctx.b7.pushTo = async (uid, payload) => {
      if (ctx.l3Push && !ctx.l3Push.allowed(uid, payload.type)) return 0;
      let n = 0;
      for (const s of T.where(s => s.userId === uid)) {
        try {
          const x = await send(s, payload);
          if (x.ok) n++;
        } catch (e) {
          T.update(s.id, { lastError: String(e.message) });
        }
      }
      return n;
    };
    ctx.bus.on('notification.created', n => {
      if (cfg.get().types.includes(n.type))
        ctx.b7
          .pushTo(n.userId, { title: n.title, body: n.body, sessionId: n.sessionId, type: n.type })
          .catch(() => {});
    });
    ctx.route('GET', '/api/v1/b7/push/key', { public: true }, () => ({ publicKey: pubB64 }));
    ctx.route('POST', '/api/v1/b7/push/subscribe', { need: 'any', status: 201 }, r => {
      const b = ctx.validate(r.body, { endpoint: 'str:20..600', p256dh: 'str:80..100', auth: 'str:20..40' });
      if (!/^https:\/\//.test(b.endpoint) && !/^http:\/\/(127\.0\.0\.1|localhost)/.test(b.endpoint))
        throw new ctx.HttpError(400, 'endpoint_must_be_https');
      const ex = T.find(s => s.endpoint === b.endpoint);
      const row = ex
        ? T.update(ex.id, { userId: r.user.id, p256dh: b.p256dh, auth: b.auth })
        : T.insert({ userId: r.user.id, ...b });
      if (T.where(s => s.userId === r.user.id).length > 8)
        T.remove(T.where(s => s.userId === r.user.id)[0].id);
      return { id: row.id };
    });
    ctx.route('GET', '/api/v1/b7/push/mine', { need: 'any' }, r => ({
      devices: T.count(s => s.userId === r.user.id),
      configuredTypes: cfg.get().types,
    }));
    ctx.route('POST', '/api/v1/b7/push/test', { need: 'any' }, async r => {
      const n = await ctx.b7.pushTo(r.user.id, {
        title: 'Test alert',
        body: 'Class alerts are working on this device.',
        type: 'test',
      });
      return { delivered: n, devices: T.count(s => s.userId === r.user.id) };
    });
  },
});
