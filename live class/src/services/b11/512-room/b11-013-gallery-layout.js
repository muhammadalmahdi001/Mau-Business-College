// B11-013: gallery layout: every person the same size in the best-fitting grid (LC-107).
import { multi, sget, prefs11, num, oneOf } from '../../../lib/b11.js';
import { galleryLayout } from '../../../../frontend/js/shared/room.js';
import { roomIds } from './b11-011-tiles-layout.js';
const ASPECT = { '16x9': 16 / 9, '4x3': 4 / 3, '1x1': 1 };
export default multi({
  id: 'gallery-layout',
  code: 'B11-013',
  group: 'room11',
  order: 4113,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-room-bridge.js',
  limit:
    'TEST IN BROWSER: with 1, 2, 5, 12 and 21 real participants the grid must fill the window with equal tiles and keep the last row centred.',
  closes: {
    'LC-107': [
      'K',
      'Grid size search for equal tiles, centred last row, aspect ratio and gap are computed and tested on the server; applying it to the video grid needs a browser',
    ],
  },
  name: 'Gallery layout: equal tiles in the best-fitting grid',
  summary:
    'Searches every column count for the largest equal tile that fits the window for the person’s aspect ratio (16x9, 4x3 or square) and gap, and centres the last row.',
  actions: [
    sget(
      'My gallery settings',
      '/api/v1/b11/layout/gallery/pref',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    const P = prefs11(ctx, 'gallery');
    const roles = ['trainer', 'admin', 'student'];
    ctx.route('GET', '/api/v1/b11/layout/gallery/pref', { need: 'any', roles }, r => ({
      result: P.get(r.user.id, { aspect: '16x9', gap: 8 }),
    }));
    ctx.route('PUT', '/api/v1/b11/layout/gallery/pref', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { aspect: 'enum:16x9|4x3|1x1', gap: 'int:0..24' });
      return { result: P.set(r.user.id, { aspect: b.aspect, gap: b.gap }) };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/layout/gallery', { need: 'member' }, r => {
      const ids = roomIds(ctx, r.session.id);
      const p = P.get(r.user.id, { aspect: '16x9', gap: 8 });
      return {
        result: galleryLayout(ids, {
          w: num(r.query.w, 1280, 200, 4000),
          h: num(r.query.h, 720, 200, 4000),
          aspect: ASPECT[oneOf(p.aspect, Object.keys(ASPECT), '16x9')],
          gap: p.gap,
        }),
      };
    });
  },
});
