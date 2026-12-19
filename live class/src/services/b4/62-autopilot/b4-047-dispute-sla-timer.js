// B4-047: watches the response time for attendance disputes and escalates those past the service level.
import { autoUi } from '../../../core/kit.js';
const DEF = { hours: 72 };
export default {
  id: 'dispute-sla-timer',
  order: 262,
  group: 'autopilot2',
  codes: {
    'B4-047': ['B', 'Dispute SLA timer: open attendance disputes past N hours → lead and admin alert'],
  },
  ui: autoUi('dispute-sla-timer', {
    title: 'Dispute SLA timer',
    summary:
      'Open attendance disputes older than the configured hours are escalated once per day to the class lead and admins. The table shows every open dispute with its age and hours left to the deadline.',
    def: DEF,
    labels: { hours: 'Response target (hours)' },
    rows: 'open',
    cols: [
      { key: 'student', label: 'Student' },
      { key: 'klass', label: 'Class' },
      { key: 'ageH', label: 'Age (h)' },
      { key: 'leftH', label: 'Hours to target' },
    ],
  }),
  init(ctx) {
    const all = c =>
      ctx.db
        .t('disputes')
        .where(d => d.status === 'open')
        .map(d => ({
          d,
          s: ctx.db.t('sessions').get(d.sessionId),
          ageH: Math.round((Date.now() - d.createdAt) / 360000) / 10,
        }))
        .map(x => ({ ...x, leftH: Math.round((c.hours - x.ageH) * 10) / 10 }));
    ctx.kit.auto('dispute-sla-timer', DEF, {
      ranges: { hours: '1..720' },
      title: 'Dispute SLA timer',
      every: [
        900000,
        c => {
          let alerts = 0;
          for (const y of all(c))
            if (
              y.leftH <= 0 &&
              y.s &&
              !ctx.kit.alert({
                kind: 'dispute_overdue',
                key: 'disp_sla:' + y.d.id,
                ttlMs: 24 * 3600000,
                severity: 'warn',
                sessionId: y.s.id,
                alsoAdmins: true,
                text: `Attendance dispute by ${ctx.kit.userName(y.d.userId)} has been open ${y.ageH} h (target ${c.hours} h).`,
              }).duplicate
            )
              alerts++;
          return { alerts };
        },
      ],
      extra: (r, c) => ({
        open: all(c)
          .filter(y => y.s && ctx.kit.mineOrAdmin(r, y.s))
          .map(y => ({
            student: ctx.kit.userName(y.d.userId),
            klass: ctx.kit.cls(y.s)?.title,
            ageH: y.ageH,
            leftH: y.leftH,
          })),
      }),
    });
  },
};
