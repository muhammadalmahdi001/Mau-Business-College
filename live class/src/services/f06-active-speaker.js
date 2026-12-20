export default {
  id: 'active-speaker',
  order: 35,
  codes: {
    'LC-103': [
      'P',
      'Active-speaker indicator from client-reported speaking state',
      'UI untested in a real browser',
    ],
    'LC-104': ['B', 'Only a boolean/level is shared; no voice analysis or biometrics'],
    'LC-109': ['B', 'Trainer-controlled featured speaker'],
    'LC-108': ['P', 'Pinned speaker preference persisted per user', 'UI untested in a real browser'],
    'LC-105': ['P', 'Video tile layout preference persisted', 'UI untested in a real browser'],
    'LC-106': ['P', 'Speaker-focused layout preference', 'UI untested in a real browser'],
    'LC-107': ['P', 'Gallery layout preference', 'UI untested in a real browser'],
  },
  init(ctx) {
    const speaking = new Map();
    ctx.route('POST', '/api/v1/sessions/:sid/media/speaking', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { speaking: 'bool' });
      const set = speaking.get(r.session.id) || new Set();
      b.speaking ? set.add(r.user.id) : set.delete(r.user.id);
      speaking.set(r.session.id, set);
      ctx.rt.publish(r.session.id, 'speaker.active', { userId: r.user.id, speaking: b.speaking });
      return { ok: true };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/media/featured', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { userId: 'str:1..64?' });
      ctx.media.state(r.session.id).featured = b.userId || null;
      ctx.save();
      ctx.rt.publish(r.session.id, 'speaker.featured', { userId: b.userId || null });
      return { featured: b.userId || null };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/layout/me', { need: 'member' }, r => ({
      layout: ctx.db.t('layout_prefs').find(l => l.sessionId === r.session.id && l.userId === r.user.id) || {
        mode: 'gallery',
        pinned: null,
      },
      featured: ctx.media.state(r.session.id).featured,
    }));
    ctx.route('PUT', '/api/v1/sessions/:sid/layout/me', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { mode: 'enum:gallery|speaker|tiles', pinned: 'str:1..64?' });
      const t = ctx.db.t('layout_prefs');
      const cur = t.find(l => l.sessionId === r.session.id && l.userId === r.user.id);
      return {
        layout: cur
          ? t.update(cur.id, { mode: b.mode, pinned: b.pinned || null })
          : t.insert({ sessionId: r.session.id, userId: r.user.id, mode: b.mode, pinned: b.pinned || null }),
      };
    });
  },
};
