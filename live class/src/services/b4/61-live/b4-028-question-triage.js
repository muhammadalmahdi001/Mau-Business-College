// B4-028: ranks still-open student questions by votes and waiting time so the oldest popular ones are answered first.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'question-triage',
  code: 'B4-028',
  group: 'live',
  order: 238,
  scope: 'session',
  who: ['staff'],
  name: 'Question triage: priority = votes + waiting minutes ÷ 2',
  summary:
    'Open questions only. Priority = number of votes + minutes waiting ÷ 2, so a question nobody voted for still rises if it has waited long. Questions open over 5 minutes are marked overdue.',
  actions: [
    get(
      'Triage',
      '/api/v1/sessions/:sid/b4/question-triage',
      tbl(
        'questions',
        'rank|#',
        'text|Question',
        'name|Asked by',
        'votes|Votes',
        'waitMin|Waiting (min)',
        'priority|Priority',
        'overdue|Overdue|bool',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/question-triage', { need: 'staff' }, r => {
      const now = Date.now();
      const rows = ctx.db
        .t('questions')
        .where(q => q.sessionId === r.session.id && q.status === 'open')
        .map(q => {
          const w = (now - q.createdAt) / 60000;
          return {
            text: String(q.text).slice(0, 140),
            name: q.name,
            votes: q.votes.length,
            waitMin: Math.round(w * 10) / 10,
            priority: Math.round((q.votes.length + w / 2) * 10) / 10,
            overdue: w > 5,
          };
        })
        .sort((a, b) => b.priority - a.priority)
        .map((x, i) => ({ rank: i + 1, ...x }));
      return { questions: rows, open: rows.length };
    });
  },
});
