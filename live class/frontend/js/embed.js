// Embedded mode: when this app runs inside the college portal's iframe it announces itself and accepts a sign-in token by postMessage, but only from origins the server lists (LC_ORIGINS).
import { api } from './api.js';
export async function embedInit() {
  if (window.parent === window) return false;
  let cfg;
  try {
    cfg = await (await fetch('/api/v1/b4/embed/config')).json();
  } catch {
    return false;
  }
  if (!cfg.enabled || !cfg.origins.length) return false;
  window.addEventListener('message', e => {
    if (!cfg.origins.includes(e.origin)) return;
    const m = e.data || {};
    if (m.type === 'measur.auth' && typeof m.token === 'string') {
      api.setToken(m.token);
      location.hash = m.sessionId ? '#/class/' + encodeURIComponent(m.sessionId) : '#/';
      location.reload();
    } else if (m.type === 'measur.navigate' && typeof m.hash === 'string' && /^#\/[\w\/-]*$/.test(m.hash))
      location.hash = m.hash;
  });
  for (const o of cfg.origins) window.parent.postMessage({ type: 'measur.ready', signedIn: !!api.token }, o);
  return true;
}
