// DOM component test layer. Runs the real browser modules in jsdom, with a fake fetch, so a component's markup,
// roles, labels, events and states can be tested without a browser. jsdom is a development dependency; when it is
// not installed the tests skip with a message rather than fail (the server unit tests need no packages).
let JSDOM = null;
try {
  ({ JSDOM } = await import('jsdom'));
} catch {
  /* not installed */
}
export const domAvailable = !!JSDOM;

const GLOBALS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'location',
  'history',
  'Node',
  'Element',
  'HTMLElement',
  'Event',
  'KeyboardEvent',
  'MouseEvent',
  'CustomEvent',
  'MutationObserver',
  'DOMParser',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
];

// A fresh document for each test file. Returns { window, document, restore }.
export function setupDom({
  url = 'http://localhost/',
  html = '<!doctype html><html lang="en"><body><div id="root"></div></body></html>',
} = {}) {
  const dom = new JSDOM(html, { url, pretendToBeVisual: true });
  const saved = {};
  for (const k of GLOBALS) {
    saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, {
      value: k === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[k],
      configurable: true,
      writable: true,
    });
  }
  return {
    window: dom.window,
    document: dom.window.document,
    root: dom.window.document.getElementById('root'),
    restore() {
      for (const k of GLOBALS)
        saved[k] ? Object.defineProperty(globalThis, k, saved[k]) : delete globalThis[k];
      dom.window.close();
    },
  };
}

// A fetch that answers from a table of 'METHOD /path' -> body (or a function of the parsed request body).
export function fakeFetch(routes, calls = []) {
  const f = async (url, opts = {}) => {
    const u = new URL(url, 'http://localhost');
    const key = `${(opts.method || 'GET').toUpperCase()} ${u.pathname}`;
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ key, body });
    const hit = routes[key];
    if (hit === undefined)
      return new Response(JSON.stringify({ error: 'not_found' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    const out = typeof hit === 'function' ? hit(body, u) : hit;
    const status = out?.__status || 200;
    return new Response(JSON.stringify(out?.__status ? { error: out.error } : out), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
  f.calls = calls;
  globalThis.fetch = f;
  return f;
}

export const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
export const text = el => el.textContent.replace(/\s+/g, ' ').trim();
export const click = el =>
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
export function type(el, value) {
  el.value = value;
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}
export const key = (el, k, opts = {}) =>
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));
// Waits until `fn()` is truthy, polling, or fails the test with the message.
export async function until(fn, msg = 'condition', ms = 1500) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return;
    await tick(10);
  }
  throw new Error('timed out waiting for ' + msg);
}
