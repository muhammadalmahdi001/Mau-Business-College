export default {
  id: 'poll-engine',
  order: 50,
  codes: {
    'LC-181': ['B', 'Create polls during class'],
    'LC-182': ['B', 'Single-choice'],
    'LC-183': ['B', 'Multiple-choice'],
    'LC-184': ['B', 'True/false'],
    'LC-185': ['B', 'Short-answer'],
    'LC-186': [
      'P',
      'Anonymous polls hidden from staff and peers',
      'Server keeps an internal dedupe key linking account to response',
    ],
    'LC-187': ['B', 'Identified responses'],
    'LC-188': ['B', 'Opening and closing times (manual + auto-close timer)'],
    'LC-189': ['B', 'Closed polls immutable (no edits, no late answers)'],
    'LC-199': ['B', 'Assessment setting changes recorded'],
  },
  init(ctx) {
    const P = () => ctx.db.t('polls');
    ctx.polls = {
      get(r, id) {
        const p = P().get(id);
        if (!p || p.sessionId !== r.session.id) throw new ctx.HttpError(404, 'poll_not_found');
        return p;
      },
      visible: (r, p) => ({
        id: p.id,
        title: p.title,
        type: p.type,
        status: p.status,
        anonymous: p.anonymous,
        timed: p.durationSec,
        openedAt: p.openedAt,
        closesAt: p.closesAt,
        options: p.options?.map(o => ({ id: o.id, text: o.text })),
        points: p.points,
        resultsReleased: p.resultsReleased,
      }),
    };
    ctx.route('POST', '/api/v1/sessions/:sid/polls', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        title: 'str:3..300',
        type: 'enum:single|multiple|truefalse|short',
        options: 'arr:..10?',
        anonymous: 'bool?',
        durationSec: 'int:10..3600?',
        correct: 'arr:..10?',
        points: 'int:0..100?',
        randomize: 'bool?',
        shuffleOptions: 'bool?',
        maxAttempts: 'int:1..1?',
        modelAnswer: 'str:0..500?',
      });
      let options =
        b.type === 'truefalse'
          ? [
              { id: 'true', text: 'True' },
              { id: 'false', text: 'False' },
            ]
          : ['single', 'multiple'].includes(b.type)
            ? (b.options || []).map((t, i) => ({ id: 'o' + (i + 1), text: String(t).slice(0, 200) }))
            : null;
      if (['single', 'multiple'].includes(b.type) && options.length < 2)
        throw new ctx.HttpError(400, 'need_at_least_two_options');
      const p = P().insert({
        sessionId: r.session.id,
        title: b.title,
        type: b.type,
        options,
        anonymous: !!b.anonymous,
        durationSec: b.durationSec || null,
        correct: b.correct || null,
        points: b.points ?? 0,
        randomize: !!b.randomize,
        shuffleOptions: !!b.shuffleOptions,
        modelAnswer: b.modelAnswer || null,
        status: 'draft',
        resultsReleased: false,
        createdBy: r.user.id,
      });
      ctx.log.audit(r, 'poll.created', { type: p.type, anonymous: p.anonymous }, p.id);
      return { poll: p };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/polls/:pid/open', { need: 'teaching' }, r => {
      const p = ctx.polls.get(r, r.params.pid);
      if (p.status !== 'draft') throw new ctx.HttpError(409, 'poll_not_draft');
      P().update(p.id, {
        status: 'open',
        openedAt: Date.now(),
        closesAt: p.durationSec ? Date.now() + p.durationSec * 1000 : null,
      });
      ctx.log.audit(r, 'poll.opened', {}, p.id);
      ctx.rt.publish(r.session.id, 'poll.opened', { poll: ctx.polls.visible(r, P().get(p.id)) });
      return { poll: P().get(p.id) };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/polls/:pid/close', { need: 'teaching' }, r => {
      const p = ctx.polls.get(r, r.params.pid);
      if (p.status !== 'open') throw new ctx.HttpError(409, 'poll_not_open');
      ctx.polls.close(p.id, r.user.id);
      return { poll: P().get(p.id) };
    });
    ctx.polls.close = (id, by) => {
      const p = P().get(id);
      if (!p || p.status !== 'open') return;
      P().update(id, { status: 'closed', closedAt: Date.now() });
      ctx.audit.append({
        type: 'poll.closed',
        sessionId: p.sessionId,
        actorId: by || 'system',
        targetId: id,
        payload: {},
      });
      ctx.rt.publish(p.sessionId, 'poll.closed', { id });
    };
    const t = setInterval(() => {
      for (const p of P().where(p => p.status === 'open' && p.closesAt && p.closesAt <= Date.now()))
        ctx.polls.close(p.id, 'system');
    }, 1000);
    t.unref();
    ctx.timers.push(t);
    ctx.route('PATCH', '/api/v1/sessions/:sid/polls/:pid', { need: 'teaching' }, r => {
      const p = ctx.polls.get(r, r.params.pid);
      if (p.status !== 'draft') throw new ctx.HttpError(409, 'closed_or_open_polls_cannot_be_edited');
      const b = ctx.validate(r.body, {
        title: 'str:3..300?',
        anonymous: 'bool?',
        durationSec: 'int:10..3600?',
        points: 'int:0..100?',
      });
      ctx.log.audit(
        r,
        'poll.settings.changed',
        {
          before: { title: p.title, anonymous: p.anonymous, durationSec: p.durationSec, points: p.points },
          after: b,
        },
        p.id,
      );
      return { poll: P().update(p.id, b) };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/polls', { need: 'member' }, r => ({
      polls: P()
        .where(p => p.sessionId === r.session.id && (ctx.rbac.isStaff(r) || p.status !== 'draft'))
        .map(p => (ctx.rbac.isStaff(r) ? p : ctx.polls.visible(r, p))),
    }));
  },
};
