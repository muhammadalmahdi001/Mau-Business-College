// B7-037: assessors record Competent or Not Yet Competent per learning outcome per student; the unit is competent only when every outcome is.
import { svc, act, get, tbl, kv, F, b7t, cohortStudentIds } from '../../../lib/b7.js';
export default svc({
  id: 'cbet-competency-tracker',
  code: 'B7-037',
  group: 'learn7',
  order: 845,
  scope: 'session',
  who: ['teaching'],
  name: 'Competency tracker: Competent / Not-yet-competent per outcome and student with unit status derived',
  summary:
    'Outcomes come from the class’s declared outcome list. An assessor or trainer records a judgement and a short evidence note; the latest judgement per outcome counts and earlier ones are kept as attempts. A student is unit-competent only when every outcome’s latest judgement is Competent; the matrix shows who is outstanding. Each judgement is ledgered with the assessor.',
  actions: [
    act('record', 'Record a judgement', 'POST', '/api/v1/sessions/:sid/b7/competency', kv(), {
      who: ['teaching'],
      fields: [
        { name: 'studentId', label: 'Student', ref: 'students', optional: false },
        F.text('outcome', 'Outcome (as declared)', { optional: false }),
        F.sel('result', 'Result', ['competent', 'not_yet'], 'competent', { optional: false }),
        F.text('evidence', 'Evidence note'),
      ],
    }),
    get(
      'Matrix',
      '/api/v1/sessions/:sid/b7/competency',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Student' },
          { key: 'competent', label: 'Competent outcomes' },
          { key: 'outstanding', label: 'Outstanding' },
          { key: 'attempts', label: 'Attempts' },
          { key: 'unit', label: 'Unit status' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['teaching'] },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('competency');
    const outcomesOf = cls => (cls.outcomes || []).map(x => String(x).trim()).filter(Boolean);
    ctx.route('POST', '/api/v1/sessions/:sid/b7/competency', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        studentId: 'str:1..64',
        outcome: 'str:1..120',
        result: 'enum:competent|not_yet',
        evidence: 'str:0..300?',
      });
      const outs = outcomesOf(r.cls);
      const o = outs.find(x => x.toLowerCase() === b.outcome.toLowerCase());
      if (!o) throw new ctx.HttpError(400, 'outcome_not_declared', { declared: outs });
      const u = ctx.db.t('users').get(b.studentId);
      if (!u || u.role !== 'student' || !ctx.portal.isEnrolled(u.externalId, r.cls.cohortId))
        throw new ctx.HttpError(404, 'student_not_in_cohort');
      const attempt = T.count(x => x.classId === r.cls.id && x.userId === u.id && x.outcome === o) + 1;
      const row = T.insert({
        classId: r.cls.id,
        sessionId: r.session.id,
        userId: u.id,
        outcome: o,
        result: b.result,
        evidence: b.evidence || '',
        by: r.user.id,
        attempt,
      });
      ctx.log.audit(r, 'b7.competency.recorded', { outcome: o, result: b.result, attempt }, u.id);
      if (b.result === 'not_yet')
        ctx.notify([u.id], {
          type: 'competency.not_yet',
          sessionId: r.session.id,
          title: 'Reassessment needed',
          body: `Outcome “${o}” is not yet competent. Speak to your trainer about a reassessment.`,
          dedupeKey: 'cbet:' + row.id,
        });
      return { row };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b7/competency', { need: 'teaching' }, r => {
      const outs = outcomesOf(r.cls);
      const all = T.where(x => x.classId === r.cls.id);
      const rows = cohortStudentIds(ctx, r.cls.cohortId).map(uid => {
        const mine = all.filter(x => x.userId === uid);
        const latest = new Map();
        for (const x of mine.sort((a, b) => a.createdAt - b.createdAt)) latest.set(x.outcome, x);
        const done = outs.filter(o => latest.get(o)?.result === 'competent');
        const out = outs.filter(o => !done.includes(o));
        return {
          userId: uid,
          name: ctx.kit.userName(uid),
          competent: done.length + '/' + outs.length,
          outstanding: out.join('; ') || '—',
          attempts: mine.length,
          unit: outs.length && !out.length ? 'Competent' : 'Not yet competent',
        };
      });
      const n = rows.filter(x => x.unit === 'Competent').length;
      return {
        outcomes: outs,
        rows,
        summary: outs.length
          ? `${n} of ${rows.length} students are unit-competent.`
          : 'This class has no declared outcomes yet.',
      };
    });
  },
});
