// A write queue that survives a reload. Each entry has a key; a newer entry with the same key replaces the older
// one (the latest draft of a note is all that matters). Entries are sent in order when the connection is back.
// Storage and the sender are injected: the page passes localStorage and the API client, tests pass fakes.

const KEY = 'lc_outbox_v1';
const MAX_ENTRIES = 200;

export function createOutbox({ storage = null, key = KEY, now = () => Date.now() } = {}) {
  let items = [];
  try {
    items = JSON.parse(storage?.getItem(key) || '[]');
    if (!Array.isArray(items)) items = [];
  } catch {
    items = [];
  }
  const save = () => {
    try {
      storage?.setItem(key, JSON.stringify(items));
    } catch {
      /* storage full or blocked: the queue still works for this page */
    }
  };
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn(items.length));
  let draining = null;

  const api = {
    enqueue({ key: k, method, path, body, label = '' }) {
      const entry = { key: k, method, path, body, label, at: now(), tries: 0 };
      const i = items.findIndex(x => x.key === k);
      if (i >= 0) items[i] = entry;
      else items.push(entry);
      if (items.length > MAX_ENTRIES) items = items.slice(-MAX_ENTRIES);
      save();
      emit();
      return entry;
    },
    size: () => items.length,
    list: () => items.map(x => ({ ...x })),
    has: k => items.some(x => x.key === k),
    discard(k) {
      items = items.filter(x => x.key !== k);
      save();
      emit();
    },
    clear() {
      items = [];
      save();
      emit();
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    // sender(entry) must throw an error with .status for a server answer and no .status for a network failure.
    // A network failure stops the run and keeps everything. A server refusal other than 408, 409 with a retry hint
    // or 429 is final: the entry is dropped and reported. 5xx is kept for the next run.
    drain(sender) {
      if (draining) return draining;
      draining = (async () => {
        const report = { sent: [], dropped: [], kept: 0, offline: false };
        while (items.length) {
          const entry = items[0];
          try {
            await sender(entry);
            items.shift();
            report.sent.push(entry.key);
          } catch (e) {
            entry.tries += 1;
            if (!e?.status) {
              report.offline = true;
              break;
            }
            if (e.status >= 500 || e.status === 408 || e.status === 429) {
              if (entry.tries >= 5) {
                items.shift();
                report.dropped.push({ key: entry.key, status: e.status, label: entry.label });
              } else break;
            } else {
              items.shift();
              report.dropped.push({ key: entry.key, status: e.status, label: entry.label, error: e.message });
            }
          }
          save();
        }
        save();
        report.kept = items.length;
        emit();
        return report;
      })().finally(() => {
        draining = null;
      });
      return draining;
    },
  };
  return api;
}

export const OUTBOX_STORAGE_KEY = KEY;
