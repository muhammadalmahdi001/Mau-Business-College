// B11-046: mobile browser support: what each phone browser can do and the limits the room applies to it (LC-427).
import { multi, sget } from '../../../lib/b11.js';
import { classifyBrowser } from '../../../../frontend/js/shared/devices.js';
export function mobileProfile(ua, { cellular = false } = {}) {
  const b = classifyBrowser(ua);
  const limits = {
    maxTilesShown: b.mobile ? 6 : 21,
    defaultVideoTier: b.mobile ? 'low' : 'med',
    canShareScreen: !b.mobile,
    canChooseSpeaker: !(b.os === 'ios' || b.family === 'safari' || b.family === 'firefox'),
    autoplayNeedsGesture: b.os === 'ios' || b.family === 'safari',
    keepAwake: b.mobile,
    startAudioOnly: b.mobile && cellular,
  };
  const notes = [];
  if (b.os === 'ios' && b.family !== 'safari')
    notes.push('On iPhone every browser uses Safari’s engine; update iOS if the camera does not start.');
  if (b.os === 'ios') notes.push('Sound starts after you tap the screen once.');
  if (b.mobile) notes.push('Screen sharing is not available on phones.');
  if (b.family === 'other') notes.push('This browser is not tested; use Chrome, Safari or Firefox.');
  return { browser: b, limits, notes };
}
export default multi({
  id: 'mobile-limits-profile',
  code: 'B11-046',
  group: 'access11',
  order: 4146,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-a11y.js',
  limit:
    'TEST IN BROWSER: join a class from a real Android phone (Chrome), an iPhone (Safari) and a tablet; each profile’s limits must match what the device does.',
  closes: {
    'LC-427': [
      'K',
      'Per-browser mobile profile (tile cap, starting video tier, autoplay gesture, no screen share, data-saver start) is built and tested; verification on real phones is outstanding',
    ],
  },
  name: 'Mobile browser profile: limits and defaults per phone browser',
  summary:
    'Recognises the phone and browser and returns the limits the page applies: fewer tiles, low video by default, audio-only on mobile data, the tap-to-start-sound rule on iPhone, and no screen share on phones.',
  actions: [
    sget(
      'My device profile',
      '/api/v1/b11/mobile/profile',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin', 'trainer', 'student'] },
    ),
  ],
  routes(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b11/mobile/profile',
      { need: 'any', roles: ['admin', 'trainer', 'student'] },
      r => ({
        result: mobileProfile(String(r.query.ua || r.headers['user-agent'] || ''), {
          cellular: r.query.cellular === '1',
        }),
      }),
    );
  },
});
