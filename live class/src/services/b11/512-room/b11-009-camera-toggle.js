// B11-009: own camera on and off, inside the room's camera policy and the person's audio-only choice (LC-101).
import { multi, sget } from '../../../lib/b11.js';
export default multi({
  id: 'camera-toggle',
  code: 'B11-009',
  group: 'room11',
  order: 4109,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-room-bridge.js',
  limit:
    'TEST IN BROWSER: the camera button must stop and resume the real video track on desktop and phone, and refuse with a reason when the camera is locked or the person is in audio-only mode.',
  closes: {
    'LC-101': [
      'K',
      'Server decision for camera on and off with reasons, shared state and room events are built and tested; acting on a real camera track needs a browser',
    ],
  },
  name: 'Own camera on and off with policy and audio-only respected',
  summary:
    'Turning the camera on is refused with a reason when the trainer locked cameras, when the person chose audio-only mode, or when the room is in a camera-off policy. Turning it off is always allowed.',
  actions: [
    sget(
      'Camera state of the room',
      '/api/v1/sessions/:sid/b11/camera',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Person' },
          { key: 'state', label: 'Camera' },
        ],
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const S = sid => ctx.sstate(sid, 'b11camera', () => ({}));
    ctx.route('POST', '/api/v1/sessions/:sid/b11/camera', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { on: 'bool' });
      const m = ctx.media.state(r.session.id);
      if (b.on) {
        if (ctx.sstate(r.session.id, 'b11audioonly', () => ({}))[r.user.id])
          throw new ctx.HttpError(409, 'audio_only_mode', {
            reason: 'audio_only',
            message: 'You chose audio-only mode. Leave it first to use the camera.',
          });
        if (!ctx.media.can(r.session.id, r.user.id, r.access.relation, 'cam'))
          throw new ctx.HttpError(403, 'camera_locked', {
            reason: m.camPolicy === 'off' ? 'room_camera_policy' : 'locked_by_trainer',
            message: 'The camera is not available to you right now.',
          });
      }
      S(r.session.id)[r.user.id] = { on: b.on, since: Date.now() };
      ctx.save();
      ctx.rt.publish(r.session.id, 'media.selfCamera', { userId: r.user.id, on: b.on });
      return { result: { on: b.on } };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/camera', { need: 'staff' }, r => ({
      result: {
        rows: Object.entries(S(r.session.id)).map(([u, v]) => ({
          userId: u,
          name: ctx.kit.userName(u),
          state: v.on ? 'on' : 'off',
          since: v.since,
        })),
      },
    }));
  },
});
