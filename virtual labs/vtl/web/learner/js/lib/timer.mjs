// Study timer. State survives page reloads (localStorage) and is posted to the server as study
// time in chunks, so the weekly "minutes studied" goal reflects real time on task.
import { api } from "./api.mjs";
import { createStore } from "./store.mjs";
import { load, save } from "./storage.mjs";
import { queueable } from "./offline.mjs";

const KEY = "timer";
export const timer = createStore({
  running: false,
  startedAt: 0,
  banked: 0,
  featureId: null,
  unsaved: 0,
});

const restore = load(KEY);
if (restore && typeof restore === "object") timer.set({ ...restore, running: false, startedAt: 0 });

const persist = () => {
  const { running, startedAt, banked, featureId, unsaved } = timer.get();
  save(KEY, { running, startedAt, banked, featureId, unsaved });
};

export const elapsedSeconds = (now = Date.now()) => {
  const t = timer.get();
  return Math.floor(t.banked + (t.running ? (now - t.startedAt) / 1000 : 0));
};

export function start(featureId = null) {
  const t = timer.get();
  if (t.running) return;
  timer.set({ running: true, startedAt: Date.now(), featureId: featureId ?? t.featureId });
  persist();
}

export function pause() {
  const t = timer.get();
  if (!t.running) return;
  const add = (Date.now() - t.startedAt) / 1000;
  timer.set({ running: false, startedAt: 0, banked: t.banked + add, unsaved: t.unsaved + add });
  persist();
}

/** Stop, send unsaved time to the server and reset. Resolves to the seconds recorded. */
export async function stop() {
  pause();
  const t = timer.get();
  const seconds = Math.floor(t.unsaved);
  const featureId = t.featureId;
  timer.set({ banked: 0, unsaved: 0, featureId: null });
  persist();
  let sent = 0;
  // the server accepts at most 4 hours per request
  let left = seconds;
  while (left >= 5) {
    const chunk = Math.min(left, 4 * 3600);
    try {
      await queueable("time", { seconds: chunk, featureId }, () => api.addTime(chunk, featureId));
      sent += chunk;
      left -= chunk;
    } catch {
      break;
    }
  }
  return sent;
}

export function attachTo(featureId) {
  if (!timer.get().featureId) timer.set({ featureId });
}

window.addEventListener("beforeunload", () => {
  if (timer.get().running) {
    pause();
  }
});
