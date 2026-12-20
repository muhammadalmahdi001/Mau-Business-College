// B5-115: hours each trainer actually taught in a period, classes led, hours covered as a substitute, and classes cancelled, for payroll or workload review.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'trainer-hours-statement',
  code: 'B5-115',
  group: 'reports3',
  order: 521,
  who: ['admin'],
  name: 'Trainer hours statement: taught, substituted and cancelled',
  summary:
    'For the last N days (default 30): per trainer, classes led and hours from actual start to actual end (planned length where a class never recorded times), hours taught as a substitute for someone else, and the number of their classes that were cancelled. Counts only ended classes as taught.',
  actions: [
    get(
      'Statement',
      '/api/v1/b5/reports/trainer-hours',
      tbl(
        'rows',
        'name|Trainer',
        'classes|Classes led',
        'hours|Hours taught',
        'subHours|Hours as substitute',
        'cancelled|Cancelled',
      ),
      { fields: [F.num('days', 'Last N days', 30)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/reports/trainer-hours', { need: 'admin' }, r => {
      const days = Math.max(1, Math.min(366, Number(r.query.days) || 30));
      const since = Date.now() - days * 86400000;
      const by = new Map();
      const row = u => by.get(u) || by.set(u, { classes: 0, ms: 0, sub: 0, cancelled: 0 }).get(u);
      for (const s of ctx.kit.sessionsWhere(s => s.plannedStart >= since && s.plannedStart <= Date.now())) {
        const k = ctx.kit.cls(s);
        if (s.status === 'cancelled') {
          row(k.leadId).cancelled++;
          continue;
        }
        if (s.status !== 'ended') continue;
        const ms = s.actualStart && s.actualEnd ? s.actualEnd - s.actualStart : s.plannedEnd - s.plannedStart;
        const who = ctx.kit.leadIdOf(s);
        const x = row(who);
        x.classes++;
        if (s.substituteLeadId && s.substituteLeadId !== k.leadId) x.sub += ms;
        else x.ms += ms;
      }
      const rows = [...by]
        .map(([u, x]) => ({
          name: ctx.kit.userName(u),
          classes: x.classes,
          hours: Math.round(x.ms / 360000) / 10,
          subHours: Math.round(x.sub / 360000) / 10,
          cancelled: x.cancelled,
        }))
        .sort((a, b) => b.hours + b.subHours - (a.hours + a.subHours));
      return {
        days,
        rows,
        totalHours: Math.round(rows.reduce((a, x) => a + x.hours + x.subHours, 0) * 10) / 10,
      };
    });
  },
});
