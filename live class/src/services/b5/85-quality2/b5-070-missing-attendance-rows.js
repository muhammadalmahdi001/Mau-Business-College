// B5-070: ended classes where students were admitted into the room but have no attendance record at all.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'missing-attendance-rows',
  code: 'B5-070',
  group: 'quality2',
  order: 401,
  who: ['admin'],
  name: 'Missing attendance rows: admitted students with no record',
  summary:
    'For every ended class: students with a membership that has a join time, compared with the attendance records. Any admitted student without a record means the attendance engine missed them and the class needs recomputing.',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/quality/missing-attendance',
      tbl(
        'rows',
        'title|Class',
        'at|Date|time',
        'joined|Joined students',
        'withRecord|With record',
        'missing|Missing',
        'names|Who',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/quality/missing-attendance', { need: 'admin' }, r => {
      const rows = [];
      for (const s of ctx.kit.endedSessions({})) {
        const joined = new Set(
          ctx.kit.membersOf(s.id, m => m.role === 'student' && m.joinedAt).map(m => m.userId),
        );
        const have = new Set(ctx.kit.attendanceOf(s.id).map(a => a.userId));
        const miss = [...joined].filter(u => !have.has(u));
        if (miss.length)
          rows.push({
            title: ctx.kit.cls(s).title,
            at: s.actualStart || s.plannedStart,
            joined: joined.size,
            withRecord: joined.size - miss.length,
            missing: miss.length,
            names: miss.slice(0, 6).map(ctx.kit.userName).join(', '),
          });
      }
      return { rows, classesAffected: rows.length };
    });
  },
});
