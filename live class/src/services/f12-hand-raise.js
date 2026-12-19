export default {
  id: 'hand-raise',
  order: 41.5,
  codes: {
    'LC-133': ['B', 'Raise/lower hand'],
    'LC-134': ['B', 'Ordered raised-hand queue'],
    'LC-135': ['B', 'Trainer acknowledges raised hands'],
  },
  init(ctx) {
    const q = sid => ctx.sstate(sid, 'hands', { queue: [] });
    ctx.route('POST', '/api/v1/sessions/:sid/hand/raise', { need: 'member' }, r => {
      const h = q(r.session.id);
      if (!h.queue.find(x => x.userId === r.user.id))
        h.queue.push({ userId: r.user.id, name: r.member.displayName, ts: Date.now() });
      ctx.save();
      ctx.rt.publish(r.session.id, 'hand.queue', { queue: h.queue });
      return { queue: h.queue };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/hand/lower', { need: 'member' }, r => {
      const h = q(r.session.id);
      h.queue = h.queue.filter(x => x.userId !== r.user.id);
      ctx.save();
      ctx.rt.publish(r.session.id, 'hand.queue', { queue: h.queue });
      return { queue: h.queue };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/hand', { need: 'member' }, r => ({
      queue: q(r.session.id).queue,
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/hand/:uid/ack', { need: 'staff' }, r => {
      const h = q(r.session.id);
      h.queue = h.queue.filter(x => x.userId !== r.params.uid);
      ctx.save();
      ctx.rt.publish(r.session.id, 'hand.queue', { queue: h.queue });
      ctx.rt.publish(r.session.id, 'hand.ack', {}, { to: [r.params.uid] });
      return { queue: h.queue };
    });
  },
};
