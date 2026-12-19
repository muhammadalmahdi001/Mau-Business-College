// B3-067: opt-in points leaderboard computed from rules (attendance, punctuality, answers, correct answers, questions, quiz results). Students always see their own points; the ranking shows only opted-in students.
export default {
  id: 'points-leaderboard',
  order: 142,
  group: 'engagement',
  codes: {
    'B3-067': [
      'B',
      'Points leaderboard: rule-based points, opt-in ranking, own points always private to the student',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin', 'student'],
    title: 'Points & leaderboard',
    summary:
      'Points: attended 10, on time +2, answered a poll 2, correct poll answer +3, question asked 3, quiz score ÷ 10. Computed fresh from records each time (last 90 days). Only opted-in students appear in the ranking.',
    actions: [
      {
        id: 'run',
        label: 'Leaderboard / my points',
        method: 'GET',
        path: '/api/v1/b3/engagement/leaderboard',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: {
          type: 'table',
          rows: 'board',
          cols: [
            { key: 'rank', label: '#' },
            { key: 'name', label: 'Student' },
            { key: 'points', label: 'Points' },
          ],
        },
        note: 'mine',
      },
      {
        id: 'opt',
        label: 'Show me on the leaderboard',
        who: ['student'],
        method: 'POST',
        path: '/api/v1/b3/engagement/leaderboard/optin',
        fields: [{ name: 'in', label: 'Visible', type: 'checkbox', default: true }],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const O = () => ctx.db.t('b3_points_optin');
    const points = (cohortId, since) => {
      const M = ctx.kit.matrix({ cohortId, since });
      const sids = new Set(M.sessions.map(s => s.id));
      const P = new Map();
      const add = (u, n) => P.set(u, (P.get(u) || 0) + n);
      for (const s of M.sessions)
        for (const uid of M.students) {
          const st = M.status(s.id, uid);
          if (ctx.kit.ATTENDED.includes(st)) {
            add(uid, 10);
            const a = M.row(s.id, uid);
            const lm = ctx.kit.lateMin(s, a);
            if (lm !== null && lm <= (ctx.kit.cls(s).policy.graceMin ?? 5)) add(uid, 2);
          }
        }
      for (const x of ctx.db.t('poll_responses').where(x => sids.has(x.sessionId) && x.userId)) {
        add(x.userId, 2);
        if (x.score > 0) add(x.userId, 3);
      }
      for (const q of ctx.db.t('questions').where(q => sids.has(q.sessionId))) add(q.userId, 3);
      for (const a of ctx.db.t('quiz_attempts').where(a => sids.has(a.sessionId) && a.submittedAt && a.max))
        add(a.userId, Math.round((10 * a.score) / a.max));
      return P;
    };
    ctx.route('POST', '/api/v1/b3/engagement/leaderboard/optin', { need: 'any', roles: ['student'] }, r => {
      const b = ctx.validate(r.body, { in: 'bool' });
      const cur = O().find(x => x.userId === r.user.id);
      if (b.in && !cur) O().insert({ userId: r.user.id });
      if (!b.in && cur) O().remove(cur.id);
      return { visible: b.in };
    });
    ctx.route(
      'GET',
      '/api/v1/b3/engagement/leaderboard',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const P = points(b.cohortId, Date.now() - 90 * 86400000);
        const opted = new Set(
          O()
            .all()
            .map(x => x.userId),
        );
        const rank = [...P]
          .filter(([u]) => opted.has(u) || (!only && r.user.role !== 'student' && false))
          .sort((a, c) => c[1] - a[1])
          .map(([u, p], i) => ({ rank: i + 1, name: ctx.kit.userName(u), points: p, userId: u }));
        const mine = only ? P.get(r.user.id) || 0 : null;
        return {
          board: rank.map(({ userId, ...x }) => x),
          mine:
            mine === null
              ? undefined
              : `Your points: ${mine}${opted.has(r.user.id) ? '' : ' (you are not shown on the leaderboard)'}`,
        };
      },
    );
  },
};
