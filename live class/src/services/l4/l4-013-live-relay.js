// L4-013: live pointers. Things that are shown now and not kept: the trainer's laser trail, a spotlight that dims all but one region,
// the trainer's view (so learners can follow where the trainer pans and zooms), and the live preview of an object being dragged.
// Validated, size-limited and rate-limited; never stored.
import { l4Service, wbState, sceneOf, mayChange } from '../../lib/l4.js';
import { makeWindowLimiter } from '../../lib/l3.js';

const finite = (v, lim = 100000) => Number.isFinite(v) && Math.abs(v) <= lim;
export default l4Service({
  id: 'l4-live-relay',
  code: 'L4-013',
  order: 7213,
  text: 'Live pointers (not stored): laser trail, spotlight, follow-the-trainer view, live drag preview, rate-limited and validated',
  routes(ctx) {
    const allow = makeWindowLimiter({ perWindow: 120, windowMs: 3000 });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/live', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { type: 'enum:laser|spot|view|drag|cursor', page: 'str:1..20?' });
      const staff = ctx.rbac.isStaff(r);
      if (!allow(r.user.id, 1)) throw new ctx.HttpError(429, 'too_fast');
      const body = r.body;
      const out = { type: b.type, by: r.user.id, page: b.page || null };
      if (b.type === 'laser') {
        if (!staff) throw new ctx.HttpError(403, 'staff_only');
        if (
          !Array.isArray(body.pts) ||
          body.pts.length > 40 ||
          !body.pts.every(p => Array.isArray(p) && finite(p[0]) && finite(p[1]))
        )
          throw new ctx.HttpError(400, 'points_invalid');
        out.pts = body.pts.map(p => [p[0], p[1]]);
        out.color = /^#[0-9a-fA-F]{6}$/.test(body.color || '') ? body.color : '#e0301e';
      } else if (b.type === 'spot') {
        if (!staff) throw new ctx.HttpError(403, 'staff_only');
        if (body.off === true) out.off = true;
        else if (['x', 'y', 'w', 'h'].every(k => finite(body[k])) && body.w > 10 && body.h > 10)
          Object.assign(out, { x: body.x, y: body.y, w: body.w, h: body.h });
        else throw new ctx.HttpError(400, 'region_invalid');
        const s = wbState(ctx, r.session.id);
        s.turns.spot = out.off ? null : { x: out.x, y: out.y, w: out.w, h: out.h, page: out.page };
      } else if (b.type === 'view') {
        if (!staff) throw new ctx.HttpError(403, 'staff_only');
        if (!finite(body.x) || !finite(body.y) || !(body.z >= 0.1 && body.z <= 8))
          throw new ctx.HttpError(400, 'view_invalid');
        Object.assign(out, { x: body.x, y: body.y, z: body.z });
        const s = wbState(ctx, r.session.id);
        s.turns.view = { x: body.x, y: body.y, z: body.z, page: out.page };
      } else if (b.type === 'drag') {
        const ids = Array.isArray(body.ids) ? body.ids.slice(0, 200) : [];
        if (!ids.length || !finite(body.dx) || !finite(body.dy)) throw new ctx.HttpError(400, 'drag_invalid');
        const s = wbState(ctx, r.session.id);
        const page = s.pages.find(p => p.id === out.page);
        if (!page) throw new ctx.HttpError(404, 'page_not_found');
        const scene = sceneOf(page);
        if (!ids.every(id => mayChange(ctx, r, scene.map[id])))
          throw new ctx.HttpError(403, 'not_your_object');
        Object.assign(out, {
          ids,
          dx: body.dx,
          dy: body.dy,
          rot: finite(body.rot, 20) ? body.rot : 0,
          sc: body.sc > 0 && body.sc < 50 ? body.sc : 1,
          end: !!body.end,
        });
      } else {
        if (!finite(body.x) || !finite(body.y)) throw new ctx.HttpError(400, 'point_invalid');
        out.x = body.x;
        out.y = body.y;
        out.name = r.member?.displayName || ctx.kit.userName(r.user.id);
        if (
          !staff &&
          !wbState(ctx, r.session.id).open &&
          !wbState(ctx, r.session.id).allow.includes(r.user.id)
        )
          throw new ctx.HttpError(403, 'pointer_not_permitted');
      }
      ctx.rt.publish(r.session.id, 'wb.live', out);
      return { ok: true };
    });
    // a device that joins late asks what the trainer is showing right now
    ctx.route('GET', '/api/v1/sessions/:sid/l4/live/state', { need: 'member' }, r => {
      const s = wbState(ctx, r.session.id);
      return { view: s.turns.view || null, spot: s.turns.spot || null };
    });
  },
});
