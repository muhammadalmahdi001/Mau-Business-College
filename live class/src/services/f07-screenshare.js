export default {
  id: 'screenshare',
  order: 36,
  codes: {
    'LC-153': ['B', 'Screen sharing restricted to authorised roles/permission'],
    'LC-152': ['B', 'Trainer can stop an active share'],
    'LC-151': [
      'P',
      'Persistent sharing indicator state broadcast to everyone',
      'UI untested in a real browser',
    ],
    'LC-150': [
      'P',
      'Explicit permission via browser getDisplayMedia prompt',
      'Enforced by browser, not server',
    ],
    'LC-148': ['P', 'Class-wide screen sharing state and relay', 'Media path is P2P mesh; untested at 21'],
    'LC-149': ['P', 'Window/tab share via browser picker', 'Depends on browser'],
  },
  init(ctx) {
    const st = sid => ctx.sstate(sid, 'screenshare', { by: null, since: null });
    ctx.route('POST', '/api/v1/sessions/:sid/screenshare/start', { need: 'member' }, r => {
      if (!ctx.media.can(r.session.id, r.user.id, r.access.relation, 'screen'))
        throw new ctx.HttpError(403, 'screen_share_not_permitted');
      const s = st(r.session.id);
      if (s.by && s.by !== r.user.id) throw new ctx.HttpError(409, 'another_share_active');
      s.by = r.user.id;
      s.since = Date.now();
      ctx.save();
      ctx.rt.publish(r.session.id, 'screenshare.state', {
        by: r.user.id,
        name: r.member.displayName,
        active: true,
      });
      ctx.log.audit(r, 'screenshare.start', {});
      return s;
    });
    ctx.route('POST', '/api/v1/sessions/:sid/screenshare/stop', { need: 'member' }, r => {
      const s = st(r.session.id);
      if (!s.by) return { ok: true };
      if (s.by !== r.user.id && !ctx.rbac.isStaff(r)) throw new ctx.HttpError(403, 'only_sharer_or_staff');
      const who = s.by;
      s.by = null;
      s.since = null;
      ctx.save();
      ctx.rt.publish(r.session.id, 'screenshare.state', { by: null, active: false, stoppedBy: r.user.id });
      ctx.log.audit(r, 'screenshare.stop', { sharer: who });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/screenshare', { need: 'member' }, r => st(r.session.id));
  },
};
