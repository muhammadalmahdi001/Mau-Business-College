// B4-005: does participation per attendee fall as the class gets bigger? Buckets classes by attendee count and fits a line.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'class-size-participation',
  code: 'B4-005',
  group: 'learners',
  order: 214,
  name: 'Class size vs participation per attendee',
  summary:
    'For ended classes: interactions (chat, poll answers, questions, reactions, hands) ÷ attendees, bucketed by attendee count (≤8, 9–14, 15–21, 22+), plus the least-squares slope of per-attendee participation against class size.',
  actions: [
    get(
      'Analyse',
      '/api/v1/b4/learners/size-participation',
      tbl('buckets', 'bucket|Attendees', 'classes|Classes', 'perAttendee|Interactions / attendee'),
      { fields: [F.cohort({ optional: true })] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    const B = n => (n <= 8 ? '≤8' : n <= 14 ? '9–14' : n <= 21 ? '15–21' : '22+');
    ctx.route(
      'GET',
      '/api/v1/b4/learners/size-participation',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40?' });
        if (b.cohortId) ctx.kit.needCohort(r, b.cohortId);
        const cohorts = b.cohortId ? [b.cohortId] : D.visibleCohorts(r.user);
        const pts = [];
        for (const c of cohorts)
          for (const s of D.endedOf(c)) {
            const att = ctx.kit.attendanceOf(s.id).filter(a => D.attended(ctx.kit.statusOf(a))).length;
            if (!att) continue;
            const inter = [...D.interactions(s.id).values()].reduce((x, y) => x + y, 0);
            pts.push({ n: att, v: inter / att });
          }
        const by = new Map();
        for (const p of pts) {
          const k = B(p.n);
          (by.get(k) || by.set(k, []).get(k)).push(p.v);
        }
        const order = ['≤8', '9–14', '15–21', '22+'];
        const lr =
          pts.length >= 4
            ? stats.linreg(
                pts.map(p => p.n),
                pts.map(p => p.v),
              )
            : null;
        return {
          buckets: order
            .filter(k => by.has(k))
            .map(k => ({
              bucket: k,
              classes: by.get(k).length,
              perAttendee: stats.round(stats.mean(by.get(k)), 2),
            })),
          slopePerExtraStudent: lr ? stats.round(lr.slope, 3) : null,
          note: lr
            ? 'Negative slope = each extra attendee goes with less participation per head.'
            : 'Fewer than 4 classes with attendees: no slope.',
        };
      },
    );
  },
});
