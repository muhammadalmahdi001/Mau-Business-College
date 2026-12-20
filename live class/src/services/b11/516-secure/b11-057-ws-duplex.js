// B11-057: duplex real-time channel: browsers can send signalling over the WebSocket they already hold, with a strict whitelist, a per-connection rate limit and size limits (LC-385, LC-545).
import { multi, sget } from '../../../lib/b11.js';
export const ALLOWED = [
  ['POST', /^\/api\/v1\/sessions\/[^/]+\/media\/(signal|speaking|state|quality)$/],
  [
    'POST',
    /^\/api\/v1\/sessions\/[^/]+\/b11\/(speaker\/level|quality|self-mute|camera|ice-restart|share\/heartbeat)$/,
  ],
  ['POST', /^\/api\/v1\/sessions\/[^/]+\/hand\/(raise|lower)$/],
  ['POST', /^\/api\/v1\/sessions\/[^/]+\/reactions$/],
];
export const checkRpc = (msg, sid) => {
  if (!msg || typeof msg !== 'object') return { ok: false, why: 'not_an_object' };
  if (typeof msg.id !== 'string' || msg.id.length > 40) return { ok: false, why: 'bad_id' };
  const method = String(msg.method || 'POST').toUpperCase();
  const p = String(msg.path || '');
  if (!p.startsWith(`/api/v1/sessions/${sid}/`)) return { ok: false, why: 'other_session' };
  if (p.includes('..') || p.includes('?') || p.includes('%')) return { ok: false, why: 'bad_path' };
  if (!ALLOWED.some(([m, re]) => m === method && re.test(p))) return { ok: false, why: 'not_allowed' };
  const body = JSON.stringify(msg.body ?? {});
  if (body.length > 20000) return { ok: false, why: 'too_large' };
  return { ok: true, method, path: p, body };
};
export class RateWindow {
  constructor(max = 40, ms = 1000) {
    this.max = max;
    this.ms = ms;
    this.t = [];
  }
  hit(now = Date.now()) {
    this.t = this.t.filter(x => now - x < this.ms);
    if (this.t.length >= this.max) return false;
    this.t.push(now);
    return true;
  }
}
export default multi({
  id: 'ws-duplex',
  code: 'B11-057',
  group: 'secure11',
  order: 4157,
  who: ['admin'],
  st: 'K',
  limit:
    'TEST IN BROWSERS AND BEHIND A PROXY: open the WebSocket from Chrome, Firefox and Safari through the real reverse proxy (it must pass the Upgrade header and keep it open 60 seconds), send a signalling message, and confirm the reply.',
  closes: {
    'LC-385': [
      'K',
      'WebSocket hardening: one-time ticket, origin allow-list, whitelist of client messages, size limit, per-connection rate limit with close on abuse; verified with a raw RFC 6455 client, not with browsers or a reverse proxy',
    ],
    'LC-545': [
      'K',
      'Signalling now travels both ways over WebSocket (client messages are executed through the normal routes with the person’s own rights); verified with a raw client, not with browsers',
    ],
  },
  name: 'WebSocket duplex signalling with a whitelist and rate limit',
  summary:
    'The WebSocket that carried events one way now accepts a small set of signalling and status messages from the browser (media signalling, speaking level, quality, hand, mute, ICE restart, share heartbeat). Each message runs through the normal route with the person’s own rights, so no new permission exists. Other paths, other sessions, big messages and floods are refused, and a connection that floods is closed.',
  actions: [
    sget(
      'Duplex status',
      '/api/v1/b11/ws/duplex-status',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const stats = { handled: 0, refused: 0, closedForFlood: 0 };
    const limits = new WeakMap();
    ctx.b11 = ctx.b11 || {};
    ctx.b11.wsRpc = async ({ user, session, msg, reply, socket }) => {
      let rl = limits.get(socket);
      if (!rl) limits.set(socket, (rl = new RateWindow()));
      if (!rl.hit()) {
        stats.closedForFlood++;
        reply({ id: msg?.id ?? null, status: 429, error: 'rate_limited' });
        try {
          socket.end();
        } catch {}
        return;
      }
      const v = checkRpc(msg, session.id);
      if (!v.ok) {
        stats.refused++;
        return reply({ id: msg?.id ?? null, status: 400, error: v.why });
      }
      try {
        const res = await fetch(`http://127.0.0.1:${ctx.port}${v.path}`, {
          method: v.method,
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + ctx.auth.issue(user),
            'x-nonce': 'ws' + Math.random().toString(36).slice(2) + Date.now(),
            'x-ts': String(Date.now()),
          },
          body: v.body,
          signal: AbortSignal.timeout(8000),
        });
        let j = null;
        try {
          j = await res.json();
        } catch {}
        stats.handled++;
        reply({ id: msg.id, status: res.status, body: j });
      } catch (e) {
        reply({ id: msg.id, status: 502, error: 'internal_call_failed' });
      }
    };
    ctx.route('GET', '/api/v1/b11/ws/duplex-status', { need: 'admin' }, () => ({
      result: { ...stats, whitelist: ALLOWED.map(([m, re]) => m + ' ' + re.source.replace(/\\\//g, '/')) },
    }));
  },
});
