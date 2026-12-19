// B11-012: speaker-focused layout: one large tile (pin, trainer feature or active speaker) and a strip of the rest (LC-106).
import { multi, sget, prefs11, num } from '../../../lib/b11.js';
import { speakerLayout, resolvePin } from '../../../../frontend/js/shared/room.js';
import { roomIds } from './b11-011-tiles-layout.js';
export default multi({
  id: 'speaker-layout',
  code: 'B11-012',
  group: 'room11',
  order: 4112,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-room-bridge.js',
  limit:
    'TEST IN BROWSER: the large tile must follow pin, then trainer-featured, then active speaker, on both a wide laptop (strip on the right) and a phone (strip along the bottom).',
  closes: {
    'LC-106': [
      'K',
      'Main-tile choice (pin, featured, active) and strip placement are computed and tested on the server; applying it to the video grid needs a browser',
    ],
  },
  name: 'Speaker-focused layout with pin, feature and active-speaker priority',
  summary:
    'Chooses the large tile in this order: the person’s pin, the trainer’s featured speaker, the active speaker. Wide screens get a strip down the right side, narrow screens a strip along the bottom. The number of strip tiles is the person’s choice.',
  actions: [
    sget(
      'My strip size',
      '/api/v1/b11/layout/speaker/pref',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    const P = prefs11(ctx, 'speaker-layout');
    const roles = ['trainer', 'admin', 'student'];
    ctx.route('GET', '/api/v1/b11/layout/speaker/pref', { need: 'any', roles }, r => ({
      result: P.get(r.user.id, { stripMax: 6 }),
    }));
    ctx.route('PUT', '/api/v1/b11/layout/speaker/pref', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { stripMax: 'int:1..12' });
      return { result: P.set(r.user.id, { stripMax: b.stripMax }) };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/layout/speaker', { need: 'member' }, r => {
      const ids = roomIds(ctx, r.session.id);
      const pin = ctx.b11?.pinOf?.(r.session.id, r.user.id) ?? null;
      const featured = ctx.media.state(r.session.id).featured;
      const active = ctx.b11?.activeSpeaker?.(r.session.id) ?? null;
      const p = P.get(r.user.id, { stripMax: 6 });
      return {
        result: speakerLayout(ids, {
          w: num(r.query.w, 1280, 200, 4000),
          h: num(r.query.h, 720, 200, 4000),
          pinned: resolvePin(pin, ids),
          featured,
          active,
          stripMax: p.stripMax,
        }),
      };
    });
  },
});
