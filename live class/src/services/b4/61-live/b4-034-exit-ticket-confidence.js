// B4-034: end-of-class confidence ticket: each student rates 1–5 against every class outcome; staff see the mean per outcome and which outcomes need re-teaching.
import { svc, get, act, tbl, kv } from '../../../lib/b4.js';
export default svc({
  id: 'exit-ticket-confidence',
  code: 'B4-034',
  group: 'live',
  order: 244,
  scope: 'session',
  who: ['staff', 'student'],
  live: 'live/b4-034-exit-ticket.js',
  name: 'Exit-ticket confidence by outcome (1–5 self-rating, aggregated)',
  summary:
    'In the last 15 minutes and for 24 hours after the class ends, each present student rates their confidence 1–5 on every learning outcome of the class (one ticket per student, resubmitting replaces it). Staff see mean confidence and share rating 1–2 per outcome; outcomes with a mean under 3 or 30%+ low ratings are flagged for re-teaching. Self-reported, not tested knowledge.',
  actions: [
    get(
      'Outcome confidence',
      '/api/v1/sessions/:sid/b4/exit-ticket',
      tbl(
        'outcomes',
        'outcome|Outcome',
        'n|Ratings',
        'mean|Mean (1–5)',
        'lowPct|Rating 1–2|pct',
        'flag|Flag',
      ),
      { id: 'agg', who: ['staff'], auto: true },
    ),
    get(
      'Open the ticket',
      '/api/v1/sessions/:sid/b4/exit-ticket/form',
      kv('', { keys: ['open', 'outcomes', 'mine'] }),
      { id: 'form', who: ['student'] },
    ),
    act(
      'submit',
      'Submit ratings',
      'POST',
      '/api/v1/sessions/:sid/b4/exit-ticket',
      { type: 'kv', path: '' },
      {
        who: ['student'],
        fields: [
          {
            name: 'ratings',
            label: 'Ratings as JSON array, one 1–5 number per outcome, e.g. [4,3,5]',
            type: 'json',
          },
        ],
      },
    ),
  ],
  init(ctx) {
    const T = () => ctx.db.t('b4_exit_tickets');
    const open = s => {
      const now = Date.now();
      return s.status === 'live'
        ? now >= s.plannedEnd - 15 * 60000
        : s.status === 'ended' && now - (s.actualEnd || s.plannedEnd) <= 24 * 3600000;
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b4/exit-ticket/form', { need: 'access' }, r => {
      const mine = T().find(x => x.sessionId === r.session.id && x.userId === r.user.id);
      return { open: open(r.session), outcomes: r.cls.outcomes || [], mine: mine ? mine.ratings : null };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b4/exit-ticket', { need: 'access', roles: ['student'] }, r => {
      const b = ctx.validate(r.body, { ratings: 'arr:..30' });
      const outs = r.cls.outcomes || [];
      ctx.kit.need(open(r.session), 409, 'exit_ticket_not_open');
      ctx.kit.need(
        outs.length &&
          b.ratings.length === outs.length &&
          b.ratings.every(x => Number.isInteger(x) && x >= 1 && x <= 5),
        400,
        'one_rating_1_to_5_per_outcome_required',
        { outcomes: outs.length },
      );
      ctx.kit.need(
        ctx.kit.membersOf(r.session.id, m => m.userId === r.user.id && m.role === 'student').length > 0,
        403,
        'must_have_attended',
      );
      const cur = T().find(x => x.sessionId === r.session.id && x.userId === r.user.id);
      cur
        ? T().update(cur.id, { ratings: b.ratings, ts: Date.now() })
        : T().insert({ sessionId: r.session.id, userId: r.user.id, ratings: b.ratings, ts: Date.now() });
      return { ok: true, replaced: !!cur };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b4/exit-ticket', { need: 'staff' }, r => {
      const outs = r.cls.outcomes || [];
      const rows = T().where(x => x.sessionId === r.session.id);
      return {
        tickets: rows.length,
        outcomes: outs.map((o, i) => {
          const v = rows.map(x => x.ratings[i]).filter(Boolean);
          const mean = v.length ? Math.round((10 * v.reduce((a, b) => a + b, 0)) / v.length) / 10 : null;
          const low = v.length ? Math.round((1000 * v.filter(x => x <= 2).length) / v.length) / 10 : null;
          return {
            outcome: o,
            n: v.length,
            mean,
            lowPct: low,
            flag: v.length >= 3 && (mean < 3 || low >= 30) ? 're-teach' : v.length ? 'OK' : 'no ratings',
          };
        }),
      };
    });
  },
});
