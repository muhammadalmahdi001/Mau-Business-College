// B4-083: lints the class's polls for mistakes that would make results meaningless.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'poll-config-linter',
  code: 'B4-083',
  group: 'quality',
  order: 319,
  scope: 'session',
  who: ['teaching'],
  name: 'Poll config linter: duplicate options, missing correct answer, one-option polls',
  summary:
    'Checks every poll of the class: at least 2 options, distinct option texts, a graded poll’s correct answer exists among the options, no empty option text, and points set only when an answer is graded. Findings name the poll and the problem.',
  actions: [
    get(
      'Lint polls',
      '/api/v1/sessions/:sid/b4/poll-lint',
      tbl('problems', 'poll|Poll', 'status|Status', 'problem|Problem'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/poll-lint', { need: 'teaching' }, r => {
      const out = [];
      const ps = ctx.db.t('polls').where(p => p.sessionId === r.session.id);
      for (const p of ps) {
        const add = problem => out.push({ poll: p.title, status: p.status, problem });
        const o = p.options || [];
        const txt = o.map(x => String(x.text).trim().toLowerCase());
        if (o.length < 2) add('fewer than 2 options');
        if (txt.some(t => !t)) add('empty option text');
        if (new Set(txt).size !== txt.length) add('duplicate option text');
        if (p.correct) {
          const c = [].concat(p.correct);
          if (c.some(x => !o.some(y => y.id === x))) add('correct answer not among the options');
        } else if (p.points > 0) add('points set but no correct answer');
      }
      return { polls: ps.length, problems: out };
    });
  },
});
