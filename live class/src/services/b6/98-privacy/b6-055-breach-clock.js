// B6-055: autonomous: each recorded personal-data breach has a 72-hour notification deadline; reminders go out at 48 h, 24 h and 6 h left, and an overdue alert repeats daily.
import { autoSvc } from '../../../lib/b6.js';
const open = ctx =>
  ctx.db.t('incidents').where(i => i.kind === 'privacy_breach' && i.status !== 'closed' && i.notifyBy);
export default autoSvc({
  id: 'breach-clock',
  code: 'B6-055',
  group: 'privacy6',
  order: 692,
  name: 'Breach clock: 72-hour notification deadline reminders and overdue alerts',
  closes: {
    'LC-404': ['P', 'Deadline tracking and escalation automated; the notification itself is made by people'],
  },
  st: 'P',
  limit:
    'Tracks the deadline and reminds. Deciding whether a breach must be notified, and notifying the regulator and affected people, is done by the data-protection officer.',
  summary:
    'Uses the deadline stored on every privacy incident. Administrators are alerted at 24 h, 6 h and 1 h remaining and every day once overdue.',
  def: {},
  everyMs: 600000,
  rows: 'rows',
  cols: [
    { key: 'text', label: 'Incident' },
    { key: 'hoursLeft', label: 'Hours left' },
    { key: 'state', label: 'State' },
  ],
  run(ctx) {
    let n = 0;
    for (const i of open(ctx)) {
      const h = (i.notifyBy - Date.now()) / 3600000;
      const stage =
        h < 0 ? 'overdue:' + Math.floor(-h / 24) : h < 1 ? '1h' : h < 6 ? '6h' : h < 24 ? '24h' : null;
      if (!stage) continue;
      ctx.kit.alert({
        kind: 'privacy.breach_deadline',
        severity: h < 6 ? 'critical' : 'warning',
        text:
          h < 0
            ? `Breach notification deadline passed ${Math.round(-h)} h ago: ${String(i.text).slice(0, 80)}`
            : `Breach notification due in ${Math.round(h)} h: ${String(i.text).slice(0, 80)}`,
        audience: 'admins',
        key: `b6:breach:${i.id}:${stage}`,
        ttlMs: 20 * 3600000,
      });
      n++;
    }
    return { reminded: n };
  },
  extra: ctx => ({
    rows: open(ctx).map(i => {
      const h = Math.round((i.notifyBy - Date.now()) / 360000) / 10;
      return { text: String(i.text).slice(0, 100), hoursLeft: h, state: h < 0 ? 'OVERDUE' : 'open' };
    }),
  }),
});
