// B7-061: what would last class’s attendance statuses have been with a different grace time or presence threshold? Nothing is changed.
import { svc, get, tbl, F } from '../../../lib/b7.js';
const derive = (s, c, grace, minPresence) => {
  const g = grace * 60000;
  const start = s.actualStart || s.plannedStart,
    end = s.actualEnd || s.plannedEnd;
  const dur = Math.max(1, end - start);
  if (!c.attendedMs) return 'absent';
  if (c.technicalGapMs > 5 * 60000 || c.multiDevice > 2) return 'pending_review';
  const eff = c.attendedMs + c.technicalGapMs;
  if (c.firstAdmittedAt > start + g) return 'late';
  if (c.lastDepartedAt && c.lastDepartedAt < end - g * 2) return 'left_early';
  return eff >= dur * minPresence ? 'present' : 'left_early';
};
export default svc({
  id: 'grace-period-what-if',
  code: 'B7-061',
  group: 'analytics7',
  order: 900,
  scope: 'session',
  who: ['teaching'],
  name: 'Attendance rule what-if: statuses recomputed with a different grace time or presence share, nothing changed',
  summary:
    'Re-runs the status rule on the stored presence measurements of an ended class with the grace minutes and minimum presence share you enter (current rule: class grace, 75%). Shows how many students would move between present, late, left early and pending, and who. Read-only.',
  actions: [
    get(
      'Try a rule',
      '/api/v1/sessions/:sid/b7/grace-what-if',
      {
        type: 'table',
        rows: 'moves',
        cols: [
          { key: 'name', label: 'Student' },
          { key: 'from', label: 'Now' },
          { key: 'to', label: 'With new rule' },
        ],
        note: 'summary',
      },
      {
        auto: true,
        who: ['teaching'],
        fields: [F.num('graceMin', 'Grace (minutes)', 10), F.num('minPresencePct', 'Minimum presence %', 75)],
      },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b7/grace-what-if', { need: 'teaching' }, r => {
      const grace = Math.max(
          0,
          Math.min(
            60,
            Number.isFinite(+r.query.graceMin) && r.query.graceMin !== undefined ? +r.query.graceMin : 5,
          ),
        ),
        mp = Math.max(10, Math.min(100, +r.query.minPresencePct || 75)) / 100;
      const rows = ctx.db.t('attendance').where(a => a.sessionId === r.session.id && a.computed);
      const counts = { same: 0, changed: 0 };
      const moves = [];
      for (const a of rows) {
        const cur = derive(r.session, a.computed, r.cls.policy.graceMin ?? 5, 0.75),
          now = derive(r.session, a.computed, grace, mp);
        if (cur === now) counts.same++;
        else {
          counts.changed++;
          moves.push({ name: ctx.kit.userName(a.userId), from: cur, to: now });
        }
      }
      return {
        moves,
        ...counts,
        summary: `${counts.changed} of ${rows.length} students would change status; ${counts.same} stay the same.`,
      };
    });
  },
});
