// B8-004: a lead trainer's consecutive classes closer together than the minimum rest (11 h across days, 15 min within a day) are reported.
import { watched, sessionsIn, lp, nowOf, clamp, mine } from '../../../lib/b8.js';
export default watched({
  id: 'trainer-rest-gap-checker',
  code: 'B8-004',
  group: 'sched8',
  order: 1004,
  alert: 'timetable.rest_gap',
  path: '/api/v1/b8/sched/rest-gaps',
  name: 'Trainer rest-gap checker: back-to-back classes with too little rest',
  summary:
    'For each lead trainer, orders upcoming classes and compares end-to-next-start. Same day: gap under the minimum break; different days: gap under the overnight rest (default 11 h).',
  fields: [
    { name: 'minBreakMin', label: 'Min break same day (min)', type: 'number', default: 15, optional: true },
    { name: 'minRestHours', label: 'Min overnight rest (h)', type: 'number', default: 11, optional: true },
    { name: 'days', label: 'Days ahead', type: 'number', default: 30, optional: true },
  ],
  cols: [
    { key: 'trainer', label: 'Trainer' },
    { key: 'first', label: 'Class ends', fmt: 'time' },
    { key: 'next', label: 'Next starts', fmt: 'time' },
    { key: 'gapMin', label: 'Gap (min)' },
    { key: 'kind', label: 'Rule' },
  ],
  run(ctx, r) {
    const now = nowOf(r),
      br = clamp(r.query.minBreakMin, 15, 0, 240),
      rest = clamp(r.query.minRestHours, 11, 1, 24) * 60,
      days = clamp(r.query.days, 30, 1, 365);
    const by = new Map();
    for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
      const l = ctx.kit.leadIdOf(s);
      (by.get(l) || by.set(l, []).get(l)).push(s);
    }
    const rows = [];
    for (const [l, list] of by)
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1],
          b = list[i];
        if (!(mine(ctx, r, a) || mine(ctx, r, b))) continue;
        const gap = Math.round((b.plannedStart - a.plannedEnd) / 60000);
        const same = lp(a.plannedEnd - 1).key === lp(b.plannedStart).key;
        if (gap < 0) continue;
        if (same ? gap < br : gap < rest)
          rows.push({
            trainer: ctx.kit.userName(l),
            first: a.plannedEnd,
            next: b.plannedStart,
            gapMin: gap,
            kind: same ? 'same-day break' : 'overnight rest',
          });
      }
    return { rows, summary: `${rows.length} short gap(s).` };
  },
});
