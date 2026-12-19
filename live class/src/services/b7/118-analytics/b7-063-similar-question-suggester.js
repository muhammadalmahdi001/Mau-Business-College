// B7-063: while typing a question a student is shown similar questions already answered in earlier classes of the same unit, with the answers.
import { svc, act, tbl, F } from '../../../lib/b7.js';
const STOP = new Set(
  'the a an is are was of to in on at and or for with how what why when where which do does did can i we you it this that please sir'.split(
    ' ',
  ),
);
const tok = s =>
  (
    String(s || '')
      .toLowerCase()
      .match(/[a-z0-9]{3,}/g) || []
  ).filter(w => !STOP.has(w));
export default svc({
  id: 'similar-question-suggester',
  code: 'B7-063',
  group: 'engage7',
  order: 902,
  scope: 'session',
  who: ['member'],
  name: 'Similar-question suggester: earlier answered questions from the same unit shown before a new one is asked',
  summary:
    'Compares the typed text with every answered question in other classes of the same unit using TF-IDF cosine similarity on words. Returns the best three above the threshold with the trainer’s answer text. Only answered questions are shown, never the asker’s name. Students’ typing is not stored.',
  actions: [
    act(
      'suggest',
      'Find similar answered questions',
      'POST',
      '/api/v1/sessions/:sid/b7/similar-questions',
      tbl('matches', 'question|Earlier question', 'answer|Answer', 'score|Match'),
      { who: ['member'], fields: [F.text('text', 'Your question', { optional: false })] },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/b7/similar-questions', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { text: 'str:5..300' });
      const q = tok(b.text);
      if (q.length < 2) return { matches: [] };
      const unit = r.cls.unitId;
      const pool = ctx.db
        .t('questions')
        .where(
          x =>
            x.status === 'answered' &&
            x.sessionId !== r.session.id &&
            ctx.db.t('classes').get(ctx.db.t('sessions').get(x.sessionId)?.classId)?.unitId === unit,
        );
      if (!pool.length) return { matches: [] };
      const docs = pool.map(x => ({ x, t: tok(x.text) }));
      const df = new Map();
      for (const d of docs) for (const w of new Set(d.t)) df.set(w, (df.get(w) || 0) + 1);
      const N = docs.length;
      const vec = t => {
        const m = new Map();
        for (const w of t) m.set(w, (m.get(w) || 0) + 1);
        for (const [w, c] of m) m.set(w, c * Math.log(1 + N / (1 + (df.get(w) || 0))));
        return m;
      };
      const qv = vec(q);
      const norm = v => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0));
      const qn = norm(qv);
      const out = docs
        .map(d => {
          const dv = vec(d.t);
          let dot = 0;
          for (const [w, x] of qv) dot += x * (dv.get(w) || 0);
          const s = dot / (qn * norm(dv) || 1);
          return {
            question: d.x.text,
            answer: String(d.x.answer || '').slice(0, 300) || '(answered live)',
            score: Math.round(s * 100) / 100,
          };
        })
        .filter(x => x.score >= 0.35)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
      return { matches: out };
    });
  },
});
