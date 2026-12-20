// B4-061: tracks the 30-day deadline of every open data-subject request and alerts admins as it nears or passes.
import { autoUi } from '../../../core/kit.js';
const DEF = { warnDays: 5 };
export default {
  id: 'dsr-sla-clock',
  order: 291,
  group: 'governance',
  codes: {
    'B4-061': ['B', 'Data-subject request SLA clock: days left per open request, warn and overdue alerts'],
  },
  ui: autoUi('dsr-sla-clock', {
    title: 'Data-request deadlines',
    summary:
      'Every data-subject request not yet fulfilled or rejected, with days left to its due date. Requests within the warning days or overdue raise one alert per request per day to admins.',
    def: DEF,
    labels: { warnDays: 'Warn when days left ≤' },
    rows: 'open',
    cols: [
      { key: 'kind', label: 'Kind' },
      { key: 'status', label: 'Status' },
      { key: 'daysLeft', label: 'Days left' },
      { key: 'state', label: 'State' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const rows = c =>
      ctx.db
        .t('dsr')
        .where(d => !['fulfilled', 'rejected'].includes(d.status))
        .map(d => {
          const left = Math.round((d.dueAt - Date.now()) / 8640000) / 10;
          return {
            d,
            kind: d.kind,
            status: d.status,
            daysLeft: left,
            state: left < 0 ? 'overdue' : left <= c.warnDays ? 'due soon' : 'ok',
          };
        });
    ctx.kit.auto('dsr-sla-clock', DEF, {
      ranges: { warnDays: '1..30' },
      title: 'Data-request deadlines',
      every: [
        3600000,
        c => {
          let alerts = 0;
          for (const x of rows(c))
            if (
              x.state !== 'ok' &&
              !ctx.kit.alert({
                kind: 'dsr_deadline',
                key: 'dsr:' + x.d.id,
                ttlMs: 24 * 3600000,
                severity: x.state === 'overdue' ? 'critical' : 'warn',
                audience: 'admins',
                text: `Data request (${x.kind}) is ${x.state}: ${x.daysLeft} days left.`,
              }).duplicate
            )
              alerts++;
          return { alerts };
        },
      ],
      extra: (r, c) => ({ open: r.user.role === 'admin' ? rows(c).map(({ d, ...x }) => x) : [] }),
    });
  },
};
