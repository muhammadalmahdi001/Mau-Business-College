// B9-133: browsers report main-thread stalls and dropped frames; the server groups them by device class and flags devices that cannot keep up (LC-429).
import { multi, sget, b9t, median, round, STAFF } from '../../../lib/b9.js';
export const deviceClass = ({ memoryGb, cores }) =>
  (memoryGb && memoryGb <= 2) || (cores && cores <= 2)
    ? 'low'
    : memoryGb && memoryGb >= 8 && cores >= 6
      ? 'high'
      : 'mid';
export const struggling = r => r.longTaskMsPerMin > 1500 || r.droppedFramePct > 30;
export default multi({
  id: 'device-performance-budget',
  code: 'B9-133',
  group: 'cap9',
  order: 2133,
  who: ['student', 'trainer', 'admin'],
  st: 'B',
  liveGlobal: 'live/b9-133-perf.js',
  closes: {
    'LC-429': [
      'P',
      'Main-thread and frame measurements from real devices are classed and judged against a budget; no hardware lab was used',
    ],
  },
  name: 'Device performance budget: which student devices cannot keep up with the class',
  summary:
    'During class the browser measures time lost to long tasks per minute, the share of frames longer than 50 ms, memory in use, and the device’s reported memory and cores. The server puts each device in a class (low, mid, high) and marks it struggling when more than 1.5 seconds a minute is lost to long tasks or more than 30% of frames are dropped. Staff see the share of struggling devices per class, which sets what the classroom can ask of them (video size, number of tiles).',
  actions: [
    sget(
      'Budget',
      '/api/v1/b9/cap/device-budget',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'class', label: 'Device class' },
          { key: 'people', label: 'People' },
          { key: 'medianLongTaskMs', label: 'Median long-task ms/min' },
          { key: 'medianDropPct', label: 'Median dropped frames (%)' },
          { key: 'strugglingPct', label: 'Struggling (%)' },
        ],
        note: 'summary',
      },
      { auto: true, who: STAFF },
    ),
  ],
  routes(ctx) {
    const T = () => b9t(ctx)('perf');
    ctx.route('POST', '/api/v1/b9/cap/device-budget', { need: 'any', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        longTaskMsPerMin: 'int:0..60000',
        droppedFramePct: 'int:0..100',
        heapMb: 'int:0..32768?',
        memoryGb: 'num:0..512?',
        cores: 'int:1..256?',
      });
      const cls = deviceClass(b);
      const row = { userId: r.user.id, ...b, class: cls, struggling: struggling(b) };
      const prev = T().find(x => x.userId === r.user.id);
      prev ? T().update(prev.id, row) : T().insert(row);
      return { class: cls, struggling: row.struggling };
    });
    ctx.route('GET', '/api/v1/b9/cap/device-budget', { need: 'any', roles: STAFF }, () => {
      const g = new Map();
      for (const x of T().all()) (g.get(x.class) || g.set(x.class, []).get(x.class)).push(x);
      const rows = ['low', 'mid', 'high']
        .filter(c => g.has(c))
        .map(c => {
          const a = g.get(c);
          return {
            class: c,
            people: a.length,
            medianLongTaskMs: Math.round(median(a.map(x => x.longTaskMsPerMin))),
            medianDropPct: Math.round(median(a.map(x => x.droppedFramePct))),
            strugglingPct: round((100 * a.filter(x => x.struggling).length) / a.length, 1),
          };
        });
      const all = T().all();
      return {
        rows,
        summary: `${all.filter(x => x.struggling).length} of ${all.length} device(s) struggling.`,
      };
    });
  },
});
