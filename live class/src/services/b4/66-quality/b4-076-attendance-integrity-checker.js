// B4-076: rule checks on attendance records that cannot all be true (time attended exceeds the class, absent with time, present with none).
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'attendance-integrity-checker',
  code: 'B4-076',
  group: 'quality',
  order: 312,
  who: ['admin'],
  name: 'Attendance integrity checker: impossible or contradictory records',
  summary:
    'Flags records where: attended time exceeds the class length by more than 5 minutes, first admission is over 2 hours before planned start, the status is absent but time attended is over 5 minutes, the status is present with no time attended, or last departure is before first admission. Each finding gives the record and the rule.',
  actions: [
    get(
      'Check',
      '/api/v1/b4/quality/attendance-integrity',
      tbl('findings', 'klass|Class', 'student|Student', 'status|Status', 'rule|Rule'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b4/quality/attendance-integrity', { need: 'admin' }, r => {
      const f = [];
      let n = 0;
      for (const s of ctx.kit.endedSessions()) {
        const dur = (s.actualEnd || s.plannedEnd) - (s.actualStart || s.plannedStart);
        for (const a of ctx.kit.attendanceOf(s.id)) {
          n++;
          const c = a.computed || {};
          const st = ctx.kit.statusOf(a);
          const add = rule =>
            f.push({ klass: ctx.kit.cls(s)?.title, student: ctx.kit.userName(a.userId), status: st, rule });
          if (c.attendedMs > dur + 300000) add('attended time exceeds class length');
          if (c.firstAdmittedAt && c.firstAdmittedAt < s.plannedStart - 7200000)
            add('first admission over 2 h before planned start');
          if (st === 'absent' && c.attendedMs > 300000) add('absent but attended over 5 minutes');
          if (['present', 'late'].includes(st) && !c.attendedMs && a.state === 'final')
            add('present/late with no time attended');
          if (c.firstAdmittedAt && c.lastDepartedAt && c.lastDepartedAt < c.firstAdmittedAt)
            add('last departure before first admission');
        }
      }
      return { checked: n, findings: f.slice(0, 300), total: f.length };
    });
  },
});
