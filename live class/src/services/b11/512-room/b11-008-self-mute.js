// B11-008: participants mute and unmute themselves, inside the permission the trainer has given (LC-098).
import { multi, sget } from '../../../lib/b11.js';
export default multi({
  id: 'self-mute',
  code: 'B11-008',
  group: 'room11',
  order: 4108,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-room-bridge.js',
  limit:
    'TEST IN BROWSER: with a student and a trainer in a real class, the student’s Mute/Unmute button must change the sent audio, and a trainer lock must make the button refuse and say why.',
  closes: {
    'LC-098': [
      'K',
      'Server decision (allowed or locked, with the reason), shared state and room event are built and tested; the button acting on a real microphone track needs a browser',
    ],
  },
  name: 'Self mute and unmute with the trainer’s lock respected',
  summary:
    'The student’s mute button asks the server first. Unmuting is refused with a reason when the trainer locked the microphone or the room is in hand-raise-only mode; muting is always allowed. The room is told so the tiles update.',
  actions: [
    sget(
      'Who is unmuted',
      '/api/v1/sessions/:sid/b11/self-mute',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Person' },
          { key: 'state', label: 'Microphone' },
        ],
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const S = sid => ctx.sstate(sid, 'b11selfmute', () => ({}));
    ctx.route('POST', '/api/v1/sessions/:sid/b11/self-mute', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { muted: 'bool' });
      const m = ctx.media.state(r.session.id);
      const rel = r.access.relation;
      if (!b.muted && !ctx.media.can(r.session.id, r.user.id, rel, 'mic')) {
        const reason =
          m.micPolicy === 'hand_only'
            ? 'hand_raise_only'
            : m.perms[r.user.id]?.mic === false
              ? 'locked_by_trainer'
              : 'not_permitted';
        throw new ctx.HttpError(403, 'mic_locked', {
          reason,
          message:
            reason === 'hand_raise_only'
              ? 'Raise your hand and wait to be unmuted.'
              : 'The trainer has locked your microphone.',
        });
      }
      const s = S(r.session.id);
      s[r.user.id] = { muted: b.muted, since: Date.now() };
      ctx.save();
      ctx.rt.publish(r.session.id, 'media.selfMute', { userId: r.user.id, muted: b.muted });
      return { result: { muted: b.muted } };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/self-mute', { need: 'staff' }, r => {
      const s = S(r.session.id);
      return {
        result: {
          rows: Object.entries(s).map(([u, v]) => ({
            userId: u,
            name: ctx.kit.userName(u),
            state: v.muted ? 'muted' : 'unmuted',
            since: v.since,
          })),
        },
      };
    });
  },
});
