// B4-048: escalates unresolved incident reports according to severity-based time limits.
import { autoUi } from '../../../core/kit.js';
const DEF = { highH: 2, mediumH: 24, lowH: 72 };
export default {
  id: 'incident-sla-escalator',
  order: 263,
  group: 'autopilot2',
  codes: {
    'B4-048': ['B', 'Incident SLA escalator: unresolved incidents past their severity time limit → alert'],
  },
  ui: autoUi('incident-sla-escalator', {
    title: 'Incident SLA escalator',
    summary:
      'Open incidents are escalated when older than their limit: high 2 h, medium 24 h, low 72 h by default (configurable). Staff of the class and admins get one alert per incident per day. Behaviour reports go to admins as well.',
    def: DEF,
    labels: { highH: 'High severity limit (h)', mediumH: 'Medium limit (h)', lowH: 'Low limit (h)' },
    rows: 'open',
    cols: [
      { key: 'kind', label: 'Kind' },
      { key: 'severity', label: 'Severity' },
      { key: 'klass', label: 'Class' },
      { key: 'ageH', label: 'Age (h)' },
      { key: 'overdue', label: 'Overdue', fmt: 'bool' },
    ],
  }),
  init(ctx) {
    const scan = c =>
      ctx.db
        .t('incidents')
        .where(i => i.status === 'open')
        .map(i => {
          const lim = { high: c.highH, medium: c.mediumH, low: c.lowH }[i.severity] ?? c.lowH;
          const ageH = (Date.now() - i.createdAt) / 3600000;
          return { i, s: ctx.db.t('sessions').get(i.sessionId), lim, ageH, overdue: ageH > lim };
        });
    ctx.kit.auto('incident-sla-escalator', DEF, {
      ranges: { highH: '0.1..720', mediumH: '0.1..720', lowH: '0.1..720' },
      title: 'Incident SLA escalator',
      every: [
        300000,
        c => {
          let alerts = 0;
          for (const x of scan(c))
            if (
              x.overdue &&
              x.s &&
              !ctx.kit.alert({
                kind: 'incident_overdue',
                key: 'inc_sla:' + x.i.id,
                ttlMs: 24 * 3600000,
                severity: x.i.severity === 'high' ? 'critical' : 'warn',
                sessionId: x.s.id,
                alsoAdmins: x.i.severity === 'high' || x.i.kind === 'behaviour',
                text: `${x.i.severity} ${x.i.kind} incident open ${Math.round(x.ageH * 10) / 10} h (limit ${x.lim} h).`,
              }).duplicate
            )
              alerts++;
          return { alerts };
        },
      ],
      extra: (r, c) => ({
        open: scan(c)
          .filter(x => x.s && ctx.kit.mineOrAdmin(r, x.s))
          .map(x => ({
            kind: x.i.kind,
            severity: x.i.severity,
            klass: ctx.kit.cls(x.s)?.title,
            ageH: Math.round(x.ageH * 10) / 10,
            overdue: x.overdue,
          })),
      }),
    });
  },
};
