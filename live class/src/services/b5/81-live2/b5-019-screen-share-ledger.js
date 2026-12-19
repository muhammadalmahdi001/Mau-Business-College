// B5-019: records every screen-share start and stop (who, when, how long) by watching the share routes, because the original share state keeps no history.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'screen-share-ledger',
  code: 'B5-019',
  group: 'live2',
  scope: 'session',
  order: 324,
  who: ['staff'],
  name: 'Screen-share ledger: who shared, when and for how long',
  summary:
    'Every successful share start opens a ledger row and every stop (by the sharer or by staff) closes it. Rows still open when the class ends are closed at the class end. Totals per person show how much of the class was student-led.',
  actions: [
    get(
      'Ledger',
      '/api/v1/sessions/:sid/b5/share-ledger',
      tbl(
        'rows',
        'name|Sharer',
        'startedAt|Started|time',
        'minutes|Minutes',
        'stoppedBy|Stopped by',
        'open|Still open|bool',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = () => ctx.db.t('b5_share_ledger');
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      if (r.method !== 'POST' || !r.session || !r.user) return out;
      if (route.p === '/api/v1/sessions/:sid/screenshare/start')
        T().insert({
          sessionId: r.session.id,
          userId: r.user.id,
          startedAt: Date.now(),
          endedAt: null,
          stoppedBy: null,
        });
      else if (route.p === '/api/v1/sessions/:sid/screenshare/stop') {
        const row = T()
          .where(x => x.sessionId === r.session.id && !x.endedAt)
          .sort((a, b) => b.startedAt - a.startedAt)[0];
        if (row) T().update(row.id, { endedAt: Date.now(), stoppedBy: r.user.id });
      }
      return out;
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b5/share-ledger', { need: 'staff' }, r => {
      const now = Date.now();
      const end = r.session.actualEnd || now;
      const rows = T()
        .where(x => x.sessionId === r.session.id)
        .sort((a, b) => a.startedAt - b.startedAt)
        .map(x => {
          const e = x.endedAt || end;
          return {
            name: ctx.kit.userName(x.userId),
            userId: x.userId,
            startedAt: x.startedAt,
            minutes: Math.round(Math.max(0, e - x.startedAt) / 600) / 100,
            stoppedBy: x.stoppedBy
              ? x.stoppedBy === x.userId
                ? 'self'
                : ctx.kit.userName(x.stoppedBy)
              : '—',
            open: !x.endedAt && r.session.status === 'live',
          };
        });
      const by = {};
      for (const x of rows) by[x.name] = Math.round(((by[x.name] || 0) + x.minutes) * 100) / 100;
      return {
        rows,
        totalMinutes: Math.round(rows.reduce((a, x) => a + x.minutes, 0) * 100) / 100,
        byPerson: by,
      };
    });
  },
});
