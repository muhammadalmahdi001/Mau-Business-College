// B8-005: upcoming classes on a public holiday get a proposed replacement slot (same time, nearest free day); an admin can apply one proposal.
import {
  multi,
  sessionsIn,
  lp,
  nowOf,
  clamp,
  mine,
  sget,
  act,
  moveSession,
  clashesOf,
} from '../../../lib/b8.js';
const propose = (ctx, s, now, span) => {
  const dur = s.plannedEnd - s.plannedStart;
  for (let d = 1; d <= span; d++)
    for (const sign of [1, -1]) {
      const st = s.plannedStart + sign * d * 86400000;
      if (st < now) continue;
      const p = lp(st);
      if (p.wd === 0 || ctx.b3.holidays.isHoliday(p.key)) continue;
      if (!clashesOf(ctx, s, st, st + dur).length) return { start: st, end: st + dur };
    }
  return null;
};
const scan = (ctx, r) => {
  const now = nowOf(r),
    days = clamp(r.query.days, 60, 1, 365),
    span = clamp(r.query.searchDays, 7, 1, 21);
  const rows = [];
  for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
    const p = lp(s.plannedStart),
      h = ctx.b3.holidays.isHoliday(p.key);
    if (!h || !mine(ctx, r, s)) continue;
    const c = ctx.kit.cls(s),
      pr = propose(ctx, s, now, span);
    rows.push({
      sessionId: s.id,
      title: c.title,
      cohortId: c.cohortId,
      holiday: typeof h === 'string' ? h : h.name || 'holiday',
      start: s.plannedStart,
      proposedStart: pr?.start || null,
      proposedEnd: pr?.end || null,
    });
  }
  return {
    rows,
    summary: `${rows.length} class(es) on a public holiday; ${rows.filter(x => x.proposedStart).length} with a free slot.`,
  };
};
export default multi({
  id: 'holiday-shift-proposer',
  code: 'B8-005',
  group: 'sched8',
  order: 1005,
  name: 'Holiday shift proposer: classes on public holidays with the nearest free same-time slot',
  summary:
    'Finds upcoming classes that fall on a public holiday (the holiday calendar service) and proposes the nearest free day at the same clock time (no clash for trainer, cohort or room; Sundays and holidays skipped). An admin can apply one proposal; the roster is notified by the normal reschedule path.',
  actions: [
    sget(
      'Find proposals',
      '/api/v1/b8/sched/holiday-shifts',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'title', label: 'Class' },
          { key: 'holiday', label: 'Holiday' },
          { key: 'start', label: 'Now', fmt: 'time' },
          { key: 'proposedStart', label: 'Proposed', fmt: 'time' },
        ],
        note: 'summary',
      },
      { auto: true },
    ),
    act(
      'apply',
      'Apply a proposal',
      'POST',
      '/api/v1/b8/sched/holiday-shifts/apply',
      { type: 'kv', path: 'session' },
      {
        who: ['admin'],
        fields: [{ name: 'sessionId', label: 'Session id', type: 'text' }],
        confirm: 'Move this class to the proposed slot?',
      },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b8/sched/holiday-shifts', { need: 'any', roles: ['trainer', 'admin'] }, r =>
      scan(ctx, r),
    );
    ctx.route('POST', '/api/v1/b8/sched/holiday-shifts/apply', { need: 'admin' }, r => {
      const s = ctx.db.t('sessions').get(String(r.body?.sessionId || ''));
      if (!s) throw new ctx.HttpError(404, 'session_not_found');
      const h = ctx.b3.holidays.isHoliday(lp(s.plannedStart).key);
      if (!h) throw new ctx.HttpError(409, 'not_on_a_holiday');
      const pr = propose(ctx, s, Date.now(), 7);
      if (!pr) throw new ctx.HttpError(409, 'no_free_slot');
      const n = moveSession(ctx, r, s, pr.start, pr.end, 'Moved off public holiday (B8-005)');
      return { session: { id: n.id, plannedStart: n.plannedStart, plannedEnd: n.plannedEnd } };
    });
  },
});
