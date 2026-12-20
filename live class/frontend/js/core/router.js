// Hash router with path parameters, role guards, lazy-loaded views and focus management.
// Routes look like '/class/:sid'. A view is an async function (ctx) that renders into ctx.root
// and may return { stop() } to release timers and streams when the person navigates away.
import { clear, scope, announce } from './dom.js';
import { app } from './state.js';

const routes = [];

export function defineRoute(pattern, def) {
  const keys = [];
  const re = new RegExp(
    '^' +
      pattern
        .replace(/:[a-zA-Z]+/g, m => {
          keys.push(m.slice(1));
          return '([^/]+)';
        })
        .replace(/\/$/, '') +
      '/?$',
  );
  routes.push({ pattern, re, keys, ...def });
}

export function parseHash(hash = location.hash) {
  const raw = hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs));
  return { path: path.startsWith('/') ? path : '/' + path, query };
}

export function navigate(path, { replace = false } = {}) {
  const target = '#' + path;
  if (replace)
    history.replaceState(null, '', target), window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = target;
}

export const hrefTo = (path, query) => {
  const q = query
    ? new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== '')).toString()
    : '';
  return '#' + path + (q ? '?' + q : '');
};

export function match(path) {
  for (const r of routes) {
    const m = r.re.exec(path);
    if (m)
      return {
        route: r,
        params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])),
      };
  }
  return null;
}

let current = null;
let token = 0;

// Renders the matching view into `outlet`. `shell` gets told which route is active so the nav can highlight it.
export async function startRouter({ outlet, getUser, onRoute, notFound, forbidden }) {
  async function run() {
    const mine = ++token;
    const { path, query } = parseHash();
    if (current) {
      try {
        current.stop?.();
      } catch (e) {
        console.error(e);
      }
      current = null;
    }
    const found = match(path);
    const me = getUser();
    clear(outlet);
    if (!found) {
      await notFound(outlet, path);
      onRoute?.({ path, route: null });
      return;
    }
    const { route, params } = found;
    if (route.roles && !route.roles.includes(me.role)) {
      await forbidden(outlet, route);
      onRoute?.({ path, route });
      return;
    }
    onRoute?.({ path, route, params });
    app.set({ route: path });
    document.title =
      (typeof route.title === 'function' ? route.title(params) : route.title || 'Live class') +
      ' · MAU Business College Live Class';
    const view = scope();
    const ctx = {
      root: outlet,
      me,
      params,
      query,
      path,
      scope: view,
      navigate,
      setTitle: t => {
        document.title = t + ' · MAU Business College Live Class';
      },
    };
    outlet.setAttribute('aria-busy', 'true');
    try {
      const mod = await route.load();
      if (mine !== token) return;
      const result = await mod.default(ctx);
      if (mine !== token) {
        result?.stop?.();
        view.dispose();
        return;
      }
      current = {
        stop() {
          result?.stop?.();
          view.dispose();
        },
      };
    } catch (e) {
      console.error('view failed', path, e);
      if (mine === token) {
        clear(outlet);
        await notFound(outlet, path, e);
      }
    } finally {
      outlet.removeAttribute('aria-busy');
    }
    if (mine === token && !route.keepScroll) window.scrollTo(0, 0);
    const heading = outlet.querySelector('h1');
    if (heading && mine === token) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
      announce(heading.textContent);
    }
  }
  window.addEventListener('hashchange', run);
  await run();
  return { refresh: run };
}
