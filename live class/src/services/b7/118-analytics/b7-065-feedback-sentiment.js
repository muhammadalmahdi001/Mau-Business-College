// B7-065: written comments in class feedback scored positive or negative from an English and Swahili word list; the most negative are shown without names.
import { svc, get, tbl, F, round } from '../../../lib/b7.js';
const POS = new Set(
    'good great excellent clear helpful nice well love liked enjoyed understood easy amazing best thanks thank useful nzuri vizuri sawa asante safi bora nimeelewa napenda'.split(
      ' ',
    ),
  ),
  NEG = new Set(
    'bad poor confusing confused boring slow fast unclear lost hard difficult noisy echo late problem terrible worst waste mbaya haraka sielewi vigumu kelele ngumu shida polepole'.split(
      ' ',
    ),
  ),
  NOT = new Set(['not', "didn't", "don't", "isn't", 'no', 'never', 'hapana', 'si']);
export const score = text => {
  const w =
    String(text || '')
      .toLowerCase()
      .match(/[a-z']+/g) || [];
  let s = 0;
  for (let i = 0; i < w.length; i++) {
    const neg = i > 0 && NOT.has(w[i - 1]);
    if (POS.has(w[i])) s += neg ? -1 : 1;
    else if (NEG.has(w[i])) s += neg ? 1 : -1;
  }
  return s;
};
export default svc({
  id: 'feedback-sentiment',
  code: 'B7-065',
  group: 'analytics7',
  order: 904,
  scope: 'session',
  who: ['teaching'],
  name: 'Feedback sentiment: written comments scored from an English/Swahili word list, most negative shown anonymously',
  summary:
    'Each comment gets a score: +1 for a positive word, −1 for a negative word, flipped after “not”, “don’t”, “hapana”. Totals show how many comments are positive, negative or neutral for the class, and the five most negative comments are listed without names. A word list is crude: use it to find comments worth reading, not as a verdict.',
  actions: [
    get(
      'Sentiment',
      '/api/v1/sessions/:sid/b7/feedback-sentiment',
      {
        type: 'table',
        rows: 'worst',
        cols: [
          { key: 'score', label: 'Score' },
          { key: 'comment', label: 'Comment' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['teaching'] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b7/feedback-sentiment', { need: 'teaching' }, r => {
      const rows = ctx.db
        .t('feedback')
        .where(f => f.sessionId === r.session.id && f.comment && f.comment.trim())
        .map(f => ({ comment: f.comment, score: score(f.comment) }));
      const pos = rows.filter(x => x.score > 0).length,
        neg = rows.filter(x => x.score < 0).length;
      return {
        comments: rows.length,
        positive: pos,
        negative: neg,
        neutral: rows.length - pos - neg,
        worst: rows
          .filter(x => x.score < 0)
          .sort((a, b) => a.score - b.score)
          .slice(0, 5),
        summary: rows.length
          ? `${rows.length} comment(s): ${pos} positive, ${neg} negative, ${rows.length - pos - neg} neutral.`
          : 'No written comments yet.',
      };
    });
  },
});
