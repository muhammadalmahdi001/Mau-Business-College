export default {
  id: 'outcomes-notes',
  order: 46,
  codes: {
    'LC-177': ['B', 'Learning-outcome checklist ticked by trainer, visible to class'],
    'LC-178': ['B', 'Private trainer notes never exposed to students'],
    'LC-342': ['B', 'Private notes readable only by their author'],
    'LC-179': ['B', 'Approved shared notes with optimistic version check'],
  },
  init(ctx) {
    const oc = r => ctx.sstate(r.session.id, 'outcomes', () => ({ done: [] }));
    const sn = sid => ctx.sstate(sid, 'sharednotes', { text: '', version: 0 });
    ctx.route('GET', '/api/v1/sessions/:sid/outcomes', { need: 'access' }, r => ({
      outcomes: r.cls.outcomes.map((t, i) => ({ index: i, text: t, done: oc(r).done.includes(i) })),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/outcomes/:i/toggle', { need: 'staff' }, r => {
      const o = oc(r),
        i = +r.params.i;
      if (!(i >= 0 && i < r.cls.outcomes.length)) throw new ctx.HttpError(404, 'outcome_not_found');
      o.done = o.done.includes(i) ? o.done.filter(x => x !== i) : [...o.done, i];
      ctx.save();
      ctx.rt.publish(r.session.id, 'outcomes.state', { done: o.done });
      return { done: o.done };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/notes/private', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { text: 'str:0..10000' });
      const t = ctx.db.t('private_notes');
      const cur = t.find(n => n.sessionId === r.session.id && n.userId === r.user.id);
      return {
        saved: !!(cur
          ? t.update(cur.id, { text: b.text, updatedAt: Date.now() })
          : t.insert({ sessionId: r.session.id, userId: r.user.id, text: b.text })),
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/notes/private', { need: 'teaching' }, r => ({
      text:
        ctx.db.t('private_notes').find(n => n.sessionId === r.session.id && n.userId === r.user.id)?.text ||
        '',
    }));
    ctx.route('PUT', '/api/v1/sessions/:sid/notes/shared', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { text: 'str:0..20000', version: 'int:0..1000000' });
      const s = sn(r.session.id);
      if (b.version !== s.version) throw new ctx.HttpError(409, 'version_conflict', { current: s.version });
      s.text = b.text;
      s.version++;
      ctx.save();
      ctx.rt.publish(r.session.id, 'notes.shared', s);
      return s;
    });
    ctx.route('GET', '/api/v1/sessions/:sid/notes/shared', { need: 'access' }, r => sn(r.session.id));
  },
};
