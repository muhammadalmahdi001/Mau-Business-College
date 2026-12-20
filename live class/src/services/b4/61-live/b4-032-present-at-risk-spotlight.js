// B4-032: lists students currently in the room whose earlier attendance suggests they need a check-in.
import { svc, get, tbl, lib } from '../../../lib/b4.js';
export default svc({
  id: 'present-at-risk-spotlight',
  code: 'B4-032',
  group: 'live',
  order: 242,
  scope: 'session',
  who: ['staff'],
  name: 'Present-at-risk spotlight: students here now who have been struggling to attend',
  summary:
    'Students admitted now whose attendance rate over earlier classes of the cohort is below 70%, or who missed 2 of their last 3 counted classes. Private to staff (viewing is written to the audit ledger); meant as a prompt for a kind check-in after class, not for public attention.',
  actions: [
    get(
      'Who to check in with',
      '/api/v1/sessions/:sid/b4/present-at-risk',
      tbl(
        'students',
        'name|Student',
        'ratePct|Earlier attendance|pct',
        'recentMissed|Missed of last 3',
        'reason|Why',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/sessions/:sid/b4/present-at-risk', { need: 'staff' }, r => {
      const M = ctx.kit.matrix({ cohortId: r.cls.cohortId });
      const prior = M.sessions.filter(
        s => s.id !== r.session.id && D.sessionStart(s) < D.sessionStart(r.session),
      );
      const rows = [];
      for (const m of ctx.kit.membersOf(r.session.id, m => m.role === 'student' && m.state === 'active')) {
        const st = prior.map(s => M.status(s.id, m.userId)).filter(x => D.counted(x));
        if (st.length < 3) continue;
        const rate = M.rate(m.userId, prior);
        const last3 = st.slice(-3);
        const missed = last3.filter(x => x === 'absent').length;
        const why = [];
        if (rate.pct !== null && rate.pct < 70) why.push(`attendance ${rate.pct}%`);
        if (missed >= 2) why.push('missed 2 of last 3');
        if (why.length)
          rows.push({ name: m.displayName, ratePct: rate.pct, recentMissed: missed, reason: why.join('; ') });
      }
      ctx.kit.audit(
        'present_at_risk.viewed',
        { n: rows.length },
        { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation },
      );
      return { students: rows.sort((a, c) => a.ratePct - c.ratePct) };
    });
  },
});
