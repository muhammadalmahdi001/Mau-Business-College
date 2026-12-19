// B6-028: replaces the shared TURN password in the ICE configuration with per-person credentials that expire in ten minutes (the TURN REST scheme used by coturn).
import crypto from 'node:crypto';
import { svc, get, kv } from '../../../lib/b6.js';
export const turnCred = (secret, userId, ttlSec = 600, now = Date.now()) => {
  const username = `${Math.floor(now / 1000) + ttlSec}:${userId}`;
  return {
    username,
    credential: crypto.createHmac('sha1', secret).update(username).digest('base64'),
    ttlSec,
  };
};
export default svc({
  id: 'turn-credential-minter',
  code: 'B6-028',
  group: 'media6',
  order: 642,
  scope: 'session',
  who: ['member'],
  name: 'TURN credential minter: ten-minute credentials per person instead of one shared password',
  closes: {
    'LC-369': ['B', 'Static TURN password is no longer sent to participants when LC_TURN_SECRET is set'],
  },
  summary:
    'With LC_TURN_URL and LC_TURN_SECRET set (coturn “use-auth-secret”), the ICE configuration carries a username “expiry:userId” and an HMAC credential that stops working after ten minutes. The old shared username and password are removed from the response.',
  actions: [get('My ICE servers', '/api/v1/sessions/:sid/b6/turn', kv(), { auto: true })],
  init(ctx) {
    const sec = () => process.env.LC_TURN_SECRET || '';
    const servers = uid => {
      if (!process.env.LC_TURN_URL || !sec()) return null;
      const c = turnCred(sec(), uid);
      return {
        urls: process.env.LC_TURN_URL.split(','),
        username: c.username,
        credential: c.credential,
        ttlSec: c.ttlSec,
      };
    };
    ctx.hooks.around.push(async (r, rt, next) => {
      const out = await next();
      if (rt.p === '/api/v1/sessions/:sid/ice-config' && out?.turn && r.user && sec()) {
        const t = servers(r.user.id);
        if (t) out.turn = t;
      }
      return out;
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b6/turn', { need: 'member' }, r => {
      const t = servers(r.user.id);
      return t
        ? { configured: true, turn: t }
        : { configured: false, reason: 'LC_TURN_URL and LC_TURN_SECRET are not both set' };
    });
  },
});
