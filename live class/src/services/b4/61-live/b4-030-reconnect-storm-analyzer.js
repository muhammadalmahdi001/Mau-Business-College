// B4-030: finds students who disconnect/reconnect repeatedly in a short window and recommends the audio-only profile.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'reconnect-storm-analyzer',
  code: 'B4-030',
  group: 'live',
  order: 240,
  scope: 'session',
  who: ['staff'],
  name: 'Reconnect-storm analyzer: unstable connections per student in 10-minute windows',
  summary:
    'Counts reconnect and disconnect events per student in the busiest 10-minute window of the class. Three or more reconnects in a window marks the connection unstable and recommends switching that student to audio-only / low-bandwidth.',
  actions: [
    get(
      'Analyse',
      '/api/v1/sessions/:sid/b4/reconnects',
      tbl(
        'students',
        'name|Student',
        'reconnects|Reconnects',
        'disconnects|Disconnects',
        'worstWindowReconnects|Worst 10 min',
        'advice|Advice',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const W = 600000;
    ctx.route('GET', '/api/v1/sessions/:sid/b4/reconnects', { need: 'staff' }, r => {
      const ev = ctx.db
        .t('mevents')
        .where(e => e.sessionId === r.session.id && ['reconnected', 'disconnected'].includes(e.type));
      const by = new Map();
      for (const e of ev) (by.get(e.userId) || by.set(e.userId, []).get(e.userId)).push(e);
      return {
        students: [...by]
          .map(([u, es]) => {
            const rc = es
              .filter(e => e.type === 'reconnected')
              .map(e => e.ts)
              .sort((a, b) => a - b);
            let worst = 0;
            for (let i = 0; i < rc.length; i++) {
              let j = i;
              while (j < rc.length && rc[j] - rc[i] <= W) j++;
              worst = Math.max(worst, j - i);
            }
            return {
              name: ctx.kit.userName(u),
              reconnects: rc.length,
              disconnects: es.length - rc.length,
              worstWindowReconnects: worst,
              advice: worst >= 3 ? 'Unstable: suggest audio-only or low-bandwidth profile' : 'OK',
            };
          })
          .filter(x => x.reconnects || x.disconnects)
          .sort((a, c) => c.worstWindowReconnects - a.worstWindowReconnects),
      };
    });
  },
});
