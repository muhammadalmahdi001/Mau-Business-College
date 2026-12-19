// FE-FND-26: offline reading of the last screens you opened.
//
// Policy (the part that matters):
//  * What is kept is the finished page text of a screen (the HTML the app drew), never a token, never an API response, never a form value.
//  * It is kept in sessionStorage only: it goes when the tab closes and on sign-out, it is not shared with other tabs, and it is not written to disk
//    by the service worker (sw.js caches the app's own script, style and icon files and nothing from /api or /integration).
//  * Snapshots are only shown when the network really failed (the API client reports status 0). A server error or a refusal is shown as itself.
//  * A snapshot is read-only: forms in it are disabled and a banner says when it was saved.
// The functions take the storage as an argument so they can be tested without a browser.
const KEY = "vbl.snap";
export const MAX_SNAPSHOTS = 8;
export const MAX_BYTES = 250 * 1024; // one screen; a very long table is simply not kept

function load(store) {
  try {
    const v = JSON.parse(store.getItem(KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function save(store, list) {
  try {
    store.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

// The address without its query is the identity of a screen, so ?page=2 replaces ?page=1 rather than piling up.
export const snapKey = (hash) => String(hash || "#/").split("?")[0];

export function remember(store, { hash, title, html, now = Date.now() }) {
  if (!store || !html || String(html).length > MAX_BYTES) return false;
  const key = snapKey(hash);
  if (/^#\/(login|forgot-password|reset-password)/.test(key)) return false; // never keep the sign-in screens
  const list = load(store).filter((s) => s.key !== key);
  list.push({ key, title: String(title || ""), html: String(html), at: now });
  while (list.length > MAX_SNAPSHOTS) list.shift();
  return save(store, list);
}

export function recall(store, hash) {
  return load(store).find((s) => s.key === snapKey(hash)) || null;
}
export function list(store) {
  return load(store)
    .map(({ key, title, at }) => ({ key, title, at }))
    .reverse();
}
export function forget(store) {
  try {
    store.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

// Disable every control in a snapshot so nothing looks savable. Done on the text, before it is put back on the page.
export function readOnly(htmlText) {
  return String(htmlText)
    .replace(/<(input|select|textarea|button)\b(?![^>]*\bdisabled\b)/gi, "<$1 disabled")
    .replace(/<a\b([^>]*)\bdata-act=/gi, "<a$1data-off=");
}

export const isNetworkFailure = (e) => !!e && e.status === 0;
