// B8-009: upcoming sessions with no active lead, or whose cohort has no members.
import { watched, sessionsIn, nowOf, clamp, mine } from '../../../lib/b8.js';
export default watched({
  id: 'orphan-class-finder',
  code: 'B8-009',
  group: 'sched8',
  order: 1009,
  alert: 'timetable.orphan_class',
  path: '/api/v1/b8/sched/orphans',
  name: 'Orphan class finder: upcoming classes nobody can run or attend',
  summary:
    'Lists upcoming sessions whose lead (or substitute) is missing or inactive, or whose cohort has no enrolled members in the portal.',
  fields: [{ name: 'days', label: 'Days ahead', type: 'number', default: 30, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'cohortId', label: 'Cohort' },
    { key: 'start', label: 'Starts', fmt: 'time' },
    { key: 'reason', label: 'Reason' },
  ],
  run(ctx, r) {
    const now = nowOf(r),
      days = clamp(r.query.days, 30, 1, 365);
    const rows = [];
    for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
      if (!mine(ctx, r, s)) continue;
      const c = ctx.kit.cls(s),
        lead = ctx.kit.user(ctx.kit.leadIdOf(s));
      const why = [];
      if (!lead) why.push('no lead');
      else if (lead.active === false) why.push('lead inactive');
      if (!ctx.portal.cohortMembers(c.cohortId).length) why.push('cohort has no members');
      if (why.length)
        rows.push({ title: c.title, cohortId: c.cohortId, start: s.plannedStart, reason: why.join(', ') });
    }
    return { rows, summary: `${rows.length} orphan session(s).` };
  },
});
