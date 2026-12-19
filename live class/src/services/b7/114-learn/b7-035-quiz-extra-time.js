// B7-035: an administrator records an approved extra-time factor for a student; every timed quiz that student starts gets the longer deadline automatically.
import { svc, get, act, tbl, kv, F, b7t } from '../../../lib/b7.js';
export default svc({
  id: 'quiz-extra-time',
  code: 'B7-035',
  group: 'learn7',
  order: 843,
  who: ['admin'],
  name: 'Quiz extra time: approved per-student time factor applied to every timed quiz the student starts',
  summary:
    'Only the factor (1.1 to 2.0), a short reason category and an end date are stored; no medical detail. When the student begins a timed quiz the deadline is start + limit × factor, and the late-submission rule follows the new deadline. The student sees their own factor; trainers see only that an adjustment applies. Every grant is ledgered.',
  actions: [
    act('grant', 'Set a factor', 'PUT', '/api/v1/b7/learn/extra-time', kv('row'), {
      who: ['admin'],
      fields: [
        { name: 'studentId', label: 'Student', ref: 'students', optional: false },
        F.num('factor', 'Factor (1.1-2.0)', 1.25, { optional: false }),
        F.sel(
          'reason',
          'Reason category',
          ['approved_adjustment', 'language', 'assistive_technology', 'other'],
          'approved_adjustment',
        ),
        F.num('days', 'Valid for days', 180),
      ],
    }),
    get(
      'All factors',
      '/api/v1/b7/learn/extra-time',
      tbl('rows', 'name|Student', 'factor|Factor', 'reason|Category', 'until|Until|date'),
      { who: ['admin'], auto: true },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('extra_time');
    const live = uid => T.find(x => x.userId === uid && x.until > Date.now() && !x.revoked);
    ctx.b7 = ctx.b7 || {};
    ctx.b7.accommodationFactor = uid => live(uid)?.factor || 1;
    ctx.route('PUT', '/api/v1/b7/learn/extra-time', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        studentId: 'str:1..64',
        factor: 'num:1..2',
        reason: 'enum:approved_adjustment|language|assistive_technology|other',
        days: 'int:1..730?',
      });
      const u = ctx.db.t('users').get(b.studentId);
      if (!u || u.role !== 'student') throw new ctx.HttpError(404, 'student_not_found');
      if (b.factor < 1.1 && b.factor !== 1) throw new ctx.HttpError(400, 'factor_below_1_1');
      const old = T.find(x => x.userId === u.id && !x.revoked);
      if (old) T.update(old.id, { revoked: true });
      const row =
        b.factor === 1
          ? null
          : T.insert({
              userId: u.id,
              factor: b.factor,
              reason: b.reason,
              until: Date.now() + (b.days || 180) * 86400000,
              by: r.user.id,
            });
      ctx.log.audit(r, 'b7.extra_time.set', { factor: b.factor, reason: b.reason }, u.id);
      if (row)
        ctx.notify([u.id], {
          type: 'quiz.extra_time',
          title: 'Extra time approved',
          body: `Timed quizzes will give you ${Math.round((b.factor - 1) * 100)}% more time.`,
          dedupeKey: 'xt:' + row.id,
        });
      return { row: row || { removed: true } };
    });
    ctx.route('GET', '/api/v1/b7/learn/extra-time', { need: 'any' }, r => {
      if (r.user.role === 'student') {
        const x = live(r.user.id);
        return { rows: x ? [{ name: r.user.name, factor: x.factor, reason: x.reason, until: x.until }] : [] };
      }
      if (r.user.role !== 'admin') throw new ctx.HttpError(403, 'admin_only');
      return {
        rows: T.where(x => !x.revoked).map(x => ({
          name: ctx.kit.userName(x.userId),
          factor: x.factor,
          reason: x.reason,
          until: x.until,
        })),
      };
    });
  },
});
