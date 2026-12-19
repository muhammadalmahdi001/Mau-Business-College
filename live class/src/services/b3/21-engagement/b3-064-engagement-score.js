// B3-064: transparent 0–100 engagement score per student per class from chat, answered polls/quizzes, questions, reactions, hand raises and speaking; weights are shown, capped and never penalise quiet students silently.
export default {
  id: 'engagement-score',
  order: 141,
  group: 'engagement',
  codes: {
    'B3-064': ['B', 'Engagement score: weighted capped participation components per student per class'],
  },
  ui: {
    scope: 'session',
    who: ['staff', 'student'],
    title: 'Engagement score',
    summary:
      'Weights: answers 30, chat 20, speaking 15, questions 15, reactions 10, hands 10. Each component is capped (so one noisy student cannot score 300). Staff see all; a student sees only their own score and components.',
    actions: [
      {
        id: 'run',
        label: 'Scores for this class',
        method: 'GET',
        path: '/api/v1/sessions/:sid/engagement',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'scores',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'score', label: 'Score' },
            { key: 'answers', label: 'Answers' },
            { key: 'chat', label: 'Chat' },
            { key: 'questions', label: 'Questions' },
            { key: 'reactions', label: 'Reactions' },
            { key: 'hands', label: 'Hands' },
            { key: 'speakSec', label: 'Speaking s' },
          ],
        },
        note: 'weightsText',
      },
    ],
  },
  init(ctx) {
    const W = {
      answers: [30, 'answers', 4],
      chat: [20, 'chat', 5],
      speak: [15, 'speakSec', 90],
      questions: [15, 'questions', 2],
      reactions: [10, 'reactions', 5],
      hands: [10, 'hands', 2],
    };
    const parts = (s, uid) => {
      const sid = s.id;
      const act = ctx.b3.activity?.of(sid, uid) || {};
      const polls =
        ctx.db.t('poll_responses').count(x => x.sessionId === sid && x.userId === uid) +
        ctx.db.t('quiz_attempts').count(x => x.sessionId === sid && x.userId === uid && x.submittedAt);
      return {
        answers: polls,
        chat: ctx.db
          .t('chat')
          .count(
            c =>
              c.sessionId === sid &&
              c.userId === uid &&
              !c.deleted &&
              !['private', 'announce'].includes(c.kind),
          ),
        questions: ctx.db.t('questions').count(q => q.sessionId === sid && q.userId === uid),
        reactions: act.reactions || 0,
        hands: act.hands || 0,
        speakSec: act.speakSec || 0,
      };
    };
    const score = p =>
      Math.round(
        Object.entries(W).reduce((a, [k, [w, f, cap]]) => a + w * Math.min(1, (p[f] || 0) / cap), 0),
      );
    ctx.b3.engagement = {
      parts,
      score: (s, uid) => score(parts(s, uid)),
      sessionScores: s =>
        ctx.kit
          .rosterOf(s)
          .filter(u => ctx.kit.user(u)?.role === 'student')
          .map(uid => ({ userId: uid, ...parts(s, uid), score: score(parts(s, uid)) })),
      studentAverage(uid, sids) {
        const v = sids
          .map(id => ctx.db.t('sessions').get(id))
          .filter(Boolean)
          .filter(s =>
            ctx.kit
              .attendanceOf(s.id)
              .some(a => a.userId === uid && ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))),
          )
          .map(s => score(parts(s, uid)));
        return v.length ? Math.round(ctx.kit.stats.mean(v)) : null;
      },
    };
    ctx.route('GET', '/api/v1/sessions/:sid/engagement', { need: 'access' }, r => {
      const staff = ctx.kit.isStaffRel(r.access.relation) || r.access.relation === 'assessor';
      if (!staff && r.access.relation !== 'student') throw new ctx.HttpError(403, 'not_available');
      let rows = ctx.b3.engagement
        .sessionScores(r.session)
        .filter(
          x =>
            ctx.kit.attendanceOf(r.session.id).some(a => a.userId === x.userId) ||
            ctx.seats.memberAny(r.session.id, x.userId),
        );
      if (!staff) rows = rows.filter(x => x.userId === r.user.id);
      if (staff)
        ctx.kit.audit(
          'engagement.viewed',
          { n: rows.length },
          { sessionId: r.session.id, actorId: r.user.id, actorRole: r.access.relation },
        );
      return {
        scores: rows.map(x => ({ ...x, name: ctx.kit.userName(x.userId) })).sort((a, c) => c.score - a.score),
        weightsText:
          'Weights: ' +
          Object.entries(W)
            .map(([k, [w, , cap]]) => `${k} ${w} (cap ${cap})`)
            .join(', '),
      };
    });
  },
};
