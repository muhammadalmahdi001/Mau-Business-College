// B3-035: finds upcoming classes of different cohorts that overlap in time while sharing enrolled students (the demo portal has two overlapping cohorts), with the shared head-count.
export default {
  id: 'student-clash-detector',
  order: 124,
  group: 'scheduling',
  codes: {
    'B3-035': ['B', 'Student clash detector: overlapping classes of different cohorts that share students'],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Student clash detector',
    summary:
      'Pairs of non-cancelled upcoming classes that overlap in time and whose cohorts share enrolled students. Reports counts, never student names.',
    actions: [
      {
        id: 'run',
        label: 'Find clashes',
        method: 'GET',
        path: '/api/v1/b3/sched/student-clashes',
        fields: [{ name: 'days', label: 'Days ahead', type: 'number', default: 30 }],
        auto: true,
        render: {
          type: 'table',
          rows: 'clashes',
          cols: [
            { key: 'a', label: 'Class A' },
            { key: 'b', label: 'Class B' },
            { key: 'overlapMin', label: 'Overlap (min)' },
            { key: 'shared', label: 'Shared students' },
            { key: 'start', label: 'Overlap starts', fmt: 'time' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/b3/sched/student-clashes', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { days: 'int:1..180?' });
      const t0 = Date.now(),
        t1 = t0 + (b.days || 30) * 86400000;
      const ss = ctx.kit
        .sessionsWhere(
          s =>
            !['cancelled', 'archived', 'ended'].includes(s.status) &&
            s.plannedEnd > t0 &&
            s.plannedStart < t1,
        )
        .sort((a, c) => a.plannedStart - c.plannedStart);
      const out = [];
      const mine = s => r.user.role === 'admin' || ctx.kit.staffIdsOf(s).includes(r.user.id);
      for (let i = 0; i < ss.length; i++)
        for (let j = i + 1; j < ss.length && ss[j].plannedStart < ss[i].plannedEnd; j++) {
          const A = ss[i],
            B = ss[j],
            ca = ctx.kit.cls(A),
            cb = ctx.kit.cls(B);
          if (ca.cohortId === cb.cohortId || !(mine(A) || mine(B))) continue;
          const m = new Set(ctx.portal.cohortMembers(ca.cohortId));
          const shared = ctx.portal.cohortMembers(cb.cohortId).filter(x => m.has(x)).length;
          if (!shared) continue;
          const s = Math.max(A.plannedStart, B.plannedStart),
            e = Math.min(A.plannedEnd, B.plannedEnd);
          out.push({
            a: `${ca.title} (${ca.cohortId})`,
            b: `${cb.title} (${cb.cohortId})`,
            shared,
            overlapMin: Math.round((e - s) / 60000),
            start: s,
          });
        }
      return { clashes: out };
    });
  },
};
