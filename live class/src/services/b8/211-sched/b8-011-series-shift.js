// B8-011: shift all future sessions of one class by ±N minutes: dry-run with per-session clashes, then apply.
import { multi, sget, act, nowOf, moveSession, clashesOf, clamp } from '../../../lib/b8.js';
const plan = (ctx, r, b) => {
  const c = ctx.db.t('classes').get(String(b.classId || ''));
  if (!c) throw new ctx.HttpError(404, 'class_not_found');
  if (r.user.role !== 'admin' && c.leadId !== r.user.id) throw new ctx.HttpError(403, 'not_your_class');
  const sh = Math.round(Number(b.shiftMin));
  if (!Number.isFinite(sh) || !sh || Math.abs(sh) > 720)
    throw new ctx.HttpError(400, 'shiftMin_must_be_1_to_720_either_sign');
  const now = Date.now();
  const list = ctx.db
    .t('sessions')
    .where(
      s => s.classId === c.id && ['scheduled', 'open', 'draft'].includes(s.status) && s.plannedStart > now,
    )
    .sort((a, b2) => a.plannedStart - b2.plannedStart);
  return {
    c,
    sh,
    items: list.map(s => ({
      s,
      start: s.plannedStart + sh * 60000,
      end: s.plannedEnd + sh * 60000,
      clashes: clashesOf(ctx, s, s.plannedStart + sh * 60000, s.plannedEnd + sh * 60000).length,
    })),
  };
};
export default multi({
  id: 'series-shift',
  code: 'B8-011',
  group: 'sched8',
  order: 1011,
  name: 'Series shift: move every future session of a class by N minutes, with a clash preview first',
  summary:
    'Preview lists each future session with its new time and the number of clashes. Apply refuses when any session would clash unless "force" is set, moves sessions through the normal reschedule path (history, audit, roster told once per session) and does nothing twice for the same shift.',
  actions: [
    act(
      'preview',
      'Preview shift',
      'GET',
      '/api/v1/b8/sched/series-shift/preview',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'from', label: 'Now', fmt: 'time' },
          { key: 'to', label: 'After', fmt: 'time' },
          { key: 'clashes', label: 'Clashes' },
        ],
        note: 'summary',
      },
      {
        fields: [
          { name: 'classId', label: 'Class id', type: 'text' },
          { name: 'shiftMin', label: 'Shift (minutes, ± )', type: 'number' },
        ],
      },
    ),
    act(
      'apply',
      'Apply shift',
      'POST',
      '/api/v1/b8/sched/series-shift/apply',
      { type: 'kv', path: 'result' },
      {
        fields: [
          { name: 'classId', label: 'Class id', type: 'text' },
          { name: 'shiftMin', label: 'Shift (minutes)', type: 'number' },
          { name: 'force', label: 'Apply despite clashes', type: 'checkbox', default: false, optional: true },
        ],
        confirm: 'Move all future sessions?',
      },
    ),
  ],
  routes(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b8/sched/series-shift/preview',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const p = plan(ctx, r, r.query);
        return {
          rows: p.items.map(x => ({ from: x.s.plannedStart, to: x.start, clashes: x.clashes })),
          summary: `${p.items.length} session(s); ${p.items.filter(x => x.clashes).length} with clashes.`,
        };
      },
    );
    ctx.route(
      'POST',
      '/api/v1/b8/sched/series-shift/apply',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const p = plan(ctx, r, r.body || {});
        const bad = p.items.filter(x => x.clashes);
        if (bad.length && !r.body.force)
          throw new ctx.HttpError(409, 'clashes_found', { sessions: bad.length });
        let moved = 0,
          skipped = 0;
        for (const x of p.items) {
          try {
            moveSession(ctx, r, x.s, x.start, x.end, `Series shifted ${p.sh} min (B8-011)`);
            moved++;
          } catch {
            skipped++;
          }
        }
        ctx.log.audit(r, 'b8.series_shift', { classId: p.c.id, shiftMin: p.sh, moved, skipped });
        return { result: { moved, skipped } };
      },
    );
  },
});
