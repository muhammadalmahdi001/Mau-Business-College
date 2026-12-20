export default {
  id: 'poll-submit',
  order: 51,
  codes: {
    'LC-198': ['B', 'Server-side submission timestamps'],
    'LC-200': ['B', 'Duplicate submissions rejected for single-attempt polls'],
    'LC-201': ['B', 'Idempotent submissions survive retries after network failure'],
    'LC-202': ['B', 'Submission receipt returned'],
    'LC-196': ['B', 'Automatic scoring of objective questions'],
    'LC-194': ['B', 'Question order randomised per participant when enabled'],
    'LC-195': ['B', 'Answer-option randomisation per participant (seeded)'],
  },
  init(ctx) {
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
    const score = (p, ans) => {
      if (!p.correct || !['single', 'multiple', 'truefalse'].includes(p.type)) return null;
      const a = [].concat(ans).map(String).sort().join('|'),
        c = p.correct.map(String).sort().join('|');
      return a === c ? p.points : 0;
    };
    ctx.route('GET', '/api/v1/sessions/:sid/polls/:pid/view', { need: 'member' }, r => {
      const p = ctx.polls.get(r, r.params.pid);
      if (p.status === 'draft' && !ctx.rbac.isStaff(r)) throw new ctx.HttpError(404, 'poll_not_found');
      const v = ctx.polls.visible(r, p);
      if (p.shuffleOptions && v.options) v.options = seeded(v.options, r.user.id + p.id);
      return {
        poll: v,
        mine: ctx.db
          .t('poll_responses')
          .find(x => x.pollId === p.id && (x.userId === r.user.id || x.anonKey === r.user.id)),
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/polls/:pid/submit', { need: 'member' }, r => {
      const p = ctx.polls.get(r, r.params.pid);
      if (r.member.state === 'suspended') throw new ctx.HttpError(403, 'suspended');
      if (p.status !== 'open') throw new ctx.HttpError(409, 'poll_not_open');
      const b = ctx.validate(r.body, {
        answer: 'str:0..1000?',
        choices: 'arr:..10?',
        clientToken: 'str:8..64?',
      });
      const T = ctx.db.t('poll_responses');
      const prior = T.find(x => x.pollId === p.id && (x.userId === r.user.id || x.anonKey === r.user.id));
      if (prior) {
        if (b.clientToken && prior.clientToken === b.clientToken)
          return { receipt: prior.receipt, duplicate: true };
        throw new ctx.HttpError(409, 'already_submitted');
      }
      if (['single', 'truefalse'].includes(p.type) && (b.choices || []).length !== 1)
        throw new ctx.HttpError(400, 'exactly_one_choice_required');
      if (p.type === 'short' && !b.answer) throw new ctx.HttpError(400, 'answer_required');
      const valid = (p.options || []).map(o => o.id);
      if ((b.choices || []).some(c => !valid.includes(c))) throw new ctx.HttpError(400, 'invalid_choice');
      const receipt =
        'RCP-' +
        Date.now().toString(36).toUpperCase() +
        '-' +
        Math.random().toString(36).slice(2, 6).toUpperCase();
      const sc = score(p, b.choices || []);
      T.insert({
        pollId: p.id,
        sessionId: r.session.id,
        userId: p.anonymous ? null : r.user.id,
        voterHash: undefined,
        choices: b.choices || [],
        answer: b.answer || null,
        score: sc,
        receipt,
        clientToken: b.clientToken || null,
        submittedAt: Date.now(),
        ...(p.anonymous ? { anonKey: r.user.id } : {}),
      });
      ctx.audit.append({
        type: 'poll.submitted',
        sessionId: r.session.id,
        actorId: p.anonymous ? 'anonymous' : r.user.id,
        actorRole: r.access.relation,
        targetId: p.id,
        payload: { receipt },
      });
      ctx.rt.publish(
        r.session.id,
        'poll.count',
        { id: p.id, count: T.count(x => x.pollId === p.id) },
        { staffOnly: true },
      );
      return { receipt, submittedAt: Date.now() };
    });
  },
};
