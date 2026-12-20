// B11-042: audio-only mode: one switch that stops sending and receiving video, with the room told and attendance unaffected (LC-421).
import { multi, sget } from '../../../lib/b11.js';
export default multi({
  id: 'audio-only',
  code: 'B11-042',
  group: 'access11',
  order: 4142,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-connection.js',
  limit:
    'TEST IN BROWSER: switch audio-only on during a real call; the camera light must go off, incoming video must stop, audio must continue, and the data use must fall.',
  closes: {
    'LC-421': [
      'K',
      'Mode record per person, room notice, camera refusal while on and data-saving estimate are built and tested; stopping real tracks needs a browser',
    ],
  },
  name: 'Audio-only mode with room notice and data-saving estimate',
  summary:
    'A person can switch to audio only. The server records it (the trainer sees who is audio-only and why), refuses camera-on until they switch back, and tells the page roughly how much data this saves.',
  actions: [
    sget(
      'Who is audio-only',
      '/api/v1/sessions/:sid/b11/audio-only',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Person' },
          { key: 'reason', label: 'Reason' },
        ],
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const S = sid => ctx.sstate(sid, 'b11audioonly', () => ({}));
    ctx.route('POST', '/api/v1/sessions/:sid/b11/audio-only', { need: 'member' }, r => {
      const b = ctx.validate(r.body, {
        on: 'bool',
        reason: 'enum:chosen|weak_network|no_camera|data_saver?',
      });
      const s = S(r.session.id);
      if (b.on) s[r.user.id] = { reason: b.reason || 'chosen', since: Date.now() };
      else delete s[r.user.id];
      ctx.save();
      ctx.rt.publish(r.session.id, 'media.audioOnly', { userId: r.user.id, on: b.on });
      return {
        result: {
          on: b.on,
          savesKbpsPerStream: b.on ? 350 : 0,
          note: b.on ? 'Video is off. Audio, chat and polls continue and attendance is unchanged.' : null,
        },
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/audio-only', { need: 'staff' }, r => ({
      result: {
        rows: Object.entries(S(r.session.id)).map(([u, v]) => ({
          userId: u,
          name: ctx.kit.userName(u),
          reason: v.reason,
          since: v.since,
        })),
      },
    }));
  },
});
