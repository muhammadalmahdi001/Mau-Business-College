// Runs the real L5 screens in jsdom against a real booted server (no stand-in data).
// Needs jsdom (UI_NODE_MODULES or /tmp/uitest/node_modules). Usage: node --test tools/ui/l5-screens.test.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const mods = process.env.UI_NODE_MODULES || '/tmp/uitest/node_modules';
const { JSDOM } = createRequire(path.join(mods, 'x.js'))('jsdom');
const root = path.resolve(decodeURIComponent(new URL('../..', import.meta.url).pathname));
const { withServer, makeLive, tokenFor } = await import(pathToFileURL(path.join(root, 'tools/unit/_h.js')));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function withScreens(fn, { learners = ['ST001', 'ST002', 'ST003', 'ST004'] } = {}) {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, learners);
    const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', {
      pretendToBeVisual: true,
      url: 'http://127.0.0.1/',
    });
    const w = dom.window,
      g = globalThis;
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
      'MutationObserver',
      'DOMParser',
      'SVGElement',
      'CustomEvent',
    ])
      set(k, w[k]);
    set('navigator', w.navigator);
    set('localStorage', w.localStorage);
    set('sessionStorage', w.sessionStorage);
    set('requestAnimationFrame', cb => setTimeout(() => cb(performance.now()), 0));
    set('cancelAnimationFrame', id => clearTimeout(id));
    const realFetch = g.fetch;
    let as = null;
    set('fetch', (p, o = {}) =>
      typeof p === 'string' && p.startsWith('/')
        ? realFetch('http://127.0.0.1:' + ctx.port + p, {
            ...o,
            headers: { ...(o.headers || {}), authorization: 'Bearer ' + tokenFor(ctx, as) },
          })
        : realFetch(p, o),
    );
    const { api } = await import(pathToFileURL(path.join(root, 'frontend/js/core/api.js')));
    const text = el => el.textContent.replace(/\s+/g, ' ').trim();
    const mountView = async (extId, modPath, mk = {}) => {
      as = extId;
      const el = w.document.createElement('div');
      w.document.body.append(el);
      const mod = (await import(pathToFileURL(path.join(root, 'frontend/js', modPath)))).default;
      const out = await mod({ root: el, me: { role: extId.startsWith('ADM') ? 'admin' : 'trainer' }, ...mk });
      return { el, out };
    };
    const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    const until = async (f, msg, ms = 4000) => {
      const t = Date.now();
      while (Date.now() - t < ms) {
        try {
          const v = f();
          if (v) return v;
        } catch {}
        await sleep(15);
      }
      throw new Error('timed out: ' + msg);
    };
    const btn = (root, label) =>
      [...root.querySelectorAll('button')].find(b => b.textContent.trim() === label);
    const room = extId => {
      as = extId;
      return { sid: live.session.id, isStaff: true, api };
    };
    await fn({
      ctx,
      call,
      live,
      sid: live.session.id,
      w,
      api,
      text,
      mountView,
      click,
      until,
      btn,
      room,
      tok: x => tokenFor(ctx, x),
      as: x => {
        as = x;
      },
    });
  });
}
