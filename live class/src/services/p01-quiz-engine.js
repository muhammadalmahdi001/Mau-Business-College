export default {
  id: 'quiz-engine',
  order: 51.5,
  codes: {
    'LC-192': ['B', 'Quick knowledge check with instant feedback'],
    'LC-193': ['B', 'Timed quizzes with server-enforced deadline'],
    'LC-425': ['B', 'Quiz progress autosaved and auto-submitted at the deadline after interruptions'],
  },
  init(ctx) {
    const Q = () => ctx.db.t('quizzes'),
      A = () => ctx.db.t('quiz_attempts');
    const seeded = (arr, seed) => {
      let h = 0;
      for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        h = (h * 1664525 + 1013904223) >>> 0;
        const j = h % (i + 1);
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };
    const get = (r, id) => {
      const q = Q().get(id);
      if (!q || q.sessionId !== r.session.id) throw new ctx.HttpError(404, 'quiz_not_found');
      return q;
    };
    const score = (q, answers) =>
      q.questions.reduce((s, x) => {
        const a = []
          .concat(answers?.[x.id] ?? [])
          .map(String)
          .sort()
          .join('|');
        return s + (a === x.correct.map(String).sort().join('|') ? x.points : 0);
      }, 0);
    const finish = (at, q, auto) => {
      if (at.submittedAt) return at;
      return A().update(at.id, {
        submittedAt: Date.now(),
        auto: !!auto,
        score: score(q, at.answers),
        max: q.questions.reduce((s, x) => s + x.points, 0),
      });
    };
    const mk = (r, b, kind) => {
      const qs = b.questions.map((x, i) => {
        const type = x.type || 'single';
        const options =
          type === 'truefalse'
            ? [
                { id: 'true', text: 'True' },
                { id: 'false', text: 'False' },
              ]
            : (x.options || []).map((t, j) => ({ id: 'o' + (j + 1), text: String(t).slice(0, 200) }));
        if (options.length < 2 || !(x.correct || []).length)
          throw new ctx.HttpError(400, 'question_needs_options_and_correct', { index: i });
        return {
          id: 'q' + (i + 1),
          text: String(x.text || '').slice(0, 300),
          type,
          options,
          correct: x.correct.map(String),
          points: Math.max(0, Math.min(100, +x.points || 1)),
        };
      });
      return Q().insert({
        sessionId: r.session.id,
        title: b.title,
        kind,
        questions: qs,
        timeLimitSec: b.timeLimitSec || null,
        status: kind === 'quick' ? 'open' : 'draft',
        shuffle: b.shuffle !== false,
        createdBy: r.user.id,
      });
    };
    ctx.route('POST', '/api/v1/sessions/:sid/quizzes', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        title: 'str:3..200',
        questions: 'arr:1..50',
        timeLimitSec: 'int:10..7200?',
        shuffle: 'bool?',
      });
      const q = mk(r, b, 'quiz');
      try {
        ctx.log.audit(
          r,
          'quiz.created',
          { questions: q.questions.length, timeLimitSec: q.timeLimitSec },
          q.id,
        );
      } catch (e) {
        ctx.db.t('quizzes').remove(q.id);
        throw e;
      }
      return { quiz: q };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/quick-check', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        text: 'str:3..300',
        type: 'enum:single|multiple|truefalse?',
        options: 'arr:..6?',
        correct: 'arr:1..6',
      });
      const q = mk(r, { title: 'Quick check', questions: [b], timeLimitSec: 60 }, 'quick');
      ctx.log.audit(r, 'quiz.opened', { kind: 'quick' }, q.id);
      ctx.rt.publish(r.session.id, 'quiz.opened', { id: q.id, kind: 'quick' });
      return { quiz: q };
    });
    for (const [verb, to] of [
      ['open', 'open'],
      ['close', 'closed'],
    ])
      ctx.route('POST', `/api/v1/sessions/:sid/quizzes/:qid/${verb}`, { need: 'teaching' }, r => {
        const q = get(r, r.params.qid);
        if (verb === 'open' && q.status !== 'draft') throw new ctx.HttpError(409, 'quiz_not_draft');
        if (verb === 'close' && q.status !== 'open') throw new ctx.HttpError(409, 'quiz_not_open');
        Q().update(q.id, {
          status: to,
          ...(verb === 'open' ? { openedAt: Date.now() } : { closedAt: Date.now() }),
        });
        if (verb === 'close')
          for (const at of A().where(a => a.quizId === q.id && !a.submittedAt)) finish(at, q, true);
        ctx.log.audit(r, 'quiz.' + (verb === 'open' ? 'opened' : 'closed'), {}, q.id);
        ctx.rt.publish(r.session.id, 'quiz.' + (verb === 'open' ? 'opened' : 'closed'), {
          id: q.id,
          kind: q.kind,
        });
        return { quiz: Q().get(q.id) };
      });
    ctx.route('GET', '/api/v1/sessions/:sid/quizzes', { need: 'member' }, r => ({
      quizzes: Q()
        .where(
          q =>
            q.sessionId === r.session.id &&
            (ctx.rbac.isStaff(r) || r.access.relation === 'assessor' || q.status !== 'draft'),
        )
        .map(q => ({
          id: q.id,
          title: q.title,
          kind: q.kind,
          status: q.status,
          timeLimitSec: q.timeLimitSec,
          questions: q.questions.length,
          mine: A().find(a => a.quizId === q.id && a.userId === r.user.id)
            ? { submitted: !!A().find(a => a.quizId === q.id && a.userId === r.user.id).submittedAt }
            : null,
        })),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/quizzes/:qid/begin', { need: 'member' }, r => {
      const q = get(r, r.params.qid);
      if (q.status !== 'open') throw new ctx.HttpError(409, 'quiz_not_open');
      let at = A().find(a => a.quizId === q.id && a.userId === r.user.id);
      if (!at)
        at = A().insert({
          quizId: q.id,
          sessionId: q.sessionId,
          userId: r.user.id,
          startedAt: Date.now(),
          deadline: q.timeLimitSec
            ? Date.now() + q.timeLimitSec * 1000 * (ctx.b7?.accommodationFactor?.(r.user.id) || 1)
            : null,
          answers: {},
          submittedAt: null,
        }); /* B7-035: approved extra-time factor */
      let qs = q.shuffle ? seeded(q.questions, r.user.id + q.id) : q.questions;
      qs = qs.map(x => ({
        id: x.id,
        text: x.text,
        type: x.type,
        points: x.points,
        options: q.shuffle ? seeded(x.options, r.user.id + x.id) : x.options,
      }));
      return {
        attemptId: at.id,
        deadline: at.deadline,
        submitted: !!at.submittedAt,
        answers: at.answers,
        questions: qs,
        serverNow: Date.now(),
      };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/quizzes/:qid/progress', { need: 'member' }, r => {
      const q = get(r, r.params.qid);
      const at = A().find(a => a.quizId === q.id && a.userId === r.user.id);
      if (!at || at.submittedAt) throw new ctx.HttpError(409, 'no_active_attempt');
      if (at.deadline && Date.now() > at.deadline + 5000) throw new ctx.HttpError(410, 'deadline_passed');
      const b = ctx.validate(r.body, { answers: 'obj' });
      A().update(at.id, { answers: b.answers });
      return { saved: true };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/quizzes/:qid/submit', { need: 'member' }, r => {
      const q = get(r, r.params.qid);
      const at = A().find(a => a.quizId === q.id && a.userId === r.user.id);
      if (!at) throw new ctx.HttpError(409, 'not_started');
      if (at.submittedAt)
        return { duplicate: true, receipt: at.receipt, score: q.kind === 'quick' ? at.score : undefined };
      const b = ctx.validate(r.body, { answers: 'obj' });
      const late = at.deadline && Date.now() > at.deadline + 5000;
      A().update(at.id, { answers: late ? at.answers : b.answers });
      const done = finish(A().get(at.id), q, late);
      const receipt = 'QZ-' + at.id.slice(-6).toUpperCase();
      A().update(at.id, { receipt });
      ctx.audit.append({
        type: 'quiz.submitted',
        sessionId: q.sessionId,
        actorId: r.user.id,
        actorRole: r.access.relation,
        targetId: q.id,
        payload: { receipt, late: !!late },
      });
      return {
        receipt,
        late: !!late,
        ...(q.kind === 'quick' ? { score: done.score, max: done.max, correct: q.questions[0].correct } : {}),
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/quizzes/:qid/results', { need: 'teaching' }, r => {
      const q = get(r, r.params.qid);
      return {
        quiz: { id: q.id, title: q.title },
        attempts: A()
          .where(a => a.quizId === q.id)
          .map(a => ({
            userId: a.userId,
            name: ctx.db.t('users').get(a.userId)?.name,
            score: a.score ?? null,
            max: a.max ?? null,
            submittedAt: a.submittedAt,
            auto: !!a.auto,
          })),
      };
    });
    const t = setInterval(() => {
      for (const at of A().where(a => !a.submittedAt && a.deadline && Date.now() > a.deadline + 5000))
        finish(at, Q().get(at.quizId), true);
    }, 2000);
    t.unref();
    ctx.timers.push(t);
  },
};
