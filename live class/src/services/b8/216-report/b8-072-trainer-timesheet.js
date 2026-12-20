// B8-072: hours each trainer actually delivered in a month (actual start to end, not the plan), with the difference to the plan, as CSV with a SHA-256.
import crypto from 'node:crypto';
import { multi, sget, lp, hrs, csvRows } from '../../../lib/b8.js';
export const sheet = (ctx, ym) => {
  const m = new Map();
  for (const s of ctx.db
    .t('sessions')
    .where(s => ['ended', 'archived'].includes(s.status) && s.actualStart && s.actualEnd)) {
    if (!lp(s.actualStart).key.startsWith(ym)) continue;
    const id = ctx.kit.leadIdOf(s);
    const x = m.get(id) || { trainerId: id, classes: 0, actualMs: 0, plannedMs: 0 };
    x.classes++;
    x.actualMs += s.actualEnd - s.actualStart;
    x.plannedMs += s.plannedEnd - s.plannedStart;
    m.set(id, x);
  }
  return [...m.values()]
    .map(x => ({
      trainerId: x.trainerId,
      trainer: ctx.kit.userName(x.trainerId),
      classes: x.classes,
      actualHours: hrs(x.actualMs),
      plannedHours: hrs(x.plannedMs),
      diffHours: hrs(x.actualMs - x.plannedMs),
    }))
    .sort((a, b) => (a.trainer < b.trainer ? -1 : 1));
};
export default multi({
  id: 'trainer-timesheet',
  code: 'B8-072',
  group: 'report8',
  order: 1502,
  who: ['trainer', 'admin'],
  name: 'Trainer timesheet: hours actually delivered in a month',
  summary:
    'For a calendar month (YYYY-MM) every ended class counts from its recorded start to its recorded end, credited to the lead who ran it (substitutes included). Planned hours and the difference are shown. Admins see all trainers; trainers see only themselves. The CSV carries a SHA-256 in the response header so the file can be checked later.',
  actions: [
    sget(
      'Timesheet',
      '/api/v1/b8/reports/timesheet',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'trainer', label: 'Trainer' },
          { key: 'classes', label: 'Classes' },
          { key: 'actualHours', label: 'Delivered h' },
          { key: 'plannedHours', label: 'Planned h' },
          { key: 'diffHours', label: 'Difference h' },
        ],
        note: 'summary',
      },
      { fields: [{ name: 'month', label: 'Month (YYYY-MM)', type: 'text' }] },
    ),
    sget(
      'Download CSV',
      '/api/v1/b8/reports/timesheet.csv',
      { type: 'download', file: 'timesheet.csv' },
      { fields: [{ name: 'month', label: 'Month (YYYY-MM)', type: 'text' }] },
    ),
  ],
  routes(ctx) {
    const get = r => {
      const ym = String(r.query.month || '');
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) throw new ctx.HttpError(400, 'month_must_be_YYYY-MM');
      return { ym, rows: sheet(ctx, ym).filter(x => r.user.role === 'admin' || x.trainerId === r.user.id) };
    };
    ctx.route('GET', '/api/v1/b8/reports/timesheet', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const { ym, rows } = get(r);
      return {
        rows,
        summary: `${rows.length} trainer(s) in ${ym}; ${hrs(rows.reduce((a, x) => a + x.actualHours * 3600000, 0))} h delivered.`,
      };
    });
    ctx.route('GET', '/api/v1/b8/reports/timesheet.csv', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const { ym, rows } = get(r);
      const body = csvRows([
        ['trainer', 'classes', 'delivered_hours', 'planned_hours', 'difference_hours'],
        ...rows.map(x => [x.trainer, x.classes, x.actualHours, x.plannedHours, x.diffHours]),
      ]);
      const sha = crypto.createHash('sha256').update(body).digest('hex');
      ctx.kit.audit(
        'report.exported',
        { report: 'timesheet8.csv', month: ym, sha256: sha },
        { actorId: r.user.id, actorRole: r.user.role },
      );
      return {
        __raw: {
          body,
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': `attachment; filename="timesheet-${ym}.csv"`,
            'x-content-sha256': sha,
          },
        },
      };
    });
  },
});
