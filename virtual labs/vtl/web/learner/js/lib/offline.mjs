// Offline support for small writes. Reads need the server; but study time and favourites are
// worth keeping when the connection drops, so they are queued in localStorage and replayed in
// order when the browser is back online. Nothing else is queued: notes, tasks and quizzes ask
// for a connection so that no learner believes something was saved when it was not.
import { api, ApiError } from "./api.mjs";
import { load, save } from "./storage.mjs";
import { createStore } from "./store.mjs";

const KEY = "offline.queue";
export const net = createStore({
  online: navigator.onLine !== false,
  queued: (load(KEY, []) || []).length,
  replaying: false,
});

const REPLAY = {
  time: (p) => api.addTime(p.seconds, p.featureId),
  favourite: (p) => api.favourite(p.featureId, p.on),
};

const read = () => load(KEY, []) || [];
function write(q) {
  save(KEY, q);
  net.set({ queued: q.length });
}

export function enqueue(kind, payload) {
  const q = read();
  // a later favourite toggle for the same feature replaces the earlier one
  const next =
    kind === "favourite"
      ? q.filter((x) => !(x.kind === "favourite" && x.payload.featureId === payload.featureId))
      : q;
  next.push({ kind, payload, at: Date.now() });
  write(next.slice(-200));
}

/** Run `fn`; if the network is unreachable, queue the write and report { queued: true }. */
export async function queueable(kind, payload, fn) {
  if (net.get().online === false) {
    enqueue(kind, payload);
    return { queued: true };
  }
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) {
      enqueue(kind, payload);
      return { queued: true };
    }
    throw e;
  }
}

let replaying = false;
export async function replay() {
  if (replaying) return 0;
  replaying = true;
  net.set({ replaying: true });
  let sent = 0;
  try {
    let q = read();
    while (q.length) {
      const item = q[0];
      const fn = REPLAY[item.kind];
      try {
        if (fn) await fn(item.payload);
      } catch (e) {
        if (e instanceof ApiError && e.status === 0) break; // still offline: keep the rest
        if (e instanceof ApiError && e.status === 401) break; // signed out: keep until next sign-in
        // anything else is a permanent rejection (e.g. feature removed): drop it so it cannot block the queue
      }
      q = q.slice(1);
      write(q);
      sent++;
    }
  } finally {
    replaying = false;
    net.set({ replaying: false });
  }
  return sent;
}

export function startOfflineWatch(onChange) {
  const set = (online) => {
    net.set({ online });
    onChange?.(online);
    if (online) replay().then((n) => n && onChange?.(true, n));
  };
  window.addEventListener("online", () => set(true));
  window.addEventListener("offline", () => set(false));
  if (navigator.onLine !== false) replay();
}

export const pending = () => read().length;
export const clearQueue = () => write([]);

/** Register the service worker where the browser allows it (https or localhost). */
export async function registerWorker(onUpdate) {
  if (!("serviceWorker" in navigator)) return null;
  const secure = window.isSecureContext || ["localhost", "127.0.0.1"].includes(location.hostname);
  if (!secure) return null;
  try {
    const reg = await navigator.serviceWorker.register("sw.js", { scope: "./" });
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => {
        if (w.state === "installed" && navigator.serviceWorker.controller) onUpdate?.(w);
      });
    });
    return reg;
  } catch (e) {
    console.warn("Service worker not registered", e);
    return null;
  }
}
