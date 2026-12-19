// B5-049: compares the minutes in each upcoming class's agenda with the minutes the class actually lasts, flagging over-full and thin plans.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'agenda-time-budget',
  code: 'B5-049',
  group: 'trainer',
  order: 361,
  who: ['trainer', 'admin'],
  name: 'Agenda time budget: planned agenda minutes vs class length',
  summary:
    'For your classes in the next N days: sum of agenda minutes ÷ planned length. Over 100% will overrun; under 60% leaves unplanned time; no agenda is flagged too. Fixes the problem before the class rather than after the overrun.',
  actions: [
    get(
      'Budget',
      '/api/v1/b5/trainer/agenda-budget',
      tbl(
        'rows',
        'title|Class',
        'startsAt|Starts|time',
        'plannedMin|Class min',
        'agendaMin|Agenda min',
        'fitPct|Fit %',
        'verdict|Verdict',
      ),
      { fields: [F.num('days', 'Next N days', 14)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/trainer/agenda-budget', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const days = Math.max(1, Math.min(90, Number(r.query.days) || 14));
      const now = Date.now();
      const rows = ctx.kit
        .sessionsWhere(
          s =>
            ['draft', 'scheduled'].includes(s.status) &&
            s.plannedStart > now &&
            s.plannedStart < now + days * 86400000 &&
            (r.user.role === 'admin' || ctx.kit.staffIdsOf(s).includes(r.user.id)),
        )
        .sort((a, b) => a.plannedStart - b.plannedStart)
        .map(s => {
          const items = ctx.db.t('sstate').get(s.id + ':agenda')?.v?.items || [];
          const a = items.reduce((x, i) => x + (+i.minutes || 0), 0),
            p = Math.round((s.plannedEnd - s.plannedStart) / 60000),
            fit = p ? Math.round((1000 * a) / p) / 10 : null;
          return {
            title: ctx.kit.cls(s).title,
            startsAt: s.plannedStart,
            plannedMin: p,
            agendaMin: a,
            fitPct: fit,
            verdict: !items.length
              ? 'no agenda'
              : fit > 100
                ? 'over-full: will overrun'
                : fit < 60
                  ? 'thin: unplanned time'
                  : 'good',
          };
        });
      return { rows, problems: rows.filter(x => x.verdict !== 'good').length };
    });
  },
});
