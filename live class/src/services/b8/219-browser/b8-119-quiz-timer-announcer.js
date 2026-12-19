// B8-119: spoken (screen-reader) warnings of the time left in a quiz at admin-set thresholds.
import { multi, sget, act } from '../../../lib/b8.js';
const DEF = [300, 120, 60, 30, 10];
export default multi({
  id: 'quiz-timer-announcer',
  code: 'B8-119',
  group: 'browser8',
  order: 1807,
  scope: 'session',
  who: ['student', 'trainer', 'admin'],
  live: 'live/b8-119-timer-announcer.js',
  name: 'Quiz timer announcer: time-left warnings for screen-reader users',
  summary:
    'A quiz timer that changes every second is useless to a screen reader, so the live region is silent except at set moments. The thresholds (default 5 min, 2 min, 1 min, 30 s, 10 s) come from the server and an admin can change them (between 1 and 8 values, 5 s to 2 hours). Each threshold is spoken once per quiz attempt, in plain words such as “2 minutes left”.',
  actions: [
    sget('Thresholds', '/api/v1/b8/browser/timer-thresholds', { type: 'kv', path: 'result' }, { auto: true }),
    act(
      'set',
      'Set thresholds',
      'PUT',
      '/api/v1/b8/browser/timer-thresholds',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [
          { name: 'seconds', label: 'Seconds, comma separated', type: 'text', default: '300,120,60,30,10' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const get = () => ctx.db.t('kv').get('b8:timerthr')?.v || DEF;
    ctx.route('GET', '/api/v1/b8/browser/timer-thresholds', { need: 'any' }, () => ({
      result: { seconds: get() },
      seconds: get(),
    }));
    ctx.route('PUT', '/api/v1/b8/browser/timer-thresholds', { need: 'admin' }, r => {
      const raw = r.body?.seconds;
      const a = (Array.isArray(raw) ? raw : String(raw || '').split(',')).map(x => Number(String(x).trim()));
      if (!a.length || a.length > 8 || a.some(x => !Number.isInteger(x) || x < 5 || x > 7200))
        throw new ctx.HttpError(400, 'thresholds_invalid');
      const v = [...new Set(a)].sort((x, y) => y - x);
      const K = ctx.db.t('kv');
      if (K.get('b8:timerthr')) K.update('b8:timerthr', { v });
      else K.insert({ id: 'b8:timerthr', v });
      ctx.log.audit(r, 'b8.timer_thresholds', { v });
      return { result: { seconds: v } };
    });
  },
});
