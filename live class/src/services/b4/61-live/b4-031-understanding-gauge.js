// B4-031: class understanding estimated from graded polls: correct share per poll, smoothed, with a falling-trend warning.
import { svc, get, tbl, kv } from '../../../lib/b4.js';
export default svc({
  id: 'understanding-gauge',
  code: 'B4-031',
  group: 'live',
  order: 241,
  scope: 'session',
  who: ['staff'],
  name: 'Understanding gauge: correct share across graded polls with trend',
  summary:
    'Uses polls that have a correct answer. Per poll: correct responses ÷ responses. The gauge is the exponentially smoothed value (alpha 0.5) in poll order; if the last two polls are each 15+ points below the one before, it warns that understanding is falling. Needs at least one graded poll.',
  actions: [
    get(
      'Gauge',
      '/api/v1/sessions/:sid/b4/understanding',
      tbl('polls', 'title|Poll', 'responses|Responses', 'correctPct|Correct|pct'),
      { auto: true, note: 'reading' },
    ),
  ],
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/sessions/:sid/b4/understanding', { need: 'staff' }, r => {
      const T = n => ctx.db.t(n);
      const polls = T('polls')
        .where(p => p.sessionId === r.session.id && p.correct)
        .sort((a, b) => a.createdAt - b.createdAt);
      const rows = polls
        .map(p => {
          const rs = T('poll_responses').where(x => x.pollId === p.id);
          const ok = rs.filter(x => (x.score || 0) > 0).length;
          return {
            title: p.title,
            responses: rs.length,
            correctPct: rs.length ? stats.pct(ok, rs.length) : null,
          };
        })
        .filter(x => x.correctPct !== null);
      const v = rows.map(x => x.correctPct);
      const gauge = v.length ? stats.round(stats.ses(v, 0.5).level, 1) : null;
      const falling =
        v.length >= 3 && v[v.length - 2] <= v[v.length - 3] - 15 && v[v.length - 1] <= v[v.length - 2] - 15;
      return {
        gaugePct: gauge,
        falling,
        polls: rows,
        reading:
          gauge === null
            ? 'No graded polls with responses yet.'
            : falling
              ? 'Understanding is falling over the last two polls: consider re-explaining.'
              : `Smoothed understanding ${gauge}%.`,
      };
    });
  },
});
