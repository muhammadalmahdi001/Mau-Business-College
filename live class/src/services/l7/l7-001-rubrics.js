// L7-001: rubrics. A trainer builds a rubric (criteria, each with levels worth points), scores each learner against it during or
// after the class, and chooses when learners may see their own result. Competency units and practical work need this; quizzes cannot mark it.
const clean = (ctx, list) => {
  if (!Array.isArray(list) || !list.length || list.length > 12)
    throw new ctx.HttpError(400, 'one_to_twelve_criteria_required');
  return list.map((c, i) => {
    const name = String(c?.name || '')
      .trim()
      .slice(0, 80);
    const levels = (Array.isArray(c?.levels) ? c.levels : []).slice(0, 6).map(l => ({
      label: String(l?.label || '')
        .trim()
        .slice(0, 60),
      points: Number(l?.points),
    }));
    if (!name) throw new ctx.HttpError(400, 'criterion_needs_a_name', { index: i });
    if (
      levels.length < 2 ||
      levels.some(l => !l.label || !Number.isFinite(l.points) || l.points < 0 || l.points > 100)
    )
      throw new ctx.HttpError(400, 'criterion_needs_two_to_six_levels', { index: i });
    return { id: 'c' + (i + 1), name, levels };
  });
};
export const maxPoints = r => r.criteria.reduce((s, c) => s + Math.max(...c.levels.map(l => l.points)), 0);
export const totalOf = (rubric, scores) =>
  rubric.criteria.reduce((s, c) => s + (Number(scores?.[c.id]) || 0), 0);

export default {
  id: 'l7-rubrics',
  order: 7301,
  group: 'l7',
  codes: {
    'L7-001': [
      'B',
      'Rubrics: criteria with levels, scored per learner, released to the learner when the trainer chooses, with a class summary',
    ],
  },
  init(ctx) {
    const R = () => ctx.db.t('l7_rubrics'),
      X = () => ctx.db.t('l7_rubric_scores');
    const mine = r => R().where(x => x.sessionId === r.session.id);
    const get = r => {
      const x = R().get(r.params.rid);
      if (!x || x.sessionId !== r.session.id) throw new ctx.HttpError(404, 'rubric_not_found');
      return x;
    };
    const view = x => ({
      id: x.id,
      title: x.title,
      criteria: x.criteria,
      max: maxPoints(x),
      released: !!x.released,
      createdAt: x.createdAt,
    });
    const students = r => ctx.kit.membersOf(r.session.id, m => m.role === 'student');
    const scoreRow = (x, uid) => X().find(s => s.rubricId === x.id && s.userId === uid);

    ctx.route('POST', '/api/v1/sessions/:sid/l7/rubrics', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, { title: 'str:3..120', criteria: 'arr:1..12' });
      const x = R().insert({
        sessionId: r.session.id,
        title: b.title,
        criteria: clean(ctx, b.criteria),
        released: false,
        createdBy: r.user.id,
        createdAt: Date.now(),
      });
      ctx.log.audit(r, 'l7.rubric.created', { title: b.title, criteria: x.criteria.length }, x.id);
      return { rubric: view(x) };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l7/rubrics', { need: 'staff' }, r => ({
      rubrics: mine(r)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(view),
    }));
    ctx.route('DELETE', '/api/v1/sessions/:sid/l7/rubrics/:rid', { need: 'teaching' }, r => {
      const x = get(r);
      for (const s of X().where(s => s.rubricId === x.id)) X().remove(s.id);
      R().remove(x.id);
      ctx.log.audit(r, 'l7.rubric.deleted', { title: x.title }, x.id);
      return { ok: true };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/l7/rubrics/:rid/scores/:uid', { need: 'teaching' }, r => {
      const x = get(r);
      const b = ctx.validate(r.body, { scores: 'obj', comment: 'str:0..500?' });
      const m = ctx.kit.membersOf(r.session.id, mm => mm.userId === r.params.uid && mm.role === 'student')[0];
      if (!m) throw new ctx.HttpError(404, 'student_not_in_class');
      const scores = {};
      for (const c of x.criteria) {
        if (b.scores[c.id] === undefined || b.scores[c.id] === null || b.scores[c.id] === '') continue;
        const p = Number(b.scores[c.id]);
        if (!c.levels.some(l => l.points === p))
          throw new ctx.HttpError(400, 'points_not_a_level', { criterion: c.id });
        scores[c.id] = p;
      }
      const rec = {
        rubricId: x.id,
        sessionId: r.session.id,
        userId: r.params.uid,
        scores,
        comment: b.comment || '',
        by: r.user.id,
        at: Date.now(),
      };
      const cur = scoreRow(x, r.params.uid);
      if (cur) X().update(cur.id, rec);
      else X().insert(rec);
      ctx.log.audit(r, 'l7.rubric.scored', { rubric: x.id, total: totalOf(x, scores) }, r.params.uid);
      return {
        total: totalOf(x, scores),
        max: maxPoints(x),
        pct: Math.round((1000 * totalOf(x, scores)) / (maxPoints(x) || 1)) / 10,
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l7/rubrics/:rid/scores', { need: 'teaching' }, r => {
      const x = get(r),
        max = maxPoints(x);
      const rows = students(r)
        .map(m => {
          const s = scoreRow(x, m.userId);
          const total = s ? totalOf(x, s.scores) : null;
          return {
            userId: m.userId,
            name: m.displayName,
            scores: s?.scores || {},
            comment: s?.comment || '',
            total,
            pct: total == null ? null : Math.round((1000 * total) / (max || 1)) / 10,
            scored: !!s && Object.keys(s.scores).length === x.criteria.length,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      const done = rows.filter(q => q.scored);
      const byCriterion = x.criteria.map(c => {
        const v = done.map(q => q.scores[c.id]).filter(n => n != null);
        const top = Math.max(...c.levels.map(l => l.points));
        return {
          id: c.id,
          name: c.name,
          average: v.length ? Math.round((100 * v.reduce((a, n) => a + n, 0)) / v.length) / 100 : null,
          top,
          scored: v.length,
        };
      });
      return {
        rubric: view(x),
        rows,
        summary: {
          students: rows.length,
          scored: done.length,
          averagePct: done.length
            ? Math.round((10 * done.reduce((a, q) => a + q.pct, 0)) / done.length) / 10
            : null,
        },
        byCriterion,
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l7/rubrics/:rid/release', { need: 'teaching' }, r => {
      const x = get(r);
      const b = ctx.validate(r.body, { released: 'bool' });
      R().update(x.id, { released: b.released });
      ctx.rt.publish(r.session.id, 'l7.rubric', { id: x.id, released: b.released });
      ctx.log.audit(r, b.released ? 'l7.rubric.released' : 'l7.rubric.withdrawn', { title: x.title }, x.id);
      return { released: b.released };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l7/rubrics/mine', { need: 'member' }, r => ({
      rubrics: mine(r)
        .filter(x => x.released)
        .map(x => {
          const s = scoreRow(x, r.user.id);
          const max = maxPoints(x);
          return {
            id: x.id,
            title: x.title,
            criteria: x.criteria,
            max,
            scores: s?.scores || null,
            comment: s?.comment || '',
            total: s ? totalOf(x, s.scores) : null,
          };
        }),
    }));
  },
};
