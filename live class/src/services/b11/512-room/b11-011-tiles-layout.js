// B11-011: fixed-size tile layout that wraps and scrolls, with the person's tile size remembered (LC-105).
import { multi, sget, prefs11, num } from '../../../lib/b11.js';
import { tilesLayout } from '../../../../frontend/js/shared/room.js';
export const roomIds = (ctx, sid) => ctx.kit.membersOf(sid, m => m.state === 'active').map(m => m.userId);
export default multi({
  id: 'tiles-layout',
  code: 'B11-011',
  group: 'room11',
  order: 4111,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-room-bridge.js',
  limit:
    'TEST IN BROWSER: on a phone and a laptop the tiles must wrap at the computed size, keep their size when people join, and scroll when there are many.',
  closes: {
    'LC-105': [
      'K',
      'Tile rectangles and the remembered minimum tile width are computed and tested on the server; applying them to the video grid needs a browser',
    ],
  },
  name: 'Tile layout: fixed-size tiles that wrap, with remembered size',
  summary:
    'Returns a rectangle for every person in the room for the screen size given, with tiles never smaller than the person’s chosen minimum width; the choice is remembered.',
  actions: [
    sget(
      'My tile size',
      '/api/v1/b11/layout/tiles/pref',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    const P = prefs11(ctx, 'tiles');
    const roles = ['trainer', 'admin', 'student'];
    ctx.route('GET', '/api/v1/b11/layout/tiles/pref', { need: 'any', roles }, r => ({
      result: P.get(r.user.id, { minW: 200 }),
    }));
    ctx.route('PUT', '/api/v1/b11/layout/tiles/pref', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { minW: 'num:120..480' });
      return { result: P.set(r.user.id, { minW: Math.round(b.minW) }) };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/layout/tiles', { need: 'member' }, r => {
      const ids = roomIds(ctx, r.session.id);
      const p = P.get(r.user.id, { minW: 200 });
      return { result: tilesLayout(ids, { w: num(r.query.w, 1280, 200, 4000), minW: p.minW }) };
    });
  },
});
