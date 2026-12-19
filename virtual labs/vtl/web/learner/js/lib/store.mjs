// A minimal observable store: get(), set(patch), subscribe(fn) → unsubscribe, select(fn, cb).
export function createStore(initial = {}) {
  let state = { ...initial };
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      const next = typeof patch === "function" ? patch(state) : patch;
      const merged = { ...state, ...next };
      const changed = Object.keys(next).filter((k) => !Object.is(state[k], merged[k]));
      if (!changed.length) return state;
      const prev = state;
      state = merged;
      for (const fn of [...subs]) fn(state, prev, changed);
      return state;
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    /** Call cb(selected) whenever the selected slice changes (compared with Object.is). */
    select(sel, cb) {
      let last = sel(state);
      return this.subscribe((s2) => {
        const v = sel(s2);
        if (!Object.is(v, last)) {
          last = v;
          cb(v);
        }
      });
    },
  };
}

export const app = createStore({
  user: null,
  profile: null,
  unread: 0,
  dueReviews: 0,
  route: null,
  online: true,
});
