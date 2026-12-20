export default {
  id: 'media-permissions',
  order: 30,
  codes: {
    'LC-100': ['B', 'Trainer-controlled microphone/camera/screen permissions per participant'],
    'LC-387': [
      'P',
      'Publishing rights enforced by inspecting SDP at the signaling relay',
      'Mesh P2P without SFU: cannot stop a modified browser from sending media to an already-connected peer',
    ],
    'LC-102': ['B', 'Trainer camera policy (free | off)'],
    'LC-136': ['B', 'Grant/revoke speaking permission'],
  },
  init(ctx) {
    const st = sid =>
      ctx.sstate(sid, 'media', { perms: {}, micPolicy: 'open', camPolicy: 'free', featured: null });
    ctx.media = {
      state: st,
      can(sid, userId, rel, kind) {
        if (['lead', 'co', 'admin'].includes(rel)) return true;
        const s = st(sid);
        const p = s.perms[userId]?.[kind];
        if (p !== undefined) return p;
        return kind === 'mic' ? s.micPolicy === 'open' : kind === 'cam' ? s.camPolicy === 'free' : false;
      },
    };
    const view = (r, uid) => ({
      mic: ctx.media.can(r.session.id, uid, uid === r.user.id ? r.access.relation : 'student', 'mic'),
      cam: ctx.media.can(r.session.id, uid, uid === r.user.id ? r.access.relation : 'student', 'cam'),
      screen: ctx.media.can(r.session.id, uid, uid === r.user.id ? r.access.relation : 'student', 'screen'),
    });
    ctx.route('GET', '/api/v1/sessions/:sid/media/permissions', { need: 'member' }, r => ({
      me: view(r, r.user.id),
      micPolicy: st(r.session.id).micPolicy,
      camPolicy: st(r.session.id).camPolicy,
    }));
    ctx.route('PUT', '/api/v1/sessions/:sid/media/permissions/:uid', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { mic: 'bool?', cam: 'bool?', screen: 'bool?' });
      const s = st(r.session.id);
      s.perms[r.params.uid] = { ...s.perms[r.params.uid], ...b };
      ctx.save();
      ctx.rt.publish(r.session.id, 'media.permissions', { userId: r.params.uid, ...s.perms[r.params.uid] });
      ctx.log.audit(r, 'permission.changed', b, r.params.uid);
      return { perms: s.perms[r.params.uid] };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/media/policy', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { micPolicy: 'enum:open|hand_only?', camPolicy: 'enum:free|off?' });
      Object.assign(st(r.session.id), b);
      ctx.save();
      ctx.rt.publish(r.session.id, 'media.policy', b);
      ctx.log.audit(r, 'permission.policy', b);
      return b;
    });
    for (const [verb, val] of [
      ['grant', true],
      ['revoke', false],
    ])
      ctx.route('POST', `/api/v1/sessions/:sid/speaking/:uid/${verb}`, { need: 'staff' }, r => {
        const s = st(r.session.id);
        s.perms[r.params.uid] = { ...s.perms[r.params.uid], mic: val };
        ctx.save();
        ctx.rt.publish(r.session.id, 'media.permissions', {
          userId: r.params.uid,
          ...s.perms[r.params.uid],
          speaking: val,
        });
        ctx.log.audit(r, 'speaking.' + verb, {}, r.params.uid);
        return { ok: true };
      });
  },
};
