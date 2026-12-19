// B8-118: students whose browser tab has been hidden for longer than N seconds are shown to the trainer as “away” (tab visibility only).
import { multi, sget, b8t } from '../../../lib/b8.js';
export default multi({
  id: 'away-detector',
  code: 'B8-118',
  group: 'browser8',
  order: 1806,
  scope: 'session',
  who: ['student', 'trainer', 'admin'],
  live: 'live/b8-118-away.js',
  name: 'Away detector: who has left the class tab (visibility only)',
  summary:
    'The browser reports only that the class tab became hidden for longer than the configured time (default 30 s) and when it came back with the seconds away. Nothing else about the other tabs or windows is visible, and staff are not tracked. Trainers see who is away right now and each student’s total away time for the class. It is a prompt to ask, not proof of inattention, and it is a signal the student’s browser sends: it can be blocked.',
  actions: [
    sget(
      'Away now',
      '/api/v1/sessions/:sid/b8/away',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Student' },
          { key: 'away', label: 'Away now' },
          { key: 'totalSec', label: 'Total away (s)' },
          { key: 'times', label: 'Times' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const A = b8t(ctx)('away');
    const cfg = () => ctx.kit.cfg('away-detector', { awayAfterSec: 30 }).get();
    ctx.route('GET', '/api/v1/sessions/:sid/b8/away-config', { need: 'member' }, () => ({
      awayAfterSec: cfg().awayAfterSec,
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/b8/away', { need: 'member' }, r => {
      if (['lead', 'co', 'admin', 'assessor'].includes(r.access?.relation))
        return { ok: true, ignored: 'staff' };
      const b = ctx.validate(r.body, { away: 'bool', seconds: 'int:0..86400?' });
      let x = A.find(y => y.sessionId === r.session.id && y.userId === r.user.id);
      if (!x)
        x = A.insert({ sessionId: r.session.id, userId: r.user.id, away: false, totalSec: 0, times: 0 });
      if (b.away) {
        if (!x.away) A.update(x.id, { away: true, since: Date.now(), times: x.times + 1 });
      } else {
        A.update(x.id, {
          away: false,
          totalSec:
            x.totalSec +
            (x.away ? Math.min(b.seconds ?? Math.round((Date.now() - x.since) / 1000), 86400) : 0),
          since: null,
        });
      }
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b8/away', { need: 'teaching' }, r => {
      const rows = A.where(x => x.sessionId === r.session.id)
        .map(x => ({
          name: ctx.kit.userName(x.userId),
          away: x.away ? 'yes' : 'no',
          totalSec: x.totalSec,
          times: x.times,
        }))
        .sort((a, b) => (b.away === 'yes') - (a.away === 'yes') || b.totalSec - a.totalSec);
      return {
        rows,
        summary: `${rows.filter(x => x.away === 'yes').length} away now, ${rows.length} student(s) reported.`,
      };
    });
  },
});
