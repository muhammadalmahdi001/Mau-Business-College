// Runs the real board studio in jsdom (with node-canvas) against a real booted server, so pointer input, panels and live
// events are exercised end to end. Needs `jsdom` and `canvas` (not part of the product; installed only to run this check).
// Usage: node tools/ui/harness.mjs  (set UI_NODE_MODULES to the folder that holds jsdom and canvas)
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const mods = process.env.UI_NODE_MODULES || '/tmp/uitest/node_modules';
const req = createRequire(path.join(mods, 'x.js'));
const { JSDOM } = req('jsdom');
const root = path.resolve(decodeURIComponent(new URL('../..', import.meta.url).pathname));
const { withServer, makeLive, tokenFor } = await import(pathToFileURL(path.join(root, 'tools/unit/_h.js')));

export async function withBoard(fn, { learners = ['ST001', 'ST002'] } = {}) {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, learners);
    const sid = live.session.id;
    const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', {
      pretendToBeVisual: true,
      url: 'http://127.0.0.1/',
      runScripts: 'outside-only',
    });
    const w = dom.window;
    const g = globalThis;
    const set = (k, v) => Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
    for (const k of [
      'window',
      'document',
      'HTMLElement',
      'Node',
      'Element',
      'MouseEvent',
      'KeyboardEvent',
      'Event',
      'File',
      'Blob',
      'MutationObserver',
      'DOMParser',
      'SVGElement',
      'CustomEvent',
      'Image',
      'HTMLCanvasElement',
    ])
      set(k, w[k]);
    set('navigator', w.navigator);
    set('localStorage', w.localStorage);
    set('sessionStorage', w.sessionStorage);
    set('requestAnimationFrame', cb => setTimeout(() => cb(performance.now()), 0));
    set('cancelAnimationFrame', id => clearTimeout(id));
    w.requestAnimationFrame = g.requestAnimationFrame;
    set(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    w.ResizeObserver = g.ResizeObserver;
    set('createImageBitmap', async () => ({ width: 100, height: 80 }));
    w.HTMLElement.prototype.setPointerCapture = () => {};
    w.HTMLElement.prototype.releasePointerCapture = () => {};
    w.HTMLElement.prototype.focus = function () {};
    w.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 1000,
      height: 600,
      right: 1000,
      bottom: 600,
    });
    w.URL.createObjectURL = () => 'blob:x';
    w.URL.revokeObjectURL = () => {};
    const api = tok => {
      const base = 'http://127.0.0.1:' + ctx.port;
      const req = async (method, p, body, o = {}) => {
        const isRaw = o.raw;
        const res = await fetch(base + p, {
          method,
          headers: {
            authorization: 'Bearer ' + tok,
            ...(body !== undefined && body !== null && !isRaw ? { 'content-type': 'application/json' } : {}),
            ...(o.headers || {}),
          },
          body:
            body === null || body === undefined
              ? undefined
              : isRaw
                ? Buffer.from(await body.arrayBuffer())
                : JSON.stringify(body),
        });
        if (o.blob) {
          if (!res.ok)
            throw Object.assign(new Error('http ' + res.status), {
              status: res.status,
              plain: 'http ' + res.status,
            });
          return new w.Blob([Buffer.from(await res.arrayBuffer())]);
        }
        const text = await res.text();
        const j = text ? JSON.parse(text) : {};
        if (!res.ok)
          throw Object.assign(new Error(j.error || 'http ' + res.status), {
            status: res.status,
            plain: j.error || 'http ' + res.status,
            body: j,
          });
        return j;
      };
      return {
        get: p => req('GET', p),
        post: (p, b = {}) => req('POST', p, b),
        put: (p, b = {}) => req('PUT', p, b),
        patch: (p, b = {}) => req('PATCH', p, b),
        del: p => req('DELETE', p),
        blob: p => req('GET', p, null, { blob: true }),
        text: async p => (await req('GET', p, null, { blob: true })).text(),
        upload: (p, file) =>
          req('POST', p, file, {
            raw: true,
            headers: { 'x-file-name': file.name, 'content-type': file.type || 'application/octet-stream' },
          }),
      };
    };
    const mkRoom = (extId, staff) => {
      const user = ctx.db.t('users').find(u => u.externalId === extId);
      const handlers = new Map();
      const c = {
        sid,
        isStaff: staff,
        me: { id: user.id },
        api: api(tokenFor(ctx, extId)),
        session: live.session,
        on: (e, f) => (handlers.get(e) || handlers.set(e, new Set()).get(e)).add(f),
        emit: (e, d) => handlers.get(e)?.forEach(f => f(d)),
      };
      return c;
    };
    // deliver live events from the real hub to a room, the way the browser stream does
    const attachHub = (c, extId) => {
      const user = ctx.db.t('users').find(u => u.externalId === extId);
      const orig = ctx.rt.publish.bind(ctx.rt);
      const subs = (ctx.__uiSubs ||= []);
      subs.push({ c, user });
      if (!ctx.__uiPatched) {
        ctx.__uiPatched = true;
        ctx.rt.publish = (s, ev, d, opts = {}) => {
          const r = orig(s, ev, d, opts);
          for (const sub of ctx.__uiSubs) {
            const rel = sub.c.isStaff ? 'lead' : 'student';
            if (opts.staffOnly && !sub.c.isStaff) continue;
            if (opts.to && !opts.to.includes(sub.user.id)) continue;
            if (opts.filter && !opts.filter({ relation: rel, userId: sub.user.id })) continue;
            setTimeout(() => sub.c.emit(ev, JSON.parse(JSON.stringify(d))), 0);
          }
          return r;
        };
      }
    };
    const open = async (extId, staff) => {
      const c = mkRoom(extId, staff);
      attachHub(c, extId);
      const { default: board } = await import(
        pathToFileURL(path.join(root, 'frontend/js/room/board.js')) + '?' + Math.random()
      );
      const m = board(c);
      (ctx.__uiOpened ||= []).push(m);
      w.document.getElementById('app').append(m.el);
      await m.start();
      return { c, m, el: m.el, canvas: m.el.querySelector('canvas.bd-canvas') };
    };
    await fn({
      ctx,
      call,
      sid,
      w,
      open,
      tok: e => tokenFor(ctx, e),
      sleep: ms => new Promise(r => setTimeout(r, ms)),
    });
    for (const m of ctx.__uiOpened || []) m.destroy?.();
    dom.window.close();
  });
}
export const pointer = (w, el, type, x, y, o = {}) => {
  const e = new w.MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: o.button ?? 0,
    buttons: o.buttons ?? (type === 'pointerup' ? 0 : 1),
    shiftKey: !!o.shift,
    altKey: !!o.alt,
  });
  Object.assign(e, { pointerId: o.id ?? 1, pointerType: o.type || 'mouse', pressure: o.pressure ?? 0.5 });
  el.dispatchEvent(e);
};
export async function drag(w, canvas, pts, o = {}) {
  pointer(w, canvas, 'pointerdown', pts[0][0], pts[0][1], o);
  for (const p of pts.slice(1)) pointer(w, canvas, 'pointermove', p[0], p[1], o);
  pointer(w, canvas, 'pointerup', pts[pts.length - 1][0], pts[pts.length - 1][1], o);
}
export const click = (w, el) =>
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
export const byLabel = (root, label) =>
  root.querySelector(`[aria-label="${label}"]`) ||
  [...root.querySelectorAll('button')].find(b => b.textContent.trim() === label || b.title === label);
export const toScreen = (ctl, p) => ctl.toScreen(p);
export const dragWorld = async (w, t, pts, o = {}) =>
  drag(
    w,
    t.canvas,
    pts.map(p => t.m.ctl.toScreen(p)),
    o,
  );
