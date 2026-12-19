// B8-040: who may retake an assessment: failed, attempts left, cooldown over and still inside the window.
import { rpt, round } from '../../../lib/b8.js';
import { quizFor } from '../../../lib/b8a.js';
export default rpt({
  id: 'retake-eligibility',
  code: 'B8-040',
  group: 'assess8',
  order: 1212,
  path: '/api/v1/b8/assess/retake-eligibility',
  name: 'Retake eligibility: rule-based list of students allowed another attempt',
  summary:
    'Attempts of the same assessment = submitted attempts on quizzes of the cohort with the same title. A student is eligible when their best score is below the pass mark, attempts used are below the maximum, the cooldown since the last attempt has passed and the window since the first attempt has not closed. Each refusal states its reason.',
  fields: [
    { name: 'quizId', label: 'Quiz id', type: 'text' },
    { name: 'passPct', label: 'Pass %', type: 'number', default: 50, optional: true },
    { name: 'maxAttempts', label: 'Max attempts', type: 'number', default: 2, optional: true },
    { name: 'cooldownHours', label: 'Cooldown (h)', type: 'number', default: 24, optional: true },
    { name: 'windowDays', label: 'Window (days)', type: 'number', default: 30, optional: true },
  ],
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'best', label: 'Best %' },
    { key: 'attempts', label: 'Attempts' },
    { key: 'eligible', label: 'Eligible' },
    { key: 'reason', label: 'Reason' },
  ],
  run(ctx, r) {
    const { q, s } = quizFor(ctx, r, r.query.quizId);
    const pass = Number(r.query.passPct) || 50,
      max = Math.max(1, Number(r.query.maxAttempts) || 2),
      cool =
        (r.query.cooldownHours === undefined || r.query.cooldownHours === ''
          ? 24
          : Math.max(0, Number(r.query.cooldownHours) || 0)) * 3600000,
      win = (Number(r.query.windowDays) || 30) * 86400000;
    const cid = ctx.kit.cls(s).cohortId;
    const same = ctx.db
      .t('quizzes')
      .where(
        x =>
          x.title === q.title && ctx.kit.cls(ctx.db.t('sessions').get(x.sessionId) || {})?.cohortId === cid,
      )
      .map(x => x.id);
    const now = Date.now();
    const by = new Map();
    for (const a of ctx.db
      .t('quiz_attempts')
      .where(a => same.includes(a.quizId) && a.submittedAt && a.max > 0))
      (by.get(a.userId) || by.set(a.userId, []).get(a.userId)).push(a);
    const rows = [];
    for (const [u, l] of by) {
      l.sort((a, b) => a.submittedAt - b.submittedAt);
      const best = Math.max(...l.map(a => (100 * a.score) / a.max));
      let reason = 'eligible';
      if (best >= pass) reason = 'already passed';
      else if (l.length >= max) reason = 'no attempts left';
      else if (now - l.at(-1).submittedAt < cool) reason = 'cooldown not over';
      else if (now - l[0].submittedAt > win) reason = 'window closed';
      rows.push({
        name: ctx.kit.userName(u),
        best: round(best, 1),
        attempts: l.length,
        eligible: reason === 'eligible',
        reason,
      });
    }
    rows.sort((a, b) => b.eligible - a.eligible);
    return { rows, summary: `${rows.filter(x => x.eligible).length} of ${rows.length} may retake.` };
  },
});
