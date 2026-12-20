// B8-043: when a class has ended, questions still open are compiled into one digest for the lead and carried into the class’s next session.
import { watched, b8t, clamp } from '../../../lib/b8.js';
export default watched({
  id: 'parking-lot-digest',
  code: 'B8-043',
  group: 'live8',
  order: 1301,
  path: '/api/v1/b8/live/parking-lot',
  name: 'Parking-lot digest: unanswered questions carried to the next class',
  summary:
    'Within 48 hours after a class ends, every question still open (never answered) is gathered once into a digest, the lead is notified, and a copy is added to the next scheduled session of the same class marked as carried over. One digest per class session; re-running never repeats it.',
  fields: [
    { name: 'sinceHours', label: 'Ended within (hours)', type: 'number', default: 48, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'open', label: 'Open questions' },
    { key: 'carried', label: 'Carried to next class' },
    { key: 'at', label: 'Digest at', fmt: 'time' },
  ],
  run(ctx, r) {
    const D = b8t(ctx)('parking');
    const since = Date.now() - clamp(r.query.sinceHours, 48, 1, 720) * 3600000;
    if (r.system || r.user.role === 'admin')
      for (const s of ctx.db.t('sessions').where(s => s.status === 'ended' && (s.actualEnd || 0) >= since)) {
        if (D.find(x => x.sessionId === s.id)) continue;
        const open = ctx.db.t('questions').where(q => q.sessionId === s.id && q.status === 'open');
        if (!open.length) {
          D.insert({ sessionId: s.id, open: 0, carried: 0, texts: [] });
          continue;
        }
        const nxt = ctx.db
          .t('sessions')
          .where(
            x =>
              x.classId === s.classId &&
              x.plannedStart > s.plannedStart &&
              ['scheduled', 'open'].includes(x.status),
          )
          .sort((a, b) => a.plannedStart - b.plannedStart)[0];
        let carried = 0;
        if (nxt)
          for (const q of open) {
            ctx.db.t('questions').insert({
              sessionId: nxt.id,
              userId: q.userId,
              name: q.name,
              text: q.text,
              segmentId: null,
              status: 'open',
              votes: [],
              carriedFrom: q.id,
            });
            carried++;
          }
        D.insert({
          sessionId: s.id,
          open: open.length,
          carried,
          texts: open.map(q => q.text).slice(0, 50),
          nextSessionId: nxt?.id || null,
        });
        ctx.notify([ctx.kit.leadIdOf(s)], {
          type: 'questions.parked',
          sessionId: s.id,
          title: 'Unanswered questions from your class',
          body: `${open.length} question(s) were not answered${nxt ? ' and have been added to your next class' : ''}.`,
          dedupeKey: 'b8park:' + s.id,
        });
      }
    const rows = D.all()
      .filter(x => x.open > 0)
      .map(x => {
        const s = ctx.db.t('sessions').get(x.sessionId);
        return {
          title: ctx.kit.cls(s)?.title,
          open: x.open,
          carried: x.carried,
          at: x.createdAt,
          sessionId: x.sessionId,
        };
      })
      .filter(x => r.user.role === 'admin' || ctx.kit.mineOrAdmin(r, ctx.db.t('sessions').get(x.sessionId)));
    return { rows, summary: `${rows.length} digest(s) with parked questions.` };
  },
});
