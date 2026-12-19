import crypto from 'node:crypto';
import { b64u } from '../core/util.js';
export default {
  id: 'signed-links',
  order: 9.5,
  codes: {
    'LC-328': ['B', 'Authorised, time-limited, user-bound download/stream links'],
    'LC-543': ['B', 'Access-controlled storage references (opaque ids + signed links, no raw paths)'],
  },
  init(ctx) {
    const sec = ctx.cfg.secrets.linkSecret;
    const sig = s => crypto.createHmac('sha256', sec).update(s).digest('base64url');
    ctx.links = {
      sign(kind, id, userId, ttlSec = 600) {
        const b = b64u(JSON.stringify({ k: kind, i: id, u: userId, e: Date.now() + ttlSec * 1000 }));
        return b + '.' + sig(b);
      },
      verify(token, kind) {
        const [b, s] = String(token).split('.');
        if (!b || !s || sig(b) !== s) throw new ctx.HttpError(403, 'link_invalid');
        const p = JSON.parse(Buffer.from(b, 'base64url').toString());
        if (p.k !== kind) throw new ctx.HttpError(403, 'link_invalid');
        if (p.e < Date.now()) throw new ctx.HttpError(410, 'link_expired');
        const u = ctx.db.t('users').get(p.u);
        if (!u || !u.active) throw new ctx.HttpError(403, 'identity_inactive');
        return { id: p.i, user: u };
      },
    };
  },
};
