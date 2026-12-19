// localStorage wrapper that never throws (private mode, quota, blocked storage) and namespaces keys.
const NS = "vtl.learner.";
const memory = new Map();

function backend() {
  try {
    const k = `${NS}__probe`;
    window.localStorage.setItem(k, "1");
    window.localStorage.removeItem(k);
    return window.localStorage;
  } catch {
    return null;
  }
}
const ls = backend();

export function load(key, fallback = null) {
  try {
    const raw = ls ? ls.getItem(NS + key) : memory.get(NS + key);
    return raw === null || raw === undefined ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    const raw = JSON.stringify(value);
    if (ls) ls.setItem(NS + key, raw);
    else memory.set(NS + key, raw);
    return true;
  } catch {
    return false;
  }
}

export function remove(key) {
  try {
    if (ls) ls.removeItem(NS + key);
    else memory.delete(NS + key);
  } catch {
    /* nothing to do */
  }
}

export function keys(prefix = "") {
  const out = [];
  try {
    if (ls)
      for (let i = 0; i < ls.length; i++) {
        const k = ls.key(i);
        if (k && k.startsWith(NS + prefix)) out.push(k.slice(NS.length));
      }
    else for (const k of memory.keys()) if (k.startsWith(NS + prefix)) out.push(k.slice(NS.length));
  } catch {
    /* ignore */
  }
  return out;
}

/** Per-feature form drafts so a refresh never loses what a learner typed. */
export const drafts = {
  get: (id) => load(`draft.${id}`, null),
  set: (id, values) => save(`draft.${id}`, { values, at: Date.now() }),
  clear: (id) => remove(`draft.${id}`),
  prune(maxAgeDays = 30) {
    const cutoff = Date.now() - maxAgeDays * 86400000;
    for (const k of keys("draft.")) {
      const d = load(k);
      if (!d || d.at < cutoff) remove(k);
    }
  },
};

/** Recent search strings, newest first, deduplicated. */
export const recents = {
  list: (name) => load(`recent.${name}`, []),
  add(name, term, max = 8) {
    const t = String(term || "").trim();
    if (t.length < 2) return;
    save(
      `recent.${name}`,
      [t, ...this.list(name).filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, max),
    );
  },
  clear: (name) => remove(`recent.${name}`),
};
