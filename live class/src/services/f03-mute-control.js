export default {
  id: 'mute-control',
  order: 32,
  codes: {
    'LC-099': ['B', 'Trainer mutes participants (server flag + forced-mute event)'],
    'LC-098': [
      'P',
      'Participants mute/unmute themselves (UI) within granted permission',
      'UI untested in a real browser',
    ],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/media/mute/:uid', { need: 'staff' }, r => {
      const s = ctx.media.state(r.session.id);
      s.perms[r.params.uid] = { ...s.perms[r.params.uid], mic: false };
      ctx.save();
      ctx.rt.publish(r.session.id, 'media.forceMute', { userId: r.params.uid });
      ctx.log.audit(r, 'media.mute', {}, r.params.uid);
      return { ok: true };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/media/mute-all', { need: 'staff' }, r => {
      const s = ctx.media.state(r.session.id);
      s.micPolicy = 'hand_only';
      ctx.save();
      ctx.rt.publish(r.session.id, 'media.policy', { micPolicy: 'hand_only' });
      ctx.rt.publish(r.session.id, 'media.forceMute', { all: true });
      ctx.log.audit(r, 'media.mute_all', {});
      return { ok: true };
    });
  },
};
