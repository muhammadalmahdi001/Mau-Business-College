// B8-082: classes that started more than N minutes late, per trainer rate, with the recorded reason; CSV available.
import { multi, sget, lp, csvRows, pct } from '../../../lib/b8.js';
import { explain } from '../../b7/116-trainer/b7-052-late-start-explainer.js';
export default multi({
  id: 'late-start-report',
  code: 'B8-082',
  group: 'report8',
  order: 1512,
  who: ['trainer', 'admin'],
  name: 'Late-start report: classes opened late, by trainer, with the recorded reason',
  summary:
    'Classes in a date range whose recorded start was more than N minutes (default 5) after the planned start, with the reason from the recorded state changes (lead opened late, waited, or other), plus each trainer’s late share of the classes they started. Admins see all trainers; trainers only their own classes.',
  actions: [
    sget(
      'Late starts',
      '/api/v1/b8/reports/late-starts',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'date', label: 'Date' },
          { key: 'title', label: 'Class' },
          { key: 'trainer', label: 'Lead' },
          { key: 'lateMin', label: 'Minutes late' },
          { key: 'reason', label: 'Reason' },
        ],
        note: 'summary',
      },
      {
        fields: [
          { name: 'from', label: 'From (YYYY-MM-DD)', type: 'text' },
          { name: 'to', label: 'To (YYYY-MM-DD)', type: 'text' },
          { name: 'minutes', label: 'Later than (min)', type: 'number', default: 5, optional: true },
        ],
      },
    ),
    sget(
      'Download CSV',
      '/api/v1/b8/reports/late-starts.csv',
      { type: 'download', file: 'late-starts.csv' },
      {
        fields: [
          { name: 'from', label: 'From', type: 'text' },
          { name: 'to', label: 'To', type: 'text' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const get = r => {
      const D = /^\d{4}-\d{2}-\d{2}$/;
      if (!D.test(r.query.from || '') || !D.test(r.query.to || ''))
        throw new ctx.HttpError(400, 'dates_must_be_YYYY-MM-DD');
      const a = Date.parse(r.query.from + 'T00:00:00+03:00'),
        b = Date.parse(r.query.to + 'T00:00:00+03:00') + 86400000;
      if (!(b > a) || b - a > 400 * 86400000) throw new ctx.HttpError(400, 'bad_range');
      const min = Math.max(1, Math.min(120, Number(r.query.minutes) || 5));
      const mine = s => r.user.role === 'admin' || ctx.kit.leadIdOf(s) === r.user.id;
      const all = ctx.db
        .t('sessions')
        .where(s => s.actualStart && s.plannedStart >= a && s.plannedStart < b && mine(s));
      const rows = [];
      const per = new Map();
      for (const s of all) {
        const id = ctx.kit.leadIdOf(s),
          late = Math.round((s.actualStart - s.plannedStart) / 60000);
        const x = per.get(id) || { n: 0, late: 0 };
        x.n++;
        if (late > min) {
          x.late++;
          rows.push({
            sessionId: s.id,
            date: lp(s.plannedStart).key,
            title: ctx.kit.cls(s).title,
            trainer: ctx.kit.userName(id),
            lateMin: late,
            reason: explain(ctx, s).reason || '',
          });
        }
        per.set(id, x);
      }
      rows.sort((x, y) => y.lateMin - x.lateMin);
      return {
        rows,
        trainers: [...per].map(([id, x]) => ({
          trainer: ctx.kit.userName(id),
          started: x.n,
          late: x.late,
          latePct: pct(x.late, x.n),
        })),
        min,
      };
    };
    ctx.route('GET', '/api/v1/b8/reports/late-starts', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const g = get(r);
      return {
        rows: g.rows,
        trainers: g.trainers,
        summary: `${g.rows.length} class(es) more than ${g.min} min late.`,
      };
    });
    ctx.route(
      'GET',
      '/api/v1/b8/reports/late-starts.csv',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const g = get(r);
        return {
          __raw: {
            body: csvRows([
              ['date', 'class', 'lead', 'minutes_late', 'reason'],
              ...g.rows.map(x => [x.date, x.title, x.trainer, x.lateMin, x.reason]),
            ]),
            headers: {
              'content-type': 'text/csv; charset=utf-8',
              'content-disposition': 'attachment; filename="late-starts.csv"',
            },
          },
        };
      },
    );
  },
});
