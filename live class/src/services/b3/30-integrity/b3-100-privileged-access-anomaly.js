// B3-100: watches the ledger's privileged-access events and alerts admins when a staff member reads unusually many sensitive records in an hour or reads them in the small hours.
import { autoUi } from '../../../core/kit.js';
const DEF = { everyMin: 10, hourlyLimit: 40, quietFrom: 23, quietTo: 5, minOffHoursReads: 5 };
export default {
  id: 'privileged-access-anomaly',
  order: 160.9,
  group: 'integrity',
  codes: {
    'B3-100': [
      'B',
      'Privileged-access anomaly: unusual volume or off-hours reading of sensitive records by staff',
    ],
  },
  ui: autoUi('privileged-access-anomaly', {
    title: 'Privileged access anomalies',
    summary:
      'Counts privileged.access ledger events per staff member in the last hour and in the quiet hours (Nairobi time). Over the hourly limit, or ≥ N off-hours reads, raises an alert to admins. A trainer marking late at night is normal for some; the alert asks for a look, not an accusation.',
    def: DEF,
    labels: {
      everyMin: 'Check every (min)',
      hourlyLimit: 'Reads per hour limit',
      quietFrom: 'Quiet hours start (0–23)',
      quietTo: 'Quiet hours end (0–23)',
      minOffHoursReads: 'Off-hours reads to alert',
    },
    who: ['admin'],
    rows: 'recent',
    cols: [
      { key: 'name', label: 'Staff' },
      { key: 'lastHour', label: 'Reads last hour' },
      { key: 'offHours', label: 'Off-hours (24 h)' },
      { key: 'flag', label: 'Flag' },
    ],
  }),
  init(ctx) {
    const hourOf = ts => ctx.kit.tz.parts(ts).hh;
    const quiet = (h, c) =>
      c.quietFrom > c.quietTo ? h >= c.quietFrom || h < c.quietTo : h >= c.quietFrom && h < c.quietTo;
    const eval_ = c => {
      const now = Date.now();
      const ev = ctx.audit.read().filter(e => e.type === 'privileged.access' && e.ts > now - 86400000);
      const by = new Map();
      for (const e of ev) {
        const u = by.get(e.actorId) || { lastHour: 0, offHours: 0 };
        if (e.ts > now - 3600000) u.lastHour++;
        if (quiet(hourOf(e.ts), c)) u.offHours++;
        by.set(e.actorId, u);
      }
      return [...by.entries()].map(([id, u]) => ({
        userId: id,
        name: ctx.kit.userName(id),
        ...u,
        flag: u.lastHour > c.hourlyLimit ? 'volume' : u.offHours >= c.minOffHoursReads ? 'off-hours' : '',
      }));
    };
    ctx.kit.auto('privileged-access-anomaly', DEF, {
      ranges: {
        everyMin: '1..120',
        hourlyLimit: '5..1000',
        quietFrom: '0..23',
        quietTo: '0..23',
        minOffHoursReads: '1..200',
      },
      title: 'Privileged-access anomaly',
      every: [
        600000,
        c => {
          let n = 0;
          for (const x of eval_(c).filter(y => y.flag)) {
            const al = ctx.kit.alert({
              kind: 'integrity.privileged',
              key: `priv:${x.userId}:${x.flag}:${ctx.kit.tz.dayKey(Date.now())}`,
              severity: 'warn',
              audience: ctx.kit.adminIds(),
              ttlMs: 86400000,
              text: `${x.name}: ${x.flag === 'volume' ? x.lastHour + ' sensitive reads in the last hour' : x.offHours + ' sensitive reads in quiet hours'}. Review in the audit log.`,
            });
            if (!al.duplicate) n++;
          }
          return { alerts: n };
        },
      ],
      extra: (r, c) => ({
        recent: eval_(c)
          .sort((a, b) => b.lastHour - a.lastHour)
          .slice(0, 30),
      }),
    });
  },
};
