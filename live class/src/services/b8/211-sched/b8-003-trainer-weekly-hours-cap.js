// B8-003: planned teaching hours per trainer per ISO week against a cap (default 25 h) with optional per-trainer caps.
import { watched, sessionsIn, isoWeek, nowOf, clamp, hrs, mine } from '../../../lib/b8.js';
export default watched({
  id: 'trainer-weekly-hours-cap',
  code: 'B8-003',
  group: 'sched8',
  order: 1003,
  alert: 'timetable.trainer_overload',
  path: '/api/v1/b8/sched/trainer-weekly-hours',
  name: 'Trainer weekly hours cap: planned teaching hours above the weekly cap',
  summary:
    'Sums planned class hours per lead trainer per ISO week (substitutes count for the substitute). Lists weeks above the cap. Optional caps per trainer as JSON, e.g. {"TR001":18}.',
  fields: [
    { name: 'cap', label: 'Weekly cap (hours)', type: 'number', default: 25, optional: true },
    { name: 'caps', label: 'Per-trainer caps JSON', type: 'text', optional: true },
    { name: 'days', label: 'Days ahead', type: 'number', default: 60, optional: true },
  ],
  cols: [
    { key: 'trainer', label: 'Trainer' },
    { key: 'week', label: 'ISO week' },
    { key: 'hours', label: 'Planned hours' },
    { key: 'cap', label: 'Cap' },
  ],
  run(ctx, r) {
    const now = nowOf(r),
      cap = clamp(r.query.cap, 25, 1, 80),
      days = clamp(r.query.days, 60, 1, 365);
    let caps = {};
    try {
      caps = r.query.caps ? JSON.parse(r.query.caps) : {};
    } catch {
      throw new ctx.HttpError(400, 'bad_caps_json');
    }
    const m = new Map();
    for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
      if (!mine(ctx, r, s)) continue;
      const lead = ctx.kit.leadIdOf(s);
      const k = lead + '|' + isoWeek(s.plannedStart);
      m.set(k, (m.get(k) || 0) + s.plannedEnd - s.plannedStart);
    }
    const rows = [];
    for (const [k, ms] of m) {
      const [uid, week] = k.split('|');
      const u = ctx.kit.user(uid);
      const c = Number.isFinite(+caps[u?.externalId]) ? +caps[u.externalId] : cap;
      if (ms / 3600000 > c) rows.push({ trainer: ctx.kit.userName(uid), week, hours: hrs(ms), cap: c });
    }
    rows.sort((a, b) => b.hours - a.hours);
    return { rows, summary: `${rows.length} trainer-week(s) above cap.` };
  },
});
