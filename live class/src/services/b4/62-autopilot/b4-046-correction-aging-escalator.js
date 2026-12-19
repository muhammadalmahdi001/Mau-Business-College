// B4-046: escalates attendance corrections that nobody has decided for too long.
import { autoUi } from '../../../core/kit.js';
const DEF = { hours: 48 };
export default {
  id: 'correction-aging-escalator',
  order: 261,
  group: 'autopilot2',
  codes: {
    'B4-046': [
      'B',
      'Correction aging escalator: pending attendance corrections older than N hours → admin alert',
    ],
  },
  ui: autoUi('correction-aging-escalator', {
    title: 'Correction aging escalator',
    summary:
      'Attendance corrections still “pending” after the configured hours are escalated to admins, one alert per correction per day, naming the class, student and age, so records are not left in limbo.',
    def: DEF,
    labels: { hours: 'Escalate after (hours)' },
    rows: 'aging',
    cols: [
      { key: 'student', label: 'Student' },
      { key: 'klass', label: 'Class' },
      { key: 'ageH', label: 'Age (h)' },
      { key: 'to', label: 'Proposed status' },
    ],
  }),
  init(ctx) {
    const find = c =>
      ctx.db
        .t('att_corrections')
        .where(x => x.status === 'pending' && Date.now() - x.createdAt >= c.hours * 3600000)
        .map(x => ({
          x,
          s: ctx.db.t('sessions').get(x.sessionId),
          ageH: Math.round((Date.now() - x.createdAt) / 360000) / 10,
        }));
    ctx.kit.auto('correction-aging-escalator', DEF, {
      ranges: { hours: '1..720' },
      title: 'Correction aging escalator',
      every: [
        900000,
        c => {
          let alerts = 0;
          for (const y of find(c))
            if (
              !ctx.kit.alert({
                kind: 'correction_aging',
                key: 'corr_age:' + y.x.id,
                ttlMs: 24 * 3600000,
                severity: 'warn',
                audience: 'admins',
                text: `Attendance correction for ${ctx.kit.userName(y.x.userId)} in ${ctx.kit.cls(y.s || {})?.title || 'a class'} has been pending ${y.ageH} h.`,
              }).duplicate
            )
              alerts++;
          return { alerts };
        },
      ],
      extra: (r, c) => ({
        aging: find(c)
          .filter(y => y.s && ctx.kit.mineOrAdmin(r, y.s))
          .map(y => ({
            student: ctx.kit.userName(y.x.userId),
            klass: ctx.kit.cls(y.s)?.title,
            ageH: y.ageH,
            to: y.x.toStatus,
          })),
      }),
    });
  },
};
