// B7-040: students who share several identical wrong answers on the same quiz are linked; connected groups of three or more are reported as rings.
import { svc, get, tbl, F, b7t } from '../../../lib/b7.js';
export const rings = (ctx, q, minShared) => {
  const A = ctx.b3.assess;
  const at = A.attempts(q);
  const wrong = at.map(a => {
    const m = new Map();
    for (const it of q.questions) {
      const ans = [].concat(a.answers?.[it.id] ?? []);
      if (ans.length && !A.isRight(it, ans)) m.set(it.id, [...ans].sort().join('|'));
    }
    return { userId: a.userId, m };
  });
  const parent = new Map();
  const find = x => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));
  wrong.forEach(w => parent.set(w.userId, w.userId));
  const links = [];
  for (let i = 0; i < wrong.length; i++)
    for (let j = i + 1; j < wrong.length; j++) {
      let sh = 0;
      for (const [k, v] of wrong[i].m) if (wrong[j].m.get(k) === v) sh++;
      if (sh >= minShared) {
        links.push({ a: wrong[i].userId, b: wrong[j].userId, shared: sh });
        parent.set(find(wrong[i].userId), find(wrong[j].userId));
      }
    }
  const groups = new Map();
  for (const w of wrong) {
    const r = find(w.userId);
    (groups.get(r) || groups.set(r, []).get(r)).push(w.userId);
  }
  return { groups: [...groups.values()].filter(g => g.length >= 3), links };
};
export default svc({
  id: 'copy-ring-detector',
  code: 'B7-040',
  group: 'learn7',
  order: 848,
  scope: 'session',
  who: ['teaching'],
  name: 'Copy-ring detector: groups of three or more students linked by identical wrong answers',
  summary:
    'Two students are linked when they gave the same wrong answer to at least N questions (default 3; wrong answers that many people give are weaker evidence, so treat the result as a prompt to look, never as proof). Links are merged into groups; only groups of three or more are listed. Viewing a result is ledgered.',
  actions: [
    get(
      'Find rings',
      '/api/v1/sessions/:sid/b7/copy-rings',
      {
        type: 'table',
        rows: 'rings',
        cols: [
          { key: 'size', label: 'Students' },
          { key: 'names', label: 'Who' },
        ],
        note: 'note',
      },
      {
        who: ['teaching'],
        fields: [
          F.text('quizId', 'Quiz id', { optional: false }),
          F.num('minShared', 'Shared wrong answers', 3),
        ],
      },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b7/copy-rings', { need: 'teaching' }, r => {
      const q = ctx.db.t('quizzes').get(r.query.quizId);
      if (!q || q.sessionId !== r.session.id) throw new ctx.HttpError(404, 'quiz_not_found');
      const min = Math.max(2, Math.min(20, +r.query.minShared || 3));
      const x = rings(ctx, q, min);
      ctx.log.audit(r, 'b7.copy_rings.viewed', { quizId: q.id, groups: x.groups.length }, q.id);
      return {
        rings: x.groups.map(g => ({ size: g.length, names: g.map(u => ctx.kit.userName(u)).join(', ') })),
        links: x.links.length,
        note: 'Identical wrong answers are a prompt to look, not proof of copying.',
      };
    });
  },
});
