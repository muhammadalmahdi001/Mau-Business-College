// B11-053: events to the portal: timestamped signature (so a captured request cannot be replayed), a production guard against the development file sink, and a receiver-side verifier (LC-516).
import crypto from 'node:crypto';
import { multi, act } from '../../../lib/b11.js';
export const sign = (key, ts, body) =>
  crypto
    .createHmac('sha256', key)
    .update(ts + '.' + body)
    .digest('hex');
export function verify({ key, ts, body, signature, now = Date.now(), toleranceMs = 300000 }) {
  if (!signature || !ts) return { ok: false, why: 'missing' };
  if (Math.abs(now - Number(ts)) > toleranceMs) return { ok: false, why: 'stale' };
  const want = Buffer.from(sign(key, ts, body)),
    got = Buffer.from(String(signature));
  return got.length === want.length && crypto.timingSafeEqual(got, want)
    ? { ok: true }
    : { ok: false, why: 'bad_signature' };
}
export default multi({
  id: 'portal-event-signing',
  code: 'B11-053',
  group: 'integ11',
  order: 4153,
  who: ['admin'],
  st: 'B',
  limit:
    'Delivery is verified against a local receiver; the college portal must verify with the published verifier.',
  closes: {
    'LC-516': [
      'K',
      'Portal events are delivered to the webhook with a timestamped signature, refuse to fall back to the development file sink in production, and ship a receiver-side verifier; verified against a local receiver',
    ],
  },
  name: 'Portal event delivery: timestamped signature, no silent file sink in production',
  summary:
    'Adds a timestamp to the signed material so a captured request cannot be replayed later, refuses the development file sink when the system runs in production (events stay queued and an alert is raised instead of being lost into a file), and provides the exact verification code the portal should run. A test button sends a signed ping.',
  actions: [
    act(
      'ping',
      'Send a signed test event',
      'POST',
      '/api/v1/b11/portal/events/ping',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const prod = () => process.env.LC_ENV === 'production' || process.env.NODE_ENV === 'production';
    ctx.b11 = ctx.b11 || {};
    ctx.b11.eventGuard = () => {
      if (prod() && !process.env.LC_PORTAL_WEBHOOK) {
        ctx.kit.alert({
          kind: 'portal.no_webhook',
          key: 'nowebhook',
          severity: 'critical',
          text: 'Portal events are not delivered: LC_PORTAL_WEBHOOK is not set in production',
          ttlMs: 3600000,
        });
        return { blocked: true };
      }
      return { blocked: false };
    };
    ctx.kit.every('b11-event-guard', 300000, async () => ctx.b11.eventGuard(), {
      title: 'Portal event guard',
    });
    ctx.route('POST', '/api/v1/b11/portal/events/ping', { need: 'admin' }, async r => {
      const url = process.env.LC_PORTAL_WEBHOOK;
      if (!url) throw new ctx.HttpError(400, 'no_webhook', { message: 'Set LC_PORTAL_WEBHOOK.' });
      const body = JSON.stringify({ id: 'ping_' + Date.now(), type: 'ping', at: Date.now() });
      const ts = String(Date.now());
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-timestamp': ts,
          'x-signature': sign(ctx.integrationKey, ts, body),
        },
        body,
        signal: AbortSignal.timeout(8000),
      }).catch(e => ({ ok: false, status: 0, error: e.message }));
      return { result: { delivered: !!res.ok, status: res.status, error: res.error || null } };
    });
    ctx.route('POST', '/api/v1/b11/portal/events/verify', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { ts: 'str:1..20', body: 'str:1..100000', signature: 'str:1..200' });
      return { result: verify({ key: ctx.integrationKey, ts: b.ts, body: b.body, signature: b.signature }) };
    });
  },
});
