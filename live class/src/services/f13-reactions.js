export default {
  id: 'reactions',
  order: 42,
  codes: {
    'LC-146': ['B', 'Reactions from an institution-approved emoji set'],
    'LC-147': ['B', 'Nonverbal feedback (slower/faster/break/agree) with rolling aggregate'],
  },
  init(ctx) {
    const SET = ['👍', '👏', '❓', '✅', '❌', '🙂'];
    const FB = ['slower', 'faster', 'break', 'agree', 'confused'];
    const fb = new Map();
    ctx.route('POST', '/api/v1/sessions/:sid/reactions', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { emoji: 'str:1..8' });
      if (!SET.includes(b.emoji)) throw new ctx.HttpError(400, 'emoji_not_approved', { approved: SET });
      ctx.rt.publish(r.session.id, 'reaction', { userId: r.user.id, emoji: b.emoji });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/reactions/approved', { need: 'any' }, () => ({ emoji: SET, feedback: FB }));
    ctx.route('POST', '/api/v1/sessions/:sid/feedback-signal', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { signal: 'str:1..12' });
      if (!FB.includes(b.signal)) throw new ctx.HttpError(400, 'signal_not_allowed');
      const m = fb.get(r.session.id) || new Map();
      m.set(r.user.id, { signal: b.signal, ts: Date.now() });
      fb.set(r.session.id, m);
      const counts = {};
      for (const v of m.values())
        if (Date.now() - v.ts < 90000) counts[v.signal] = (counts[v.signal] || 0) + 1;
      ctx.rt.publish(r.session.id, 'feedback.counts', { counts }, { staffOnly: true });
      return { counts };
    });
  },
};
