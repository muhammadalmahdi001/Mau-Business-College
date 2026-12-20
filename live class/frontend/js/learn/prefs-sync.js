// Learner preferences: kept on the device for instant effect, and on the server so they follow the person.
// Display choices (theme, text size, language) go through the app-wide store; the rest live in `learnPrefs`.
import { api } from '../core/api.js';
import { createStore, prefs as appPrefs } from '../core/state.js';
import { debounce } from '../core/dom.js';

const KEY = 'lc_learn_prefs_v1';

export const LEARN_DEFAULTS = {
  contrast: 'normal',
  motion: 'auto',
  captions: false,
  captionSize: 'medium',
  captionBg: 'solid',
  dataSaver: 'auto',
  plannerView: 'week',
  reminders: true,
  reminderLead: 15,
  focusMode: false,
  sounds: true,
  compactRoom: false,
};

function load() {
  try {
    return { ...LEARN_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...LEARN_DEFAULTS };
  }
}

export const learnPrefs = createStore(load());
const APP_KEYS = ['theme', 'text', 'lang'];

export function applyLearnPrefs(p = learnPrefs.get()) {
  const root = document.documentElement;
  root.dataset.contrast = p.contrast;
  root.dataset.motion = p.motion;
  root.dataset.captionSize = p.captionSize;
}

learnPrefs.subscribe(p => {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode */
  }
  applyLearnPrefs(p);
});

const PENDING_KEY = 'lc_learn_prefs_pending_v1';
// Changes not yet confirmed by the server are kept on the device, so a reload or a closed tab cannot lose them
// and an older copy on the server cannot overwrite them.
let pending = (() => {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) || '{}');
  } catch {
    return {};
  }
})();
const keepPending = () => {
  try {
    if (Object.keys(pending).length) localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* private mode */
  }
};

async function sendNow() {
  const patch = pending;
  if (!Object.keys(patch).length) return;
  try {
    await api.put('/api/v1/learner/prefs', { prefs: patch });
    for (const k of Object.keys(patch)) if (pending[k] === patch[k]) delete pending[k];
    keepPending();
  } catch {
    /* stays pending: sent on the next change or the next start */
  }
}
const push = debounce(sendNow, 800);

// Change preferences now, and send them to the server in a moment.
export function setLearnerPrefs(patch) {
  const mine = {};
  const app = {};
  for (const [k, v] of Object.entries(patch)) (APP_KEYS.includes(k) ? app : mine)[k] = v;
  if (Object.keys(app).length) appPrefs.set(app);
  if (Object.keys(mine).length) learnPrefs.set(mine);
  pending = { ...pending, ...patch };
  keepPending();
  push();
}

// Send anything waiting right now. Used before a page reload, which would otherwise cut the delay short.
export const flushLearnerPrefs = () => {
  push.cancel?.();
  return sendNow();
};

export function currentPrefs() {
  const a = appPrefs.get();
  return { theme: a.theme, text: a.text, lang: a.lang || 'en', ...learnPrefs.get() };
}

// Called once after sign-in for learners: take the server's copy so a second device matches the first.
export async function syncLearnerPrefs() {
  applyLearnPrefs();
  try {
    const r = await api.get('/api/v1/learner/prefs');
    const server = { ...(r.prefs || {}), ...pending };
    const app = {};
    const mine = {};
    for (const [k, v] of Object.entries(server)) (APP_KEYS.includes(k) ? app : mine)[k] = v;
    if (r.updatedAt || Object.keys(pending).length) {
      if (Object.keys(app).length) appPrefs.set(app);
      learnPrefs.set(mine);
    }
    if (Object.keys(pending).length) sendNow();
  } catch {
    /* offline: the device copy is used */
  }
}
