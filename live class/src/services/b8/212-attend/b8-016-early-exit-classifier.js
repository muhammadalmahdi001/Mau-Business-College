// B8-016: students marked “left early” are split into dropped connections and deliberate leaves from their last membership event.
import { rpt } from '../../../lib/b8.js';
export default rpt({
  id: 'early-exit-classifier',
  code: 'B8-016',
  group: 'attend8',
  order: 1102,
  scope: 'session',
  who: ['teaching'],
  path: '/api/v1/sessions/:sid/b8/early-exits',
  need: { need: 'teaching' },
  name: 'Early-exit classifier: dropped connection or deliberate leave',
  summary:
    'For each student with status “left early” the latest leave-type event decides: voluntary leave → deliberate; disconnect or reconnect timeout → dropped connection (candidate for an excusal); nothing recorded → unknown.',
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'lastEvent', label: 'Last event' },
    { key: 'class', label: 'Classified as' },
  ],
  run(ctx, r) {
    const rows = [];
    for (const a of ctx.kit.attendanceOf(r.session.id)) {
      if (ctx.kit.statusOf(a) !== 'left_early') continue;
      const ev = ctx.db
        .t('mevents')
        .where(
          e =>
            e.sessionId === r.session.id &&
            e.userId === a.userId &&
            ['voluntary_left', 'timeout_left', 'disconnected', 'reconnected', 'removed'].includes(e.type),
        )
        .sort((x, y) => y.ts - x.ts)[0];
      const t = ev?.type;
      rows.push({
        name: ctx.kit.userName(a.userId),
        lastEvent: t || 'none',
        class:
          t === 'voluntary_left'
            ? 'deliberate leave'
            : t === 'timeout_left' || t === 'disconnected'
              ? 'dropped connection'
              : t === 'removed'
                ? 'removed by staff'
                : 'unknown',
      });
    }
    return {
      rows,
      summary: `${rows.filter(x => x.class === 'dropped connection').length} dropped, ${rows.filter(x => x.class === 'deliberate leave').length} deliberate of ${rows.length}.`,
    };
  },
});
