// B11-043: low-bandwidth behaviour: the video quality ladder steps down quickly and up slowly, and switches video off before audio suffers (LC-422).
import { multi, sget } from '../../../lib/b11.js';
import { bandwidthTarget } from '../../../../frontend/js/shared/room.js';
export default multi({
  id: 'bandwidth-ladder',
  code: 'B11-043',
  group: 'access11',
  order: 4143,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-connection.js',
  limit:
    'TEST IN BROWSER: throttle the network to “Slow 3G” in the browser tools during a call; video must step down, then off, audio must stay clear, and video must return after the network recovers.',
  closes: {
    'LC-422': [
      'K',
      'Four-step ladder (off, low, medium, high) with fast step-down and slow step-up is built and tested; applying it to real senders needs a browser',
    ],
  },
  name: 'Low-bandwidth ladder: video steps down fast and up slowly',
  summary:
    'From bitrate, loss and delay the server picks the highest video step the connection can carry (off, 120, 350 or 900 kbit/s), steps down at once, and steps up one level only after 15 seconds of a good connection, so quality does not flap.',
  actions: [
    sget(
      'Where my video should be',
      '/api/v1/b11/bandwidth/preview?kbps=300&lossPct=1&rttMs=80&current=high',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin', 'trainer', 'student'] },
    ),
  ],
  routes(ctx) {
    const parse = o => ({
      kbps: o.kbps === undefined || o.kbps === '' ? null : Number(o.kbps),
      lossPct: Number(o.lossPct) || 0,
      rttMs: Number(o.rttMs) || 0,
      current: ['off', 'low', 'med', 'high'].includes(o.current) ? o.current : 'high',
      audioOnly: o.audioOnly === true || o.audioOnly === '1',
      goodForMs: Number(o.goodForMs) || 0,
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b11/bandwidth', { need: 'member' }, r => {
      const b = ctx.validate(r.body, {
        kbps: 'num:0..100000?',
        lossPct: 'num:0..100?',
        rttMs: 'num:0..60000?',
        current: 'enum:off|low|med|high?',
        audioOnly: 'bool?',
        goodForMs: 'num:0..3600000?',
      });
      return { result: bandwidthTarget(parse(b)) };
    });
    ctx.route(
      'GET',
      '/api/v1/b11/bandwidth/preview',
      { need: 'any', roles: ['admin', 'trainer', 'student'] },
      r => ({ result: bandwidthTarget(parse(r.query)) }),
    );
  },
});
