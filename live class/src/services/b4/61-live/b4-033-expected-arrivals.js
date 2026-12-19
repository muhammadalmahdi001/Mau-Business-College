// B4-033: estimates which enrolled students who are not in the room yet are likely to arrive, from their own recent record.
import { svc, get, tbl, lib } from '../../../lib/b4.js';
export default svc({
  id: 'expected-arrivals',
  code: 'B4-033',
  group: 'live',
  order: 243,
  scope: 'session',
  who: ['staff'],
  name: 'Expected arrivals: likelihood that absent-so-far students still join',
  summary:
    'For each enrolled student not yet admitted: share of their last 8 counted classes that they attended, discounted when they have not appeared after the grace period (×0.7 after 10 minutes, ×0.4 after 20, ×0.15 after 30). Simple frequency estimate, not a prediction model.',
  actions: [
    get(
      'Who is still coming?',
      '/api/v1/sessions/:sid/b4/expected-arrivals',
      tbl(
        'students',
        'name|Student',
        'recentRatePct|Last classes attended|pct',
        'likelihoodPct|Likely to join|pct',
        'verdict|Verdict',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/sessions/:sid/b4/expected-arrivals', { need: 'staff' }, r => {
      const s = r.session;
      const into = Math.max(0, (Date.now() - (s.actualStart || s.plannedStart)) / 60000);
      const disc = into >= 30 ? 0.15 : into >= 20 ? 0.4 : into >= 10 ? 0.7 : 1;
      const here = new Set(
        ctx.kit
          .membersOf(s.id, m => ['active', 'disconnected', 'left'].includes(m.state) && m.role === 'student')
          .map(m => m.userId),
      );
      const M = ctx.kit.matrix({ cohortId: r.cls.cohortId });
      const prior = M.sessions.filter(x => x.id !== s.id && D.sessionStart(x) < D.sessionStart(s));
      const rows = [];
      for (const u of D.students(r.cls.cohortId)) {
        if (here.has(u)) continue;
        const st = prior
          .map(x => M.status(x.id, u))
          .filter(v => D.counted(v))
          .slice(-8);
        const rate = st.length ? st.filter(D.attended).length / st.length : 0.5;
        const p = rate * disc;
        rows.push({
          name: ctx.kit.userName(u),
          recentRatePct: stats.round(100 * rate, 0),
          likelihoodPct: stats.round(100 * p, 0),
          verdict: p >= 0.5 ? 'likely' : p >= 0.2 ? 'possible' : 'unlikely',
        });
      }
      return {
        minutesIn: Math.round(into),
        students: rows.sort((a, c) => c.likelihoodPct - a.likelihoodPct),
      };
    });
  },
});
