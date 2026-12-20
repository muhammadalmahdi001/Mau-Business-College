// B9-053: which roles receive each notification type — a type meant for staff reaching students (or the reverse) is a routing bug.
import { rpt, pctOf, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'audience-role-mix',
  code: 'B9-053',
  group: 'comms9',
  order: 2053,
  who: ['admin'],
  path: '/api/v1/b9/comms/audience-mix',
  name: 'Audience role mix: who actually receives each type of notification',
  summary:
    'For every notification type the share received by students, trainers and admins over the window. Types whose name starts with “smart.” or “ops.” are expected to reach staff only; any student share there is marked as a routing leak.',
  fields: [{ name: 'days', label: 'Days', type: 'number', default: 30, optional: true }],
  cols: [
    { key: 'type', label: 'Type' },
    { key: 'total', label: 'Total' },
    { key: 'studentPct', label: 'Students (%)' },
    { key: 'trainerPct', label: 'Trainers (%)' },
    { key: 'adminPct', label: 'Admins (%)' },
    { key: 'flag', label: 'Flag' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.days, 30, 1, 365) * 86400000;
    const m = new Map();
    for (const n of ctx.db.t('notifications').where(n => n.createdAt >= since)) {
      const role = ctx.db.t('users').get(n.userId)?.role || 'other';
      const o = m.get(n.type) || m.set(n.type, { t: 0 }).get(n.type);
      o.t++;
      o[role] = (o[role] || 0) + 1;
    }
    const rows = [...m]
      .map(([t, o]) => ({
        type: t,
        total: o.t,
        studentPct: pctOf(o.student || 0, o.t),
        trainerPct: pctOf(o.trainer || 0, o.t),
        adminPct: pctOf(o.admin || 0, o.t),
        flag: /^(smart|ops|secure)\./.test(t) && o.student ? 'staff type reaches students' : '',
      }))
      .sort((a, b) => b.total - a.total);
    return { rows, summary: `${rows.filter(x => x.flag).length} routing leak(s) in ${rows.length} type(s).` };
  },
});
