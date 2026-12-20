// Tiny observable store plus persisted preferences (theme, text size, layout choices).
export function createStore(initial = {}) {
  let state = { ...initial };
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      const next = typeof patch === 'function' ? patch(state) : patch;
      state = { ...state, ...next };
      subs.forEach(fn => {
        try {
          fn(state);
        } catch (e) {
          console.error(e);
        }
      });
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

const PREFS_KEY = 'lc_prefs_v2';
const DEFAULTS = {
  theme: 'auto',
  text: 'normal',
  density: 'comfortable',
  roomLayout: 'gallery',
  sidePanel: 'chat',
  emailCopies: true,
};

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export const prefs = createStore(load());

prefs.subscribe(state => {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(state));
  } catch {
    /* private mode: keep in memory */
  }
  applyPrefs(state);
});

export function applyPrefs(state = prefs.get()) {
  const root = document.documentElement;
  root.dataset.theme = state.theme;
  root.dataset.text = state.text;
}

export const app = createStore({ me: null, unread: 0, online: navigator.onLine, route: '' });
