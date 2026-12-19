// B4-103: which of the class's learning outcomes have no quiz question tagged to them, and which tags match no outcome.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'outcome-coverage-matrix',
  code: 'B4-103',
  group: 'assessment2',
  order: 360,
  scope: 'session',
  who: ['teaching'],
  name: 'Outcome coverage matrix: outcomes with no assessed question, tags matching no outcome',
  summary:
    'Compares the class’s learning outcomes with the question→outcome tags set in B3-084. Each outcome gets the number of tagged questions; zero means it is never assessed. Tags whose outcome name matches none of the class outcomes (case-insensitive) are listed as likely typos.',
  actions: [
    get(
      'Check coverage',
      '/api/v1/sessions/:sid/b4/outcome-coverage',
      tbl('outcomes', 'outcome|Outcome', 'questions|Tagged questions', 'verdict|Verdict'),
      { auto: true, note: 'stray' },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/outcome-coverage', { need: 'teaching' }, r => {
      const tags = ctx.b3?.assess?.outcomeTags?.(r.session.id) || {};
      const outs = r.cls.outcomes || [];
      const names = outs.map(o => String(o).trim().toLowerCase());
      const cnt = new Map();
      for (const v of Object.values(tags)) cnt.set(v, (cnt.get(v) || 0) + 1);
      const stray = [...cnt.keys()].filter(k => !names.includes(k));
      return {
        outcomes: outs.map((o, i) => ({
          outcome: o,
          questions: cnt.get(names[i]) || 0,
          verdict: cnt.get(names[i]) ? 'assessed' : 'not assessed',
        })),
        stray: stray.length ? 'Tags matching no class outcome: ' + stray.join(', ') : '',
      };
    });
  },
});
