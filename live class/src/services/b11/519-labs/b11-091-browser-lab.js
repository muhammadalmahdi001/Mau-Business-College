// B11-091: browser lab: a self-test page that really exercises each browser (media capture, a two-peer WebRTC loopback, recorder, event stream, WebSocket) and reports to a coverage board (LC-608).
import { multi, sget, b11t } from '../../../lib/b11.js';
import { classifyBrowser } from '../../../../frontend/js/shared/devices.js';
export const TARGETS = [
  'chrome-desktop',
  'edge-desktop',
  'firefox-desktop',
  'safari-desktop',
  'safari-ios',
  'chrome-android',
];
export const targetOf = ua => {
  const b = classifyBrowser(ua);
  const mob = b.mobile;
  if (b.os === 'ios') return 'safari-ios';
  if (b.os === 'android') return 'chrome-android';
  return (
    { chrome: 'chrome-desktop', edge: 'edge-desktop', firefox: 'firefox-desktop', safari: 'safari-desktop' }[
      b.family
    ] || null
  );
};
export const CHECKS = [
  'getUserMedia',
  'webrtcLoopback',
  'mediaRecorder',
  'eventStream',
  'webSocket',
  'audioContext',
  'setSinkId',
  'getDisplayMedia',
];
export default multi({
  id: 'browser-lab',
  code: 'B11-091',
  group: 'lab11',
  order: 4191,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-lab.js',
  limit:
    'NEEDS REAL BROWSERS: open the lab page on each of the six target browsers (including a real iPhone and an Android phone) and press “Run browser test”; the board must show every target tested with the required checks passing.',
  closes: {
    'LC-608': [
      'K',
      'The browser lab page runs real functional checks (including a WebRTC loopback between two peers in the page) and a coverage board lists which of the six target browsers have reported and passed; needs real browsers',
    ],
  },
  name: 'Browser lab: functional self-test and coverage board',
  summary:
    'A page that actually tries each feature the class needs, including connecting two peers inside the page over WebRTC and recording a short clip, then sends the results. The board shows the six target browsers (Chrome, Edge, Firefox, Safari on computers; Safari on iPhone; Chrome on Android) and whether each has been tested and passed.',
  actions: [
    sget(
      'Coverage board',
      '/api/v1/b11/lab/browsers',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'target', label: 'Browser' },
          { key: 'tested', label: 'Tested' },
          { key: 'passed', label: 'Passed' },
          { key: 'failing', label: 'Failing checks' },
        ],
      },
      { auto: true, who: ['admin', 'trainer'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('POST', '/api/v1/b11/lab/browsers', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { results: 'obj' });
      const t = targetOf(r.headers['user-agent'] || '');
      const res = {};
      for (const k of CHECKS) res[k] = b.results[k] === true ? true : b.results[k] === false ? false : null;
      const rec = {
        target: t,
        ua: String(r.headers['user-agent'] || '').slice(0, 200),
        results: res,
        at: Date.now(),
        userId: r.user.id,
      };
      T('lab_browsers').insert(rec);
      return { result: { target: t, recorded: true } };
    });
    ctx.route('GET', '/api/v1/b11/lab/browsers', { need: 'any', roles: ['admin', 'trainer'] }, () => {
      const all = T('lab_browsers').all();
      const required = ['getUserMedia', 'webrtcLoopback', 'eventStream', 'audioContext'];
      return {
        result: {
          rows: TARGETS.map(t => {
            const mine = all.filter(x => x.target === t).sort((a, b) => b.at - a.at);
            const last = mine[0];
            const failing = last ? required.filter(k => last.results[k] !== true) : [];
            return {
              target: t,
              tested: !!last,
              passed: !!last && failing.length === 0,
              failing: failing.join(', ') || (last ? 'none' : 'not tested'),
              lastAt: last?.at || null,
            };
          }),
        },
      };
    });
  },
});
