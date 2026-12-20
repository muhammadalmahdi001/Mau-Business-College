// B4-012: one student's class-by-class record with computed risk markers (lateness, silence, absence).
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'learner-timeline',
  code: 'B4-012',
  group: 'learners',
  order: 221,
  who: ['trainer', 'admin', 'student'],
  name: 'Learner timeline: per-class status, lateness, interactions and quiz with risk markers',
  summary:
    'Chronological list for one student: attendance status, minutes late, interactions, that class’s quiz percentage, and markers (absent, late over 10 min, attended silently, quiz under 50%). Students see only their own timeline; staff must name a student of a cohort they teach.',
  actions: [
    get(
      'Timeline',
      '/api/v1/b4/learners/timeline',
      tbl(
        'rows',
        'at|When|time',
        'title|Class',
        'status|Status',
        'lateMin|Late (min)',
        'interactions|Interactions',
        'quizPct|Quiz %|pct',
        'markers|Markers',
      ),
      {
        fields: [
          F.cohort({}),
          { name: 'studentId', label: 'Student (staff only)', ref: 'students', optional: true },
        ],
      },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route(
      'GET',
      '/api/v1/b4/learners/timeline',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40', studentId: 'str:1..64?' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const uid = only ? only[0] : b.studentId;
        ctx.kit.need(!!uid, 400, 'studentId_required');
        ctx.kit.need(only || D.students(b.cohortId).includes(uid), 404, 'student_not_in_cohort');
        const rows = [];
        for (const s of D.endedOf(b.cohortId)) {
          const a = ctx.kit.attendanceOf(s.id).find(x => x.userId === uid);
          const st = a ? ctx.kit.statusOf(a) : 'absent';
          const late = a ? ctx.kit.lateMin(s, a) : null;
          const I = D.interactions(s.id).get(uid) || 0;
          const qz = D.quizPct([s.id]).get(uid);
          const m = [];
          if (st === 'absent') m.push('absent');
          if (late !== null && late > 10) m.push('late>10');
          if (D.attended(st) && !I) m.push('silent');
          if (qz && qz.pct < 50) m.push('quiz<50');
          rows.push({
            at: D.sessionStart(s),
            title: ctx.kit.cls(s).title,
            status: st,
            lateMin: late,
            interactions: I,
            quizPct: qz ? qz.pct : null,
            markers: m.join(', ') || '—',
          });
        }
        if (!only)
          ctx.kit.audit(
            'learner_timeline.viewed',
            { studentId: uid },
            { actorId: r.user.id, actorRole: r.user.role },
          );
        return { student: ctx.kit.userName(uid), rows };
      },
    );
  },
});
