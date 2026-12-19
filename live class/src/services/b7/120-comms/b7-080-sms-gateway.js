// B7-080: a student can verify a mobile number and receive urgent class alerts by SMS through Africa’s Talking, within a daily cost cap.
import crypto from 'node:crypto';
import { svc, get, act, kv, F, b7t, hmacHex, DAY_MS } from '../../../lib/b7.js';
export default svc({
  id: 'sms-gateway',
  code: 'B7-080',
  group: 'comms7',
  order: 941,
  who: ['student', 'trainer', 'admin'],
  st: 'K',
  name: 'SMS gateway (Africa’s Talking): verified numbers, daily caps and a send function for urgent alerts',
  limit:
    'TEST WITH A LIVE ACCOUNT: set LC_SMS_USERNAME, LC_SMS_KEY and (optionally) LC_SMS_SENDER, verify your own number, and confirm the code arrives. Requests, headers, number checks, code expiry and caps are tested against a local fake of the provider; the real provider has not been contacted.',
  summary:
    'A person enters a Kenyan mobile number (+2547… or +2541…); a six-digit code is sent and must be entered within 10 minutes. Only verified numbers receive alerts. Caps: 3 SMS per person per day and a college-wide daily total (default 200). Without LC_SMS_KEY nothing is sent and the reply says so. The escalation ladder uses this service for unread critical notices.',
  actions: [
    act('start', 'Add my number', 'POST', '/api/v1/b7/sms/start', kv(), {
      fields: [F.text('phone', 'Mobile number (+2547…)', { optional: false })],
    }),
    act('confirm', 'Enter the code', 'POST', '/api/v1/b7/sms/confirm', kv(), {
      fields: [F.text('code', '6-digit code', { optional: false })],
    }),
    get('Status and today’s volume', '/api/v1/b7/sms/status', kv(), { auto: true }),
  ],
  init(ctx) {
    const T = b7t(ctx)('sms'),
      LOG = b7t(ctx)('sms_log');
    const cfg = ctx.kit.cfg('sms-gateway', { perUserPerDay: 3, totalPerDay: 200 });
    const norm = p => {
      const s = String(p).replace(/[\s-]/g, '');
      return /^\+254[17]\d{8}$/.test(s) ? s : null;
    };
    const key = () => ctx.cfg.secrets.tokenSecret + ':sms';
    const sentToday = uid => LOG.count(x => (!uid || x.userId === uid) && x.ok && Date.now() - x.at < DAY_MS);
    const raw = async (to, text) => {
      const key = process.env.LC_SMS_KEY,
        user = process.env.LC_SMS_USERNAME;
      if (!key || !user) return { sent: false, reason: 'not_configured' };
      const url = process.env.LC_SMS_URL || 'https://api.africastalking.com/version1/messaging';
      const body = new URLSearchParams({ username: user, to, message: text.slice(0, 320) });
      if (process.env.LC_SMS_SENDER) body.set('from', process.env.LC_SMS_SENDER);
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          apiKey: key,
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return { sent: false, reason: 'provider_http_' + res.status };
      const j = await res.json().catch(() => null);
      const rc = j?.SMSMessageData?.Recipients?.[0];
      return {
        sent: !!rc && /Success|Sent/i.test(rc.status || ''),
        reason: rc?.status || 'no_recipient_status',
        id: rc?.messageId,
      };
    };
    ctx.b7 = ctx.b7 || {};
    ctx.b7.sendSms = async (uid, text, { force = false } = {}) => {
      const row = T.find(x => x.userId === uid && x.verified);
      if (!row) return { sent: false, reason: 'no_verified_number' };
      if (!force && (sentToday(uid) >= cfg.get().perUserPerDay || sentToday() >= cfg.get().totalPerDay))
        return { sent: false, reason: 'daily_cap' };
      let out;
      try {
        out = await raw(row.phone, text);
      } catch (e) {
        out = { sent: false, reason: 'network_' + e.message };
      }
      LOG.insert({ at: Date.now(), userId: uid, ok: out.sent, reason: out.reason });
      return out;
    };
    ctx.route('POST', '/api/v1/b7/sms/start', { need: 'any', status: 201 }, async r => {
      const b = ctx.validate(r.body, { phone: 'str:8..20' });
      const p = norm(b.phone);
      if (!p) throw new ctx.HttpError(400, 'kenyan_mobile_number_required');
      const code = String(crypto.randomInt(100000, 999999));
      const ex = T.find(x => x.userId === r.user.id);
      const patch = {
        phone: p,
        verified: false,
        codeHash: hmacHex(key(), r.user.id + code),
        codeExp: Date.now() + 600000,
        tries: 0,
      };
      ex ? T.update(ex.id, patch) : T.insert({ userId: r.user.id, ...patch });
      const out = await raw(p, `MAU Business College Live Class code: ${code}. Valid 10 minutes.`).catch(
        e => ({ sent: false, reason: 'network_' + e.message }),
      );
      LOG.insert({ at: Date.now(), userId: r.user.id, ok: out.sent, reason: out.reason, kind: 'code' });
      return { sent: out.sent, reason: out.sent ? null : out.reason };
    });
    ctx.route('POST', '/api/v1/b7/sms/confirm', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { code: 'str:6..6' });
      const x = T.find(y => y.userId === r.user.id);
      if (!x || !x.codeHash) throw new ctx.HttpError(404, 'no_pending_number');
      if (Date.now() > x.codeExp) throw new ctx.HttpError(410, 'code_expired');
      if (x.tries >= 5) throw new ctx.HttpError(429, 'too_many_attempts');
      if (hmacHex(key(), r.user.id + b.code) !== x.codeHash) {
        T.update(x.id, { tries: x.tries + 1 });
        throw new ctx.HttpError(400, 'wrong_code');
      }
      T.update(x.id, { verified: true, codeHash: null });
      ctx.log.audit(r, 'b7.sms.verified', {});
      return { verified: true };
    });
    ctx.route('GET', '/api/v1/b7/sms/status', { need: 'any' }, r => {
      const mine = T.find(x => x.userId === r.user.id);
      return {
        configured: !!(process.env.LC_SMS_KEY && process.env.LC_SMS_USERNAME),
        myNumber: mine ? mine.phone.slice(0, 5) + '****' + mine.phone.slice(-2) : null,
        verified: !!mine?.verified,
        ...(r.user.role === 'admin' ? { sentToday: sentToday(), cap: cfg.get().totalPerDay } : {}),
      };
    });
  },
});
