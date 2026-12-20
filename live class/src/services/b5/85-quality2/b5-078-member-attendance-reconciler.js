// B5-078: students who were admitted and stayed, yet whose attendance status is "absent" — so the status can be reviewed before it reaches grades.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'member-attendance-reconciler',
  code: 'B5-078',
  group: 'quality2',
  order: 409,
  who: ['admin'],
  name: 'Member vs attendance reconciler: present in the room, recorded absent',
  summary:
    'Finds ended classes where a student has a join time and at least N minutes of recorded attended time (default 10) but the effective status is “absent”. Possible causes: a minimum-duration rule, an unreviewed correction or an engine fault — each is shown with the minutes.',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/quality/member-attendance',
      tbl(
        'rows',
        'title|Class',
        'name|Student',
        'minutes|Attended min',
        'status|Status',
        'state|Record state',
      ),
      { fields: [F.num('min', 'Min minutes', 10)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/quality/member-attendance', { need: 'admin' }, r => {
      const min = Math.max(1, Number(r.query.min) || 10);
      const rows = [];
      for (const s of ctx.kit.endedSessions({}))
        for (const a of ctx.kit.attendanceOf(s.id)) {
          const m = (a.computed?.attendedMs || 0) / 60000;
          if (m >= min && ctx.kit.statusOf(a) === 'absent')
            rows.push({
              title: ctx.kit.cls(s).title,
              name: ctx.kit.userName(a.userId),
              minutes: Math.round(m),
              status: ctx.kit.statusOf(a),
              state: a.state,
            });
        }
      return { min, rows: rows.sort((a, b) => b.minutes - a.minutes).slice(0, 300), count: rows.length };
    });
  },
});
