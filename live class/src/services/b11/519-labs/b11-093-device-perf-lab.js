// B11-093: device performance lab: the page draws a stress grid of video-sized tiles on the real device for ten seconds and reports frame times and long tasks; the platform classes the device (LC-429).
import { multi, sget, b11t } from '../../../lib/b11.js';
export function classify({ frames, droppedPct, p95Ms, longTaskMsPerMin, cores = 2, memoryGb = 2 }) {
  const score =
    (droppedPct > 25 ? 2 : droppedPct > 10 ? 1 : 0) +
    (p95Ms > 50 ? 2 : p95Ms > 33 ? 1 : 0) +
    (longTaskMsPerMin > 3000 ? 2 : longTaskMsPerMin > 1000 ? 1 : 0);
  const cls = score >= 4 ? 'low' : score >= 2 ? 'mid' : 'high';
  const advice =
    cls === 'low'
      ? { maxTiles: 6, videoTier: 'low', note: 'Show few tiles at low quality; offer audio-only.' }
      : cls === 'mid'
        ? { maxTiles: 12, videoTier: 'med', note: 'Medium quality; gallery limited to 12 tiles.' }
        : { maxTiles: 21, videoTier: 'high', note: 'Full gallery is fine.' };
  return { class: cls, score, ...advice, weakHardware: cores <= 2 || memoryGb <= 2 };
}
export default multi({
  id: 'device-perf-lab',
  code: 'B11-093',
  group: 'lab11',
  order: 4193,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-lab.js',
  limit:
    'NEEDS A HARDWARE LAB: run the test on a low-end phone, an older laptop and a current laptop (at least three devices of each class the students use) and check that the class matches reality: the low-end phone must be classed “low” and offered the small gallery.',
  closes: {
    'LC-429': [
      'K',
      'A stress page measures dropped frames, 95th-percentile frame time and long tasks on the real device and the platform classes it with settings advice; needs real low-end and high-end devices',
    ],
  },
  name: 'Device performance lab: stress the tile grid and class the device',
  summary:
    'The page draws 12 moving video-sized tiles for ten seconds and measures how many frames are dropped, how long the slowest frames take and how much the main thread is blocked. The platform turns that into low, mid or high with advice on the number of tiles and video quality, and the device class table fills in from real devices.',
  actions: [
    sget(
      'Devices tested',
      '/api/v1/b11/lab/device',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'class', label: 'Class' },
          { key: 'count', label: 'Devices' },
          { key: 'medianP95', label: 'Median slowest-frame ms' },
        ],
      },
      { auto: true, who: ['admin', 'trainer'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('POST', '/api/v1/b11/lab/device', { need: 'any' }, r => {
      const b = ctx.validate(r.body, {
        frames: 'int:1..100000',
        droppedPct: 'num:0..100',
        p95Ms: 'num:0..10000',
        longTaskMsPerMin: 'num:0..600000',
        cores: 'int:1..256?',
        memoryGb: 'num:0..512?',
      });
      const c = classify(b);
      T('lab_device').insert({ ...c, p95Ms: b.p95Ms, at: Date.now(), userId: r.user.id });
      return { result: c };
    });
    ctx.route('GET', '/api/v1/b11/lab/device', { need: 'any', roles: ['admin', 'trainer'] }, () => {
      const all = T('lab_device').all();
      const med = a => {
        const s = a.slice().sort((x, y) => x - y);
        return s.length ? s[s.length >> 1] : null;
      };
      return {
        result: {
          rows: ['low', 'mid', 'high'].map(c => {
            const x = all.filter(y => y.class === c);
            return { class: c, count: x.length, medianP95: med(x.map(y => y.p95Ms)) };
          }),
        },
      };
    });
  },
});
