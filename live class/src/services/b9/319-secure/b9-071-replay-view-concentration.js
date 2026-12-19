// B9-071: people who opened many recordings in a day, and what share of their opens were downloads.
import { rpt, clamp, pctOf, lp } from '../../../lib/b9.js';
export default rpt({
  id: 'replay-view-concentration',
  code: 'B9-071',
  group: 'secure9',
  order: 2071,
  who: ['admin'],
  path: '/api/v1/b9/secure/replay-concentration',
  name: 'Replay view concentration: heavy recording viewers and downloaders',
  summary:
    'Per person and day, recording views from the view log. Days with at least N views (default 15) are listed with the download share. Revision before exams looks like this too, so it is context for a conversation, not a verdict.',
  fields: [{ name: 'minViews', label: 'At least views a day', type: 'number', default: 15, optional: true }],
  cols: [
    { key: 'name', label: 'Person' },
    { key: 'day', label: 'Day' },
    { key: 'views', label: 'Views' },
    { key: 'recordings', label: 'Different recordings' },
    { key: 'downloadPct', label: 'Downloads (%)' },
  ],
  run(ctx, r) {
    const min = clamp(r.query.minViews, 15, 2, 10000);
    const m = new Map();
    for (const v of ctx.db.t('rec_views').all()) {
      const k = v.userId + '|' + lp(v.ts).key;
      const o = m.get(k) || m.set(k, { n: 0, d: 0, r: new Set() }).get(k);
      o.n++;
      if (v.download) o.d++;
      o.r.add(v.recordingId);
    }
    const rows = [...m]
      .filter(([, o]) => o.n >= min)
      .map(([k, o]) => ({
        name: ctx.kit.userName(k.split('|')[0]),
        day: k.split('|')[1],
        views: o.n,
        recordings: o.r.size,
        downloadPct: pctOf(o.d, o.n),
      }))
      .sort((a, b) => b.views - a.views);
    return { rows, summary: `${rows.length} heavy viewing day(s).` };
  },
});
