// B3-112: analyses the class feedback survey: averages, share of low scores, distribution, and the recurring words in written comments (never individual identities).
import { text } from '../../../core/kit.js';
export default {
  id: 'feedback-analysis',
  order: 170.9,
  group: 'reports',
  codes: {
    'B3-112': [
      'B',
      'Feedback analysis: averages, low-score share, comment keywords; anonymous-aggregate with minimum n',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Feedback analysis',
    summary:
      'Averages and distribution of clarity, pace and tech scores plus the most frequent words in comments. With fewer than 3 responses nothing is shown, so a single student cannot be identified from "the average".',
    actions: [
      {
        id: 'run',
        label: 'Analyse',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/feedback-analysis',
        fields: [],
        auto: true,
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    ctx.route('GET', '/api/v1/sessions/:sid/b3/feedback-analysis', { need: 'teaching' }, r => {
      const fb = ctx.db.t('feedback').where(x => x.sessionId === r.session.id);
      if (fb.length < 3)
        return { responses: fb.length, note: 'Fewer than 3 responses: not shown, to protect anonymity.' };
      const dim = k => {
        const v = fb.map(x => x[k]).filter(Number.isFinite);
        const d = [0, 0, 0, 0, 0];
        v.forEach(x => {
          if (x >= 1 && x <= 5) d[Math.round(x) - 1]++;
        });
        return {
          avg: S.round(S.mean(v), 2),
          low: S.round((100 * v.filter(x => x <= 2).length) / (v.length || 1), 0) + '% rated 1-2',
          distribution: d.join(' / ') + ' (1…5)',
        };
      };
      const words = text
        .top(text.freq(text.tokens(fb.map(x => x.comment || '').join(' '))), 10)
        .filter(([, n]) => n >= 2);
      return {
        responses: fb.length,
        clarity: dim('clarity'),
        pace: dim('pace'),
        tech: dim('tech'),
        commentsWritten: fb.filter(x => (x.comment || '').trim()).length,
        recurringWords: words.map(([w, n]) => `${w} (${n})`).join(', ') || 'none repeated',
      };
    });
  },
};
