// Learner inbox. Items are raised by the system (task assigned, feedback, achievement, deadline)
// and are de-duplicated by `key`, so retrying a request never produces a second notice.
import { uid } from "./util.mjs";

const MAX = 200;
const scopeOf = (store, userId) => store.scope(`learner:${userId}`);

export function push(
  store,
  userId,
  { key, type, title, body = "", link = "", at = new Date().toISOString() },
) {
  const S = scopeOf(store, userId);
  const muted = (S.get("profile") || {}).mutedTypes || [];
  if (muted.includes(type)) return null;
  const list = S.get("notif") || [];
  if (key && list.some((n) => n.key === key)) return null;
  const item = { id: uid("n_"), key: key || null, at, type, title, body, link, read: false };
  S.put("notif", [...list, item].slice(-MAX));
  return item;
}

export function list(store, userId, { unreadOnly = false, limit = 50 } = {}) {
  let items = (scopeOf(store, userId).get("notif") || []).slice().reverse();
  if (unreadOnly) items = items.filter((n) => !n.read);
  return { unread: items.filter((n) => !n.read).length, items: items.slice(0, limit) };
}

export function unreadCount(store, userId) {
  return (scopeOf(store, userId).get("notif") || []).filter((n) => !n.read).length;
}

export function markRead(store, userId, ids) {
  const S = scopeOf(store, userId);
  const all = ids === "all";
  const set = new Set(Array.isArray(ids) ? ids : []);
  let changed = 0;
  const next = (S.get("notif") || []).map((n) => {
    if (!n.read && (all || set.has(n.id))) {
      changed++;
      return { ...n, read: true };
    }
    return n;
  });
  S.put("notif", next);
  return changed;
}

export function remove(store, userId, id) {
  const S = scopeOf(store, userId);
  const before = S.get("notif") || [];
  const next = before.filter((n) => n.id !== id);
  S.put("notif", next);
  return before.length - next.length;
}
