// B7-090: the player reports which parts of a replay each student actually watched; staff see a heat strip showing re-watched and skipped minutes.
import { svc, get, tbl, b7t, round } from '../../../lib/b7.js';
export default svc({
  id: 'replay-segment-heatmap',
  code: 'B7-090',
  group: 'record7',
  order: 961,
  scope: 'session',
  who: ['teaching'],
  st: 'B',
  liveGlobal: 'live/b7-090-replay-watch.js',
  name: 'Replay heat strip: which minutes of a recording students watched, and which they skipped',
  summary:
    'While a replay plays, the page reports watched time ranges in seconds every 15 seconds. The server merges each student’s ranges, caps them at 300 ranges, and counts for each 60-second slot how many different students watched any part of it. Staff see slots, viewers and a share of the students who opened the replay. Only counts are shown to staff in this view; names are not.',
  actions: [
    get(
      'Heat strip',
      '/api/v1/sessions/:sid/b7/recordings/:rid/heat',
      { type: 'bars', rows: 'slots', label: 'minute', value: 'viewers' },
      {
        who: ['teaching'],
        fields: [{ name: 'rid', label: 'Recording', ref: 'recordings', optional: false }],
      },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('replay_ranges');
    const merge = rs => {
      const s = rs
        .filter(x => Array.isArray(x) && x[1] > x[0])
        .map(x => [Math.max(0, +x[0]), +x[1]])
        .sort((a, b) => a[0] - b[0]);
      const out = [];
      for (const r of s) {
        const l = out[out.length - 1];
        if (l && r[0] <= l[1] + 1) l[1] = Math.max(l[1], r[1]);
        else out.push([...r]);
      }
      return out.slice(0, 300);
    };
    ctx.route(
      'POST',
      '/api/v1/sessions/:sid/recordings/:rid/b7/watched',
      { need: 'access', status: 202 },
      r => {
        const b = ctx.validate(r.body, { ranges: 'arr:1..200' });
        const rec = ctx.db.t('recordings').get(r.params.rid);
        if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
        const clean = b.ranges.filter(
          x =>
            Array.isArray(x) &&
            x.length === 2 &&
            Number.isFinite(+x[0]) &&
            Number.isFinite(+x[1]) &&
            +x[1] <= 86400,
        );
        const ex = T.find(x => x.recordingId === rec.id && x.userId === r.user.id);
        const ranges = merge([...(ex?.ranges || []), ...clean]);
        ex ? T.update(ex.id, { ranges }) : T.insert({ recordingId: rec.id, userId: r.user.id, ranges });
        return { ok: true };
      },
    );
    ctx.route('GET', '/api/v1/sessions/:sid/b7/recordings/:rid/heat', { need: 'teaching' }, r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      const rows = T.where(x => x.recordingId === rec.id);
      const len = Math.ceil(
        (rec.durationMs || Math.max(0, ...rows.flatMap(x => x.ranges.map(q => q[1] * 1000)), 60000)) / 60000,
      );
      const slots = Array.from({ length: Math.max(1, len) }, (_, i) => ({
        minute: String(i),
        viewers: rows.filter(x => x.ranges.some(q => q[0] < (i + 1) * 60 && q[1] > i * 60)).length,
      }));
      const top = slots.reduce((a, b) => (b.viewers > a.viewers ? b : a), slots[0]);
      return { viewersTotal: rows.length, slots, mostWatchedMinute: rows.length ? top.minute : null };
    });
  },
});
