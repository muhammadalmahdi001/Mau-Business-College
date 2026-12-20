// B3-068: automatic, idempotent achievement badges from hard rules (perfect quiz, attendance streaks, first answer, class top participant).
import { autoUi } from '../../../core/kit.js';
const DEF = { streakA: 5, streakB: 10, topMinPresent: 5 };
export default {
  id: 'badge-awarder',
  order: 142.1,
  group: 'engagement',
  codes: { 'B3-068': ['B', 'Badge awarder: rule-based achievement badges, awarded once, student notified'] },
  ui: {
    ...autoUi('badge-awarder', {
      title: 'Badges',
      summary:
        'Rules: perfect quiz (≥3 questions, full marks), attendance streak 5 and 10, first poll/quiz answer, top participant in a class of ≥5 present students. Each badge is awarded once per rule instance.',
      def: DEF,
      labels: {
        streakA: 'Streak badge A (classes)',
        streakB: 'Streak badge B',
        topMinPresent: 'Min students for top-participant',
      },
      rows: 'recent',
      cols: [
        { key: 'name', label: 'Student' },
        { key: 'badge', label: 'Badge' },
        { key: 'at', label: 'Awarded', fmt: 'time' },
      ],
    }),
    actions: [
      ...autoUi('badge-awarder', { def: DEF }).actions,
      {
        id: 'mine',
        label: 'My badges',
        who: ['student'],
        method: 'GET',
        path: '/api/v1/b3/engagement/badges/me',
        fields: [],
        render: {
          type: 'table',
          rows: 'badges',
          cols: [
            { key: 'title', label: 'Badge' },
            { key: 'at', label: 'Awarded', fmt: 'time' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const B = () => ctx.db.t('b3_badges');
    const TITLE = {
      perfect_quiz: 'Perfect quiz',
      streak_a: 'Attendance streak',
      streak_b: 'Attendance streak (long)',
      first_answer: 'First answer',
      top_participant: 'Top participant',
    };
    const award = (uid, badge, key, ref) => {
      if (B().find(x => x.key === key)) return 0;
      B().insert({ userId: uid, badge, key, ref });
      ctx.notify([uid], {
        type: 'badge.awarded',
        title: 'New badge: ' + TITLE[badge],
        body: 'Well done! Keep it up.',
        dedupeKey: 'badge:' + key,
      });
      return 1;
    };
    const sweep = c => {
      let n = 0;
      const since = Date.now() - 45 * 86400000;
      for (const a of ctx.db
        .t('quiz_attempts')
        .where(a => a.submittedAt && a.max && a.score === a.max && a.submittedAt > since)) {
        const q = ctx.db.t('quizzes').get(a.quizId);
        if (q?.kind === 'quiz' && q.questions.length >= 3)
          n += award(a.userId, 'perfect_quiz', `pq:${a.id}`, a.quizId);
      }
      for (const cohortId of new Set(
        ctx.db
          .t('classes')
          .all()
          .map(x => x.cohortId),
      )) {
        const M = ctx.kit.matrix({ cohortId });
        for (const uid of M.students) {
          let run = 0;
          for (const s of M.sessions) {
            const st = M.status(s.id, uid);
            if (ctx.kit.ATTENDED.includes(st)) {
              run++;
              if (run === c.streakA) n += award(uid, 'streak_a', `sa:${uid}:${cohortId}:${s.id}`);
              if (run === c.streakB) n += award(uid, 'streak_b', `sb:${uid}:${cohortId}:${s.id}`);
            } else if (st === 'absent') run = 0;
          }
        }
        for (const s of M.sessions.filter(x => (x.actualEnd || 0) > since)) {
          const sc =
            ctx.b3.engagement
              ?.sessionScores(s)
              .filter(x => ctx.kit.ATTENDED.includes(M.status(s.id, x.userId))) || [];
          if (sc.length >= c.topMinPresent) {
            const best = sc.sort((a, b) => b.score - a.score)[0];
            if (best.score > 0 && best.score > (sc[1]?.score ?? -1))
              n += award(best.userId, 'top_participant', `tp:${s.id}`, s.id);
          }
        }
      }
      const first = new Map();
      for (const x of ctx.db
        .t('poll_responses')
        .where(x => x.userId)
        .sort((a, b) => a.submittedAt - b.submittedAt))
        if (!first.has(x.userId)) first.set(x.userId, x);
      for (const [u, x] of first) n += award(u, 'first_answer', `fa:${u}`, x.pollId);
      return n;
    };
    ctx.kit.auto('badge-awarder', DEF, {
      ranges: { streakA: '2..50', streakB: '3..100', topMinPresent: '3..21' },
      title: 'Badge awarder',
      every: [600000, c => ({ awarded: sweep(c) })],
      extra: r => ({
        recent: B()
          .all()
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, 40)
          .map(x => ({ name: ctx.kit.userName(x.userId), badge: TITLE[x.badge], at: x.createdAt })),
      }),
    });
    ctx.route('GET', '/api/v1/b3/engagement/badges/me', { need: 'any', roles: ['student'] }, r => ({
      badges: B()
        .where(x => x.userId === r.user.id)
        .map(x => ({ title: TITLE[x.badge], at: x.createdAt })),
    }));
  },
};
