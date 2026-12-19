// B11-014: pinned speaker, remembered per person per class, dropped automatically when the pinned person leaves (LC-108).
import { multi, sget } from '../../../lib/b11.js';
import { resolvePin } from '../../../../frontend/js/shared/room.js';
import { roomIds } from './b11-011-tiles-layout.js';
export default multi({
  id: 'pin-speaker',
  code: 'B11-014',
  group: 'room11',
  order: 4114,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-room-bridge.js',
  limit:
    'TEST IN BROWSER: pin a tile, reload the page, and confirm the same tile is still the large one; have the pinned person leave and confirm the layout falls back to the featured or active speaker.',
  closes: {
    'LC-108': [
      'K',
      'Pin storage per person and class, staff-forced pin and automatic drop when the person leaves are built and tested; the pin gesture on a tile needs a browser',
    ],
  },
  name: 'Pinned speaker per person per class, with staff-forced pin',
  summary:
    'A person can pin one other person; the pin is remembered across reloads and ignored when that person is no longer in the room. Staff can pin a person for the whole room (for example the interpreter or the presenter); that wins over personal pins.',
  actions: [
    sget(
      'My pin',
      '/api/v1/sessions/:sid/b11/pin',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    const T = () => ctx.db.t('b11_pins');
    const find = (sid, uid) => T().find(x => x.sid === sid && x.userId === uid);
    ctx.b11 = ctx.b11 || {};
    ctx.b11.pinOf = (sid, uid) => {
      const f = ctx.sstate(sid, 'b11forcedpin', () => ({ id: null })).id;
      return f || find(sid, uid)?.pinned || null;
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b11/pin', { need: 'member' }, r => {
      const ids = roomIds(ctx, r.session.id);
      const forced = ctx.sstate(r.session.id, 'b11forcedpin', () => ({ id: null })).id;
      const own = find(r.session.id, r.user.id)?.pinned || null;
      return {
        result: {
          pinned: resolvePin(forced || own, ids),
          source: forced && ids.includes(forced) ? 'staff' : own && ids.includes(own) ? 'self' : null,
          own,
          forced,
        },
      };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/b11/pin', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { userId: 'str:1..64?' });
      if (b.userId && !roomIds(ctx, r.session.id).includes(b.userId))
        throw new ctx.HttpError(404, 'not_in_room');
      const cur = find(r.session.id, r.user.id);
      if (cur) T().update(cur.id, { pinned: b.userId || null });
      else T().insert({ sid: r.session.id, userId: r.user.id, pinned: b.userId || null });
      return { result: { pinned: b.userId || null } };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/b11/pin/forced', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { userId: 'str:1..64?' });
      if (b.userId && !roomIds(ctx, r.session.id).includes(b.userId))
        throw new ctx.HttpError(404, 'not_in_room');
      ctx.sstate(r.session.id, 'b11forcedpin', () => ({ id: null })).id = b.userId || null;
      ctx.save();
      ctx.rt.publish(r.session.id, 'layout.pin', { userId: b.userId || null, forced: true });
      ctx.log.audit(r, 'layout.forced_pin', { userId: b.userId || null });
      return { result: { forced: b.userId || null } };
    });
  },
});
