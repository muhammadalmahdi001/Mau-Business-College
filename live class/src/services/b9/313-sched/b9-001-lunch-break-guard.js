// B9-001: a cohort whose classes on one day cover the whole lunch window (default 12:30–13:30) has no break; the day is flagged with the covering classes.
import { watched, sessionsIn, mine, nowOf, clamp, lp } from '../../../lib/b9.js';
const mins = s => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
  return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
};
export default watched({
  id: 'lunch-break-guard',
  code: 'B9-001',
  group: 'sched9',
  order: 2001,
  alert: 'timetable.no_lunch',
  path: '/api/v1/b9/sched/lunch-break',
  name: 'Lunch-break guard: cohort days where classes cover the whole lunch window',
  summary:
    'For each cohort and day the planned classes are merged into blocks. If one block covers the entire lunch window (default 12:30–13:30, Nairobi time) the cohort has no break that day and the classes involved are listed. The window can be changed per run.',
  fields: [
    { name: 'days', label: 'Days ahead', type: 'number', default: 30, optional: true },
    { name: 'lunchFrom', label: 'Window start (HH:MM)', type: 'text', default: '12:30', optional: true },
    { name: 'lunchTo', label: 'Window end (HH:MM)', type: 'text', default: '13:30', optional: true },
  ],
  cols: [
    { key: 'cohortId', label: 'Cohort' },
    { key: 'day', label: 'Day' },
    { key: 'classes', label: 'Classes covering lunch' },
    { key: 'blockMin', label: 'Block (min)' },
  ],
  run(ctx, r) {
    const a = mins(r.query.lunchFrom || '12:30'),
      b = mins(r.query.lunchTo || '13:30');
    if (a === null || b === null || b <= a) throw new ctx.HttpError(400, 'bad_window');
    const now = nowOf(r),
      days = clamp(r.query.days, 30, 1, 365);
    const by = new Map();
    for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
      const c = ctx.kit.cls(s);
      if (!mine(ctx, r, s)) continue;
      const k = c.cohortId + '|' + lp(s.plannedStart).key;
      (by.get(k) || by.set(k, []).get(k)).push(s);
    }
    const rows = [];
    for (const [k, list] of by) {
      list.sort((x, y) => x.plannedStart - y.plannedStart);
      const blocks = [];
      for (const s of list) {
        const st = lp(s.plannedStart).min,
          en = st + Math.round((s.plannedEnd - s.plannedStart) / 60000);
        const l = blocks[blocks.length - 1];
        if (l && st <= l.en) {
          l.en = Math.max(l.en, en);
          l.t.push(ctx.kit.cls(s).title);
        } else blocks.push({ st, en, t: [ctx.kit.cls(s).title] });
      }
      const hit = blocks.find(x => x.st <= a && x.en >= b);
      if (hit)
        rows.push({
          cohortId: k.split('|')[0],
          day: k.split('|')[1],
          classes: hit.t.join(', '),
          blockMin: hit.en - hit.st,
        });
    }
    rows.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
    return { rows, summary: `${rows.length} cohort-day(s) with no lunch break.` };
  },
});
