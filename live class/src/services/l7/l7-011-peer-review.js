// L7-011: peer review. Learners write a short answer, each is then given to other learners to rate against criteria the
// trainer set, and the author later receives the ratings without knowing who gave them. It teaches by making learners
// judge work, and it spreads the marking load. Reviewers are assigned in a rotation so nobody reviews themselves and
// everyone reviews and is reviewed the same number of times.
const MAX_TEXT = 2000;
const avg = a => (a.length ? Math.round((100 * a.reduce((s, n) => s + n, 0)) / a.length) / 100 : null);

export default {
  id: 'l7-peer-review',
  order: 7311,
  group: 'l7',
  codes: {
    'L7-011': [
      'B',
      'Peer review: write, get assigned classmates’ work by rotation, rate against criteria, release anonymous feedback',
    ],
  },
  init(ctx) {
    const A = () => ctx.db.t('l7_peer'),
      W = () => ctx.db.t('l7_peer_work'),
      V = () => ctx.db.t('l7_peer_reviews');
    const get = r => {
      const a = A().get(r.params.pid);
      if (!a || a.sessionId !== r.session.id) throw new ctx.HttpError(404, 'activity_not_found');
      return a;
    };
    const staff = r => ctx.rbac.isStaff(r);
    const view = (a, r) => ({
      id: a.id,
      title: a.title,
      prompt: a.prompt,
      criteria: a.criteria,
      reviewsEach: a.reviewsEach,
      status: a.status,
      createdAt: a.createdAt,
      submitted: W().where(w => w.activityId === a.id).length,
      mineSubmitted: !!W().find(w => w.activityId === a.id && w.userId === r.user.id),
    });

    ctx.route('POST', '/api/v1/sessions/:sid/l7/peer', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        title: 'str:3..100',
        prompt: 'str:5..600',
        criteria: 'arr:1..5',
        reviewsEach: 'int:1..3?',
      });
      const criteria = b.criteria
        .map((n, i) => ({ id: 'c' + (i + 1), name: String(n).trim().slice(0, 80) }))
        .filter(c => c.name);
      if (!criteria.length) throw new ctx.HttpError(400, 'criteria_required');
      const a = A().insert({
        sessionId: r.session.id,
        title: b.title,
        prompt: b.prompt,
        criteria,
        reviewsEach: b.reviewsEach || 2,
        status: 'writing',
        createdBy: r.user.id,
        createdAt: Date.now(),
      });
      ctx.log.audit(r, 'l7.peer.created', { title: b.title }, a.id);
      ctx.rt.publish(r.session.id, 'l7.peer', { id: a.id, status: a.status });
      return { activity: view(a, r) };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l7/peer', { need: 'access' }, r => ({
      activities: A()
        .where(a => a.sessionId === r.session.id)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(a => view(a, r)),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/l7/peer/:pid/submit', { need: 'member' }, r => {
      const a = get(r);
      const b = ctx.validate(r.body, { text: `str:5..${MAX_TEXT}` });
      if (r.user.role !== 'student') throw new ctx.HttpError(403, 'students_only');
      if (a.status !== 'writing') throw new ctx.HttpError(409, 'writing_is_closed');
      if (r.member.state === 'suspended') throw new ctx.HttpError(403, 'suspended');
      const cur = W().find(w => w.activityId === a.id && w.userId === r.user.id);
      if (cur) W().update(cur.id, { text: b.text, at: Date.now() });
      else W().insert({ activityId: a.id, userId: r.user.id, text: b.text, at: Date.now() });
      return { saved: true, replaced: !!cur };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l7/peer/:pid/start-review', { need: 'teaching' }, r => {
      const a = get(r);
      if (a.status !== 'writing') throw new ctx.HttpError(409, 'already_started');
      const work = W()
        .where(w => w.activityId === a.id)
        .sort((x, y) => x.at - y.at);
      const k = Math.min(a.reviewsEach, work.length - 1);
      if (work.length < 3 || k < 1)
        throw new ctx.HttpError(409, 'need_three_submissions', { have: work.length });
      for (let i = 0; i < work.length; i++)
        for (let j = 1; j <= k; j++)
          V().insert({
            activityId: a.id,
            workId: work[(i + j) % work.length].id,
            reviewerId: work[i].userId,
            done: false,
          });
      A().update(a.id, { status: 'reviewing', reviewsEach: k });
      ctx.log.audit(r, 'l7.peer.review_started', { work: work.length, each: k }, a.id);
      ctx.rt.publish(r.session.id, 'l7.peer', { id: a.id, status: 'reviewing' });
      return { assigned: work.length * k, reviewsEach: k, submissions: work.length };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l7/peer/:pid/mine', { need: 'member' }, r => {
      const a = get(r);
      const todo = V()
        .where(v => v.activityId === a.id && v.reviewerId === r.user.id)
        .map((v, i) => ({
          id: v.id,
          label: 'Answer ' + (i + 1),
          text: W().get(v.workId)?.text || '',
          done: v.done,
          scores: v.scores || null,
          comment: v.comment || '',
        }));
      const own = W().find(w => w.activityId === a.id && w.userId === r.user.id);
      return { activity: view(a, r), own: own?.text || null, toReview: a.status === 'writing' ? [] : todo };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l7/peer/:pid/review/:rid', { need: 'member' }, r => {
      const a = get(r);
      const b = ctx.validate(r.body, { scores: 'obj', comment: 'str:0..500?' });
      if (a.status !== 'reviewing') throw new ctx.HttpError(409, 'not_reviewing');
      const v = V().get(r.params.rid);
      if (!v || v.activityId !== a.id || v.reviewerId !== r.user.id)
        throw new ctx.HttpError(404, 'review_not_found');
      const scores = {};
      for (const c of a.criteria) {
        const n = Number(b.scores[c.id]);
        if (!Number.isInteger(n) || n < 1 || n > 4)
          throw new ctx.HttpError(400, 'score_one_to_four', { criterion: c.id });
        scores[c.id] = n;
      }
      V().update(v.id, { scores, comment: b.comment || '', done: true, at: Date.now() });
      return { done: true };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l7/peer/:pid/release', { need: 'teaching' }, r => {
      const a = get(r);
      if (a.status !== 'reviewing') throw new ctx.HttpError(409, 'not_reviewing');
      const all = V().where(v => v.activityId === a.id);
      const open = all.filter(v => !v.done).length;
      A().update(a.id, { status: 'released', releasedAt: Date.now() });
      ctx.log.audit(r, 'l7.peer.released', { unfinished: open }, a.id);
      ctx.rt.publish(r.session.id, 'l7.peer', { id: a.id, status: 'released' });
      return { released: true, unfinishedReviews: open };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l7/peer/:pid/feedback', { need: 'member' }, r => {
      const a = get(r);
      if (a.status !== 'released') return { released: false, reviews: [] };
      const w = W().find(x => x.activityId === a.id && x.userId === r.user.id);
      const got = w ? V().where(v => v.workId === w.id && v.done) : [];
      return {
        released: true,
        criteria: a.criteria,
        text: w?.text || null,
        reviews: got.map((v, i) => ({ label: 'Reviewer ' + (i + 1), scores: v.scores, comment: v.comment })),
        average: avg(got.flatMap(v => Object.values(v.scores))),
        given: V().where(v => v.activityId === a.id && v.reviewerId === r.user.id && v.done).length,
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l7/peer/:pid/overview', { need: 'teaching' }, r => {
      const a = get(r);
      const work = W().where(w => w.activityId === a.id);
      const rev = V().where(v => v.activityId === a.id);
      const rows = work.map(w => {
        const got = rev.filter(v => v.workId === w.id && v.done);
        const gave = rev.filter(v => v.reviewerId === w.userId);
        return {
          userId: w.userId,
          name: ctx.kit.userName(w.userId),
          words: w.text.split(/\s+/).filter(Boolean).length,
          given: gave.filter(v => v.done).length,
          toGive: gave.length,
          received: got.length,
          average: avg(got.flatMap(v => Object.values(v.scores))),
          spread:
            got.length > 1
              ? Math.max(...got.map(v => avg(Object.values(v.scores)))) -
                Math.min(...got.map(v => avg(Object.values(v.scores))))
              : null,
        };
      });
      const roster = ctx.kit.membersOf(r.session.id, m => m.role === 'student');
      return {
        activity: view(a, r),
        notSubmitted: roster.filter(m => !work.some(w => w.userId === m.userId)).map(m => m.displayName),
        reviewsDone: rev.filter(v => v.done).length,
        reviewsTotal: rev.length,
        rows,
      };
    });
  },
};
