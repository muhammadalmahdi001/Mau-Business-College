// B8-027: cohort members with no attendance row in an ended class, and attendance rows for people who are not in the cohort.
import { rpt } from '../../../lib/b8.js';
export default rpt({
  id: 'roll-reconciler',
  code: 'B8-027',
  group: 'attend8',
  order: 1113,
  path: '/api/v1/b8/attend/roll-reconcile',
  name: 'Roll reconciler: students missing from, or extra in, a class’s attendance records',
  summary:
    'For each ended class of the cohort compares the portal roster (enrolled students) with the attendance rows. “Missing” = enrolled but no row; “extra” = a row for somebody who is neither enrolled nor a recorded member of the class.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'last', label: 'Last N classes', type: 'number', default: 10, optional: true },
  ],
  cols: [
    { key: 'date', label: 'Class', fmt: 'time' },
    { key: 'missing', label: 'Missing rows' },
    { key: 'extra', label: 'Extra rows' },
    { key: 'missingNames', label: 'Missing students' },
  ],
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    ctx.kit.needCohort(r, cid);
    const enrolled = new Set(ctx.kit.cohortUserIds(cid).filter(u => ctx.kit.user(u)?.role === 'student'));
    const last = Math.max(1, Math.min(60, Number(r.query.last) || 10));
    const rows = [];
    for (const s of ctx.kit.endedSessions({ cohortId: cid }).slice(-last)) {
      const have = new Set(ctx.kit.attendanceOf(s.id).map(a => a.userId));
      const members = new Set(ctx.kit.membersOf(s.id).map(m => m.userId));
      const missing = [...enrolled].filter(u => !have.has(u));
      const extra = [...have].filter(u => !enrolled.has(u) && !members.has(u));
      if (missing.length || extra.length)
        rows.push({
          date: s.actualStart || s.plannedStart,
          missing: missing.length,
          extra: extra.length,
          missingNames: missing
            .slice(0, 8)
            .map(u => ctx.kit.userName(u))
            .join(', '),
        });
    }
    return { rows, summary: `${rows.length} class(es) with roll differences.` };
  },
});
