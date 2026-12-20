export default {
  id: 'timer-agenda',
  order: 45,
  codes: {
    'LC-174': ['B', 'Class timer'],
    'LC-175': ['B', 'Timed activities driven from agenda items'],
    'LC-176': ['B', 'Visible class agenda'],
  },
  init(ctx) {
    const tm = sid => ctx.sstate(sid, 'timer', { label: '', endsAt: null });
    const ag = sid => ctx.sstate(sid, 'agenda', { items: [], currentId: null });
    const startTimer = (r, label, minutes) => {
      const t = tm(r.session.id);
      t.label = label;
      t.endsAt = Date.now() + minutes * 60000;
      ctx.save();
      ctx.rt.publish(r.session.id, 'timer.state', t);
      return t;
    };
    ctx.route('POST', '/api/v1/sessions/:sid/timer/start', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { minutes: 'num:0.1..240', label: 'str:0..60?' });
      return startTimer(r, b.label || 'Timer', b.minutes);
    });
    ctx.route('POST', '/api/v1/sessions/:sid/timer/stop', { need: 'staff' }, r => {
      const t = tm(r.session.id);
      t.endsAt = null;
      ctx.save();
      ctx.rt.publish(r.session.id, 'timer.state', t);
      return t;
    });
    ctx.route('GET', '/api/v1/sessions/:sid/timer', { need: 'member' }, r => ({
      ...tm(r.session.id),
      now: Date.now(),
    }));
    ctx.route('PUT', '/api/v1/sessions/:sid/agenda', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { items: 'arr:..30' });
      const a = ag(r.session.id);
      a.items = b.items.map((x, i) => ({
        id: 'a' + (i + 1),
        title: String(x.title || '').slice(0, 100),
        minutes: Math.max(1, Math.min(240, +x.minutes || 5)),
        done: !!x.done,
      }));
      ctx.save();
      ctx.rt.publish(r.session.id, 'agenda.state', a);
      return a;
    });
    ctx.route('GET', '/api/v1/sessions/:sid/agenda', { need: 'access' }, r => ag(r.session.id));
    ctx.route('POST', '/api/v1/sessions/:sid/agenda/:id/start', { need: 'staff' }, r => {
      const a = ag(r.session.id);
      const it = a.items.find(x => x.id === r.params.id);
      if (!it) throw new ctx.HttpError(404, 'agenda_item_not_found');
      a.currentId = it.id;
      ctx.save();
      ctx.rt.publish(r.session.id, 'agenda.state', a);
      return { agenda: a, timer: startTimer(r, it.title, it.minutes) };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/agenda/:id/done', { need: 'staff' }, r => {
      const a = ag(r.session.id);
      const it = a.items.find(x => x.id === r.params.id);
      if (!it) throw new ctx.HttpError(404, 'agenda_item_not_found');
      it.done = true;
      ctx.save();
      ctx.rt.publish(r.session.id, 'agenda.state', a);
      return a;
    });
  },
};
