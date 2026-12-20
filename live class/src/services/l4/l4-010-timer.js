// L4-010: the class timer on the board. The server owns the end time, so every device shows the same countdown even if its own clock is
// wrong (devices learn the server's time from /l4/clock). Start, pause, resume, add time, reset, remove; a bell event when it reaches zero.
import { l4Service, wbState, sceneOf, pushOps, newId } from '../../lib/l4.js';

export default l4Service({
  id: 'l4-timer',
  code: 'L4-010',
  order: 7210,
  text: 'Board timer: server-owned end time, pause, resume, add time, reset, count-up mode, bell event at zero',
  routes(ctx) {
    const bells = new Map();
    const arm = (sid, page, o) => {
      const key = sid + ':' + o.id;
      clearTimeout(bells.get(key));
      bells.delete(key);
      if (o.mode === 'up' || o.paused || !o.ends) return;
      const ms = Math.max(0, o.ends - Date.now());
      if (ms > 24 * 3600 * 1000) return;
      const t = setTimeout(() => {
        bells.delete(key);
        ctx.rt.publish(sid, 'wb.timer.done', { page, id: o.id, label: o.label || '' });
      }, ms + 50);
      t.unref?.();
      bells.set(key, t);
    };
    ctx.route('POST', '/api/v1/sessions/:sid/l4/timer', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, {
        page: 'str:1..20',
        action: 'enum:start|pause|resume|reset|add|remove',
        id: 'str:1..40?',
        seconds: 'num:1..86400?',
        label: 'str:0..60?',
        mode: 'enum:down|up?',
        x: 'num?',
        y: 'num?',
        size: 'num:20..300?',
      });
      const s = wbState(ctx, r.session.id);
      const page = s.pages.find(p => p.id === b.page);
      if (!page) throw new ctx.HttpError(404, 'page_not_found');
      const now = Date.now();
      if (b.action === 'start') {
        if (b.mode !== 'up' && !b.seconds) throw new ctx.HttpError(400, 'seconds_required');
        const o = {
          id: newId('t'),
          k: 'timer',
          x: b.x ?? 480,
          y: b.y ?? 80,
          size: b.size ?? 64,
          label: b.label || '',
          mode: b.mode || 'down',
          total: Math.round(b.seconds || 1),
          ends: now + Math.round((b.seconds || 1) * 1000),
          started: now,
        };
        pushOps(ctx, r, s, page, [{ t: 'add', o }]);
        arm(r.session.id, page.id, o);
        return { id: o.id, ends: o.ends, now };
      }
      const cur = sceneOf(page).map[b.id];
      if (!cur || cur.k !== 'timer') throw new ctx.HttpError(404, 'timer_not_found');
      if (b.action === 'remove') {
        pushOps(ctx, r, s, page, [{ t: 'del', ids: [cur.id] }]);
        clearTimeout(bells.get(r.session.id + ':' + cur.id));
        return { ok: true };
      }
      let p;
      const leftNow =
        cur.mode === 'up'
          ? Math.floor((now - cur.started) / 1000)
          : Math.max(0, Math.ceil((cur.ends - now) / 1000));
      if (b.action === 'pause') {
        if (cur.paused) return { id: cur.id, paused: true, left: cur.left };
        p = { paused: true, left: leftNow };
      } else if (b.action === 'resume') {
        if (!cur.paused) return { id: cur.id, paused: false, ends: cur.ends };
        p =
          cur.mode === 'up'
            ? { paused: null, left: null, started: now - (cur.left || 0) * 1000 }
            : { paused: null, left: null, ends: now + (cur.left || 0) * 1000 };
      } else if (b.action === 'add') {
        if (!b.seconds) throw new ctx.HttpError(400, 'seconds_required');
        const inc = Math.round(b.seconds) * 1000;
        p = cur.paused
          ? { left: (cur.left || 0) + Math.round(b.seconds), total: (cur.total || 0) + Math.round(b.seconds) }
          : {
              ends: (cur.ends > now ? cur.ends : now) + inc,
              total: (cur.total || 0) + Math.round(b.seconds),
            };
      } else
        p =
          cur.mode === 'up'
            ? { started: now, paused: null, left: null }
            : { ends: now + (cur.total || 60) * 1000, paused: null, left: null };
      pushOps(ctx, r, s, page, [{ t: 'upd', id: cur.id, p }]);
      const next = sceneOf(page).map[cur.id];
      arm(r.session.id, page.id, next);
      return { id: cur.id, ends: next.ends, paused: !!next.paused, now };
    });
  },
});
