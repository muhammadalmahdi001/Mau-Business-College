// B10-018: join tokens for the media server with per-source publish rights decided by the platform (microphone, camera, screen share), so a modified browser cannot publish what it was not granted (LC-387).
import { multi, act } from '../../../lib/b10.js';
import { accessToken, sfuEnv, wsUrl } from '../../../lib/b10-livekit.js';
export const grantsFor = ({ relation, status, active, can }) => {
  const staff = ['lead', 'co', 'admin'].includes(relation);
  const observer = ['observer', 'guest'].includes(relation) || relation === 'assessor';
  const live = ['live', 'paused'].includes(status);
  const sources = [];
  if (!observer && active && (staff || live)) {
    if (can('mic')) sources.push('microphone');
    if (can('cam')) sources.push('camera');
    if (can('screen')) sources.push('screen_share', 'screen_share_audio');
  }
  return {
    roomJoin: true,
    canSubscribe: true,
    canPublish: sources.length > 0,
    canPublishData: staff,
    canPublishSources: sources,
    hidden: relation === 'observer' || relation === 'assessor',
    roomAdmin: relation === 'lead' || relation === 'admin',
    canUpdateOwnMetadata: true,
  };
};
export default multi({
  id: 'sfu-source-grants',
  code: 'B10-018',
  group: 'media10',
  order: 4018,
  scope: 'session',
  who: ['member'],
  st: 'B',
  closes: {
    'LC-387': [
      'K',
      'The media server only accepts the sources the platform grants (microphone, camera, screen share) in the signed join token, so a modified browser cannot publish more; the claims are tested, a real media server has not enforced them here',
    ],
  },
  limit:
    'TOKEN CLAIMS ARE PROVED BY DECODING AND SIGNATURE RECOMPUTATION; NO MEDIA SERVER HAS ENFORCED THEM HERE. Operator: run a LiveKit server (docker run livekit/livekit-server --dev for a trial), set LC_SFU_URL (wss://…), LC_SFU_KEY and LC_SFU_SECRET to the pair it was started with, switch the media mode to sfu in the media settings, join as a student with the microphone locked and confirm the server refuses a camera track.',
  name: 'Media-server publish rights: per-source join grants decided by role, class state and trainer permissions',
  summary:
    "Returns a 1-hour signed join token for the media server. Staff may publish microphone, camera and screen share; students only the sources the trainer currently allows (the same mic, camera and screen switches as in the room) and only while the class is live; observers and assessors join hidden and cannot publish; only the lead is room admin. The server enforces the grants, so locking a student's microphone in the room also locks it at the media server (use the media-server sync to apply a change to people already connected). Without LC_SFU_* settings the answer is 501.",
  actions: [
    act(
      'grant',
      'Get media-server access',
      'POST',
      '/api/v1/sessions/:sid/b10/sfu-grant',
      { type: 'kv' },
      { who: ['member'] },
    ),
  ],
  routes(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/b10/sfu-grant', { need: 'member' }, r => {
      const settings = ctx.db.t('kv').get('b9:media')?.v || {};
      const env = sfuEnv(settings);
      if (!env.url || !env.key || !env.secret) throw new ctx.HttpError(501, 'sfu_not_configured');
      if (r.member.state !== 'active') throw new ctx.HttpError(403, 'member_not_active');
      const rel = r.access.relation;
      const g = grantsFor({
        relation: rel,
        status: r.session.status,
        active: true,
        can: k => ctx.media.can(r.session.id, r.user.id, rel, k),
      });
      if (ctx.largeClass) {
        g.canPublishSources = ctx.largeClass.filterSources(g.canPublishSources, r.session, rel);
        g.canPublish = g.canPublishSources.length > 0;
      }
      const room = 'lc-' + r.session.id;
      const token = accessToken({
        key: env.key,
        secret: env.secret,
        identity: r.user.id,
        name: r.member.displayName || r.user.name,
        metadata: JSON.stringify({ role: rel }),
        grants: { room, ...g },
      });
      ctx.log.audit(r, 'b10.sfu_grant', { sources: g.canPublishSources, hidden: g.hidden }, r.session.id);
      return { url: wsUrl(env.url), room, token, grants: g, expiresInSec: 3600 };
    });
  },
});
