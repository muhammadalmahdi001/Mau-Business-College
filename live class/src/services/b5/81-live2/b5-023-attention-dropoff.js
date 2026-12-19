// B5-023: when connections drop during the class: disconnect events per 5-minute slice with the peak slice.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'attention-dropoff',
  code: 'B5-023',
  group: 'live2',
  scope: 'session',
  order: 328,
  who: ['staff'],
  name: 'Drop-off timeline: disconnects per 5-minute slice',
  summary:
    'Counts membership “disconnected” events in five-minute slices from the start of the class and names the busiest slice. A spike usually means a network or power issue; a steady rise late in the class means fatigue.',
  actions: [
    get(
      'Timeline',
      '/api/v1/sessions/:sid/b5/dropoff',
      tbl('rows', 'slice|Minutes into class', 'disconnects|Disconnects', 'students|Students affected'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b5/dropoff', { need: 'staff' }, r => {
      const t0 = r.session.actualStart || r.session.plannedStart;
      const by = new Map();
      for (const e of ctx.db
        .t('mevents')
        .where(e => e.sessionId === r.session.id && e.type === 'disconnected' && e.ts >= t0)) {
        const i = Math.floor((e.ts - t0) / 300000);
        const x = by.get(i) || { n: 0, u: new Set() };
        x.n++;
        x.u.add(e.userId);
        by.set(i, x);
      }
      const rows = [...by]
        .sort((a, b) => a[0] - b[0])
        .map(([i, x]) => ({ slice: `${i * 5}–${i * 5 + 5}`, disconnects: x.n, students: x.u.size }));
      const peak = [...rows].sort((a, b) => b.disconnects - a.disconnects)[0];
      return { rows, total: rows.reduce((a, x) => a + x.disconnects, 0), peak: peak ? peak.slice : null };
    });
  },
});
