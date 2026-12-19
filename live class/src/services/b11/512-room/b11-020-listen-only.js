// B11-020: graceful handling of denied permissions: listen-only, camera-only or audio-only, recorded so the trainer is not waiting for someone who cannot speak (LC-124).
import { multi, sget } from '../../../lib/b11.js';
import { listenOnlyDecision } from '../../../../frontend/js/shared/devices.js';
export default multi({
  id: 'listen-only',
  code: 'B11-020',
  group: 'room11',
  order: 4120,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-permission-banner.js',
  limit:
    'TEST IN BROWSER: deny the microphone in the browser prompt and join; the student must hear and see, can chat, and appears as “listen-only” to the trainer.',
  closes: {
    'LC-124': [
      'K',
      'Mode decision (listen-only, camera-only, audio-only), per-person record and the trainer’s list are built and tested; the denial itself needs a real browser prompt',
    ],
  },
  name: 'Denied permissions: listen-only, camera-only or audio-only mode',
  summary:
    'When the browser denies the microphone or camera, or has no media support, the page asks which mode applies. The class still counts attendance as usual, chat and polls still work, and the trainer sees who can only listen so nobody is asked to speak who cannot.',
  actions: [
    sget(
      'Who can only listen',
      '/api/v1/sessions/:sid/b11/listen-only',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Person' },
          { key: 'mode', label: 'Mode' },
          { key: 'reason', label: 'Reason' },
        ],
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const S = sid => ctx.sstate(sid, 'b11listenonly', () => ({}));
    ctx.route('POST', '/api/v1/sessions/:sid/b11/listen-only', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { micDenied: 'bool?', camDenied: 'bool?', apiMissing: 'bool?' });
      const d = listenOnlyDecision(b);
      const s = S(r.session.id);
      if (d.mode === 'full') delete s[r.user.id];
      else s[r.user.id] = { mode: d.mode, reason: d.reason, since: Date.now() };
      ctx.save();
      ctx.rt.publish(r.session.id, 'media.mode', { userId: r.user.id, mode: d.mode }, { staffOnly: true });
      return { result: d };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/listen-only', { need: 'staff' }, r => ({
      result: {
        rows: Object.entries(S(r.session.id)).map(([u, v]) => ({
          userId: u,
          name: ctx.kit.userName(u),
          mode: v.mode,
          reason: v.reason,
        })),
      },
    }));
  },
});
