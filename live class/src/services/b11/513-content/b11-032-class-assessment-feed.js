// B11-032: polls and quizzes shown in class: one feed of what is open now for this person, with time left and whether they already answered (LC-479).
import { multi, sget } from '../../../lib/b11.js';
export default multi({
  id: 'class-assessment-feed',
  code: 'B11-032',
  group: 'content11',
  order: 4132,
  who: ['student', 'trainer', 'admin'],
  st: 'K',
  live: 'live/b11-room-bridge.js',
  limit:
    'TEST IN BROWSER: open a poll and a quiz as the trainer; each must appear for students within seconds, show the time left, and disappear once answered or closed.',
  closes: {
    'LC-479': [
      'K',
      'Feed of open polls and quizzes with time left and answered flag is built and tested; the in-class cards need a browser',
    ],
  },
  name: 'In-class feed of open polls and quizzes with time left',
  summary:
    'Returns the open polls and quizzes of this class for this person: title, kind, seconds left, and whether they have answered. Anything already answered or closed is left out unless asked for.',
  actions: [
    sget(
      'Open now',
      '/api/v1/sessions/:sid/b11/assessment-feed',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'kind', label: 'Type' },
          { key: 'title', label: 'Title' },
          { key: 'secondsLeft', label: 'Seconds left' },
          { key: 'answered', label: 'Answered' },
        ],
      },
      { auto: true, who: ['student', 'trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b11/assessment-feed', { need: 'member' }, r => {
      const now = Date.now(),
        sid = r.session.id,
        rows = [];
      for (const p of ctx.db.t('polls').where(p => p.sessionId === sid && p.status === 'open')) {
        const ans =
          ctx.db.t('poll_responses').where(x => x.pollId === p.id && x.userId === r.user.id).length > 0;
        rows.push({
          kind: 'poll',
          id: p.id,
          title: p.title || p.question || 'Poll',
          secondsLeft: p.closesAt ? Math.max(0, Math.round((p.closesAt - now) / 1000)) : null,
          answered: ans,
        });
      }
      for (const q of ctx.db.t('quizzes').where(q => q.sessionId === sid && q.status === 'open')) {
        const at = ctx.db.t('quiz_attempts').where(a => a.quizId === q.id && a.userId === r.user.id);
        rows.push({
          kind: 'quiz',
          id: q.id,
          title: q.title,
          secondsLeft: q.closesAt ? Math.max(0, Math.round((q.closesAt - now) / 1000)) : null,
          answered: at.some(a => a.submittedAt),
        });
      }
      return { result: { rows: r.query.all === '1' ? rows : rows.filter(x => !x.answered) } };
    });
  },
});
