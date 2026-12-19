// B7-107: for a class that uses a media server (LiveKit-style SFU), each person is given a short-lived signed token that says which room they may join and whether they may publish.
import { svc, act, kv, b64u } from '../../../lib/b7.js';
import crypto from 'node:crypto';
export const mintSfuToken = ({
  key,
  secret,
  identity,
  name,
  room,
  canPublish,
  ttlSec = 3600,
  now = Math.floor(Date.now() / 1000),
}) => {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
    b = b64u(
      JSON.stringify({
        iss: key,
        sub: identity,
        name,
        nbf: now - 5,
        exp: now + ttlSec,
        video: { room, roomJoin: true, canPublish, canSubscribe: true, canPublishData: canPublish },
      }),
    );
  return (
    h +
    '.' +
    b +
    '.' +
    b64u(
      crypto
        .createHmac('sha256', secret)
        .update(h + '.' + b)
        .digest(),
    )
  );
};
export default svc({
  id: 'sfu-token-minter',
  code: 'B7-107',
  group: 'platform7',
  order: 989,
  scope: 'session',
  who: ['member'],
  st: 'K',
  name: 'Media-server token minter: signed join tokens for a LiveKit-compatible SFU, permissions taken from role and class state',
  limit:
    'TEST WITH A LIVEKIT SERVER: set LC_SFU_URL, LC_SFU_KEY and LC_SFU_SECRET (the same key pair LiveKit was started with), request a token as a student and as the lead, and join a room with the LiveKit sample client; the student token must not allow publishing while the class is paused. The JWT structure and signature are verified by recomputation in tests; no SFU has accepted one.',
  summary:
    'POST …/b7/sfu-token returns {url, token, room}. The token is an HS256 JWT valid for one hour naming room “lc-<session id>”, the person’s identity, and grants: join, subscribe, and publish only for staff, or for students while the class is live and they are not removed. The secret never leaves the server. Without the three settings the route answers 501 sfu_not_configured. Each issue is ledgered.',
  actions: [
    act('token', 'Get a media token', 'POST', '/api/v1/sessions/:sid/b7/sfu-token', kv(), {
      who: ['member'],
    }),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/b7/sfu-token', { need: 'member' }, r => {
      const { LC_SFU_URL: url, LC_SFU_KEY: key, LC_SFU_SECRET: secret } = process.env;
      if (!url || !key || !secret) throw new ctx.HttpError(501, 'sfu_not_configured');
      const staff = ctx.rbac.isStaff(r);
      const canPublish = staff || (r.session.status === 'live' && r.member.state === 'active');
      const token = mintSfuToken({
        key,
        secret,
        identity: r.user.id,
        name: r.member.displayName || r.user.name,
        room: 'lc-' + r.session.id,
        canPublish,
      });
      ctx.log.audit(r, 'b7.sfu_token.issued', { canPublish }, r.session.id);
      return { url, room: 'lc-' + r.session.id, token, canPublish, expiresInSec: 3600 };
    });
  },
});
