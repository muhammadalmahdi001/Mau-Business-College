// B8-050: when a class ends, a recap page (questions with answers, polls with response counts, shared files, quiz average) is built once and shown to the roster.
import { multi, sget, b8t, clamp } from '../../../lib/b8.js';
import crypto from 'node:crypto';
const esc = s =>
  String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const buildRecap = (ctx, s) => {
  const c = ctx.kit.cls(s);
  const qs = ctx.db.t('questions').where(q => q.sessionId === s.id);
  const polls = ctx.db.t('polls').where(p => p.sessionId === s.id && p.status !== 'draft');
  const mats = ctx.db.t('materials').where(m => m.sessionId === s.id && m.status === 'published');
  const quizzes = ctx.db
    .t('quizzes')
    .where(q => q.sessionId === s.id && q.kind !== 'quick' && q.status !== 'draft');
  const at = ctx.db
    .t('quiz_attempts')
    .where(a => quizzes.some(q => q.id === a.quizId) && a.submittedAt && a.max > 0);
  const avg = at.length
    ? Math.round((10 * at.reduce((x, a) => x + (100 * a.score) / a.max, 0)) / at.length) / 10
    : null;
  const html = `<article><h2>${esc(c.title)} — recap</h2><h3>Questions (${qs.length})</h3><ul>${qs.map(q => `<li>${esc(q.text)}${q.status === 'answered' ? ` — <i>${esc(q.answer || 'answered in class')}</i>` : ' — <b>not yet answered</b>'}</li>`).join('')}</ul><h3>Polls (${polls.length})</h3><ul>${polls.map(p => `<li>${esc(p.title)}: ${ctx.db.t('poll_responses').count(x => x.pollId === p.id)} response(s)</li>`).join('')}</ul><h3>Files shared (${mats.length})</h3><ul>${mats.map(m => `<li>${esc(m.name || m.title || m.id)}</li>`).join('')}</ul>${avg === null ? '' : `<p>Quiz average: ${avg}%</p>`}</article>`;
  return {
    html,
    counts: { questions: qs.length, polls: polls.length, files: mats.length, quizAverage: avg },
  };
};
export default multi({
  id: 'end-of-class-recap',
  code: 'B8-050',
  group: 'live8',
  order: 1308,
  name: 'End-of-class recap: one summary page per class, built automatically after it ends',
  summary:
    'Within a day after a class ends, a recap is built once: every question with its answer (or “not yet answered”), polls with response counts, published files and the quiz average. The roster is notified and can open it; people outside the class cannot.',
  actions: [
    sget(
      'Open recap',
      '/api/v1/sessions/:sid/b8/recap',
      { type: 'kv', path: 'counts' },
      { auto: true, who: ['teaching', 'student'] },
    ),
  ],
  scope: 'session',
  who: ['teaching', 'student'],
  routes(ctx) {
    const T = b8t(ctx)('recaps');
    const make = s => {
      if (T.find(x => x.sessionId === s.id)) return null;
      const b = buildRecap(ctx, s);
      const row = T.insert({
        sessionId: s.id,
        html: b.html,
        counts: b.counts,
        sha256: crypto.createHash('sha256').update(b.html).digest('hex'),
      });
      ctx.notify(ctx.kit.rosterOf(s), {
        type: 'class.recap',
        sessionId: s.id,
        title: 'Class recap is ready',
        body: `${ctx.kit.cls(s).title}: ${b.counts.questions} question(s), ${b.counts.polls} poll(s), ${b.counts.files} file(s).`,
        dedupeKey: 'b8recap:' + s.id,
      });
      return row;
    };
    ctx.kit.every(
      'end-of-class-recap',
      600000,
      async () => {
        let n = 0;
        for (const s of ctx.db
          .t('sessions')
          .where(s => s.status === 'ended' && Date.now() - (s.actualEnd || 0) < 86400000))
          if (make(s)) n++;
        return { built: n };
      },
      { title: 'End-of-class recap' },
    );
    ctx.route('GET', '/api/v1/sessions/:sid/b8/recap', { need: 'access' }, r => {
      const s = r.session;
      if (s.status !== 'ended' && s.status !== 'archived') throw new ctx.HttpError(409, 'class_not_ended');
      const row = T.find(x => x.sessionId === s.id) || make(s);
      return { counts: row.counts, html: row.html, sha256: row.sha256 };
    });
  },
});
