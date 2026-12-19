// B5-027: staff set a minimum gap between a student's chat messages; the chat route then refuses faster posts with a retry time. Staff are never limited.
import { svc, act, kv } from '../../../lib/b5.js';
export default svc({
  id: 'chat-slow-mode',
  code: 'B5-027',
  group: 'live2',
  scope: 'session',
  order: 332,
  who: ['staff'],
  name: 'Chat slow mode: enforced minimum gap between student messages',
  summary:
    'Set 0–300 seconds. While on, a student’s second message inside the gap is rejected with HTTP 429 and “retry after” seconds; staff messages are unaffected. Every change is written to the audit ledger.',
  actions: [
    act('get', 'Current setting', 'GET', '/api/v1/sessions/:sid/b5/slow-mode', kv(), { auto: true }),
    act('set', 'Set slow mode', 'PUT', '/api/v1/sessions/:sid/b5/slow-mode', kv(), {
      fields: [{ name: 'seconds', label: 'Seconds between messages (0 = off)', type: 'number', default: 10 }],
    }),
  ],
  init(ctx) {
    const st = sid => ctx.sstate(sid, 'b5slow', { sec: 0 });
    const last = new Map();
    ctx.hooks.around.push(async (r, route, next) => {
      if (
        r.method === 'POST' &&
        route.p === '/api/v1/sessions/:sid/chat' &&
        r.session &&
        r.user?.role === 'student'
      ) {
        const sec = st(r.session.id).sec;
        if (sec > 0) {
          const k = r.session.id + ':' + r.user.id;
          const t = last.get(k) || 0;
          const wait = Math.ceil((t + sec * 1000 - Date.now()) / 1000);
          if (wait > 0) throw new ctx.HttpError(429, 'slow_mode', { retryAfterSec: wait, gapSec: sec });
          const out = await next();
          last.set(k, Date.now());
          return out;
        }
      }
      return next();
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b5/slow-mode', { need: 'staff' }, r => ({
      seconds: st(r.session.id).sec,
    }));
    ctx.route('PUT', '/api/v1/sessions/:sid/b5/slow-mode', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { seconds: 'int:0..300' });
      const s = st(r.session.id);
      const before = s.sec;
      s.sec = b.seconds;
      ctx.save();
      ctx.log.audit(r, 'b5.slow_mode', { before, after: b.seconds });
      ctx.rt.publish(r.session.id, 'b5.slow_mode', { seconds: b.seconds });
      return { seconds: s.sec };
    });
  },
});
