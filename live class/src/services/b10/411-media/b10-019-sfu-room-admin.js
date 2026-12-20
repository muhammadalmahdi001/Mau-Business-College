// B10-019: the platform controls the media server: creates the room when a class goes live (capped at 21 people), removes people the platform removes, applies microphone locks, and closes the room when the class ends (LC-562, LC-089, LC-090).
import { multi, sget, act, b10t } from '../../../lib/b10.js';
import { twirp, sfuEnv } from '../../../lib/b10-livekit.js';
export const roomOf = s => 'lc-' + (s.id || s);
export default multi({
  id: 'sfu-room-admin',
  code: 'B10-019',
  group: 'media10',
  order: 4019,
  scope: 'session',
  who: ['staff'],
  st: 'K',
  closes: {
    'LC-562': [
      'K',
      'A media-server provider adapter exists next to mesh: room lifecycle, removals and mutes are driven by the platform through the server API',
    ],
    'LC-089': [
      'K',
      'Live audio can run through a media server (selective forwarding) instead of a browser mesh',
    ],
    'LC-090': ['K', 'Live video can run through a media server instead of a browser mesh'],
  },
  limit:
    'THE API CALLS ARE PROVED AGAINST A LOCAL STAND-IN THAT CHECKS PATHS, SIGNED TOKENS AND BODIES; A REAL LIVEKIT SERVER HAS NOT ANSWERED THEM. Operator: run a LiveKit server, set LC_SFU_URL, LC_SFU_KEY, LC_SFU_SECRET, choose the sfu mode in the media settings, start a class and press “Check media server”: it must list the room and a participant when someone joins.',
  name: 'Media-server adapter: room lifecycle, removals, mutes and live status driven by the platform',
  summary:
    'When a class goes live the room “lc-<session id>” is created on the media server with a maximum of 21 participants and a 5-minute empty timeout; when the class ends the room is deleted. When the platform removes someone (reject, remove, leave) the person is removed from the media server too. “Sync” lists the people connected to the media server and removes anyone who is not an active member, and mutes every microphone track of anyone whose microphone permission was taken away. “Check media server” shows the rooms and participants the server reports.',
  actions: [
    sget(
      'Media server status',
      '/api/v1/b10/media/sfu/status',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'sync',
      'Sync this class with the media server',
      'POST',
      '/api/v1/sessions/:sid/b10/sfu-sync',
      { type: 'kv', path: 'result' },
      { who: ['staff'] },
    ),
  ],
  routes(ctx) {
    const L = () => b10t(ctx)('sfu_log');
    const env = () => sfuEnv(ctx.db.t('kv').get('b9:media')?.v || {});
    const on = () => {
      const e = env();
      return e.url && e.key && e.secret && ctx.db.t('kv').get('b9:media')?.v?.mode === 'sfu';
    };
    const call = async (service, method, body, grants) => {
      const e = env();
      try {
        const out = await twirp(e, service, method, body, grants);
        L().insert({ ts: Date.now(), service, method, ok: true });
        return out;
      } catch (err) {
        L().insert({ ts: Date.now(), service, method, ok: false, error: err.message });
        throw err;
      }
    };
    const sync = async s => {
      const room = roomOf(s);
      const out = { room, removed: [], muted: [] };
      const lst = await call('RoomService', 'ListParticipants', { room });
      for (const p of lst.participants || []) {
        const m = ctx.seats.activeMember(s.id, p.identity);
        if (!m || m.state !== 'active') {
          await call('RoomService', 'RemoveParticipant', { room, identity: p.identity });
          out.removed.push(p.identity);
          continue;
        }
        const rel = ctx.authz.resolve(
          ctx.db.t('users').get(p.identity),
          s,
          ctx.db.t('classes').get(s.classId),
        ).relation;
        if (!ctx.media.can(s.id, p.identity, rel, 'mic'))
          for (const tr of p.tracks || [])
            if (tr.type === 'AUDIO' && !tr.muted) {
              await call('RoomService', 'MutePublishedTrack', {
                room,
                identity: p.identity,
                track_sid: tr.sid,
                muted: true,
              });
              out.muted.push(p.identity);
            }
      }
      return out;
    };
    ctx.bus.on('session.state', async ({ session, to }) => {
      if (!on()) return;
      try {
        if (to === 'live')
          await call('RoomService', 'CreateRoom', {
            name: roomOf(session),
            empty_timeout: 300,
            max_participants: (ctx.largeClass?.ceiling(ctx.kit.cls(session)) ?? ctx.cfg.hardLimit) + 2,
            metadata: JSON.stringify({ sessionId: session.id }),
          });
        else if (to === 'ended' || to === 'cancelled')
          await call('RoomService', 'DeleteRoom', { room: roomOf(session) });
      } catch (e) {
        ctx.kit.alert({
          kind: 'media.sfu_error',
          key: 'sfu-lifecycle',
          severity: 'high',
          text: 'Media server room call failed: ' + e.message.slice(0, 100),
          ttlMs: 1800000,
        });
      }
    });
    ctx.bus.on('membership', async m => {
      if (!on() || !['left', 'removed'].includes(m.state)) return;
      try {
        await call('RoomService', 'RemoveParticipant', { room: 'lc-' + m.sessionId, identity: m.userId });
      } catch {}
    });
    ctx.route('GET', '/api/v1/b10/media/sfu/status', { need: 'admin' }, async () => {
      const e = env();
      if (!e.url || !e.key || !e.secret)
        return {
          result: {
            configured: false,
            missing: ['LC_SFU_URL', 'LC_SFU_KEY', 'LC_SFU_SECRET'].filter(
              k => !process.env[k] && !(k === 'LC_SFU_URL' && e.url),
            ),
          },
        };
      try {
        const rooms = (await call('RoomService', 'ListRooms', {})).rooms || [];
        return {
          result: {
            configured: true,
            reachable: true,
            mode: ctx.db.t('kv').get('b9:media')?.v?.mode || 'mesh',
            rooms: rooms.map(x => ({
              name: x.name,
              participants: x.num_participants ?? x.numParticipants ?? 0,
            })),
            recentCalls: L()
              .all()
              .slice(-5)
              .map(x => `${x.method} ${x.ok ? 'ok' : x.error}`),
          },
        };
      } catch (err) {
        return { result: { configured: true, reachable: false, error: err.message } };
      }
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b10/sfu-sync', { need: 'staff' }, async r => {
      if (!on()) throw new ctx.HttpError(501, 'sfu_not_active');
      try {
        const out = await sync(r.session);
        ctx.log.audit(
          r,
          'b10.sfu_sync',
          { removed: out.removed.length, muted: out.muted.length },
          r.session.id,
        );
        return { result: out };
      } catch (e) {
        throw new ctx.HttpError(502, 'sfu_error', { message: e.message.slice(0, 160) });
      }
    });
  },
});
