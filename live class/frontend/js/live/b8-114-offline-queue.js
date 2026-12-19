// B8-114 client: queue quiz progress/submit while offline, replay in order when back online.
export default async function (c) {
  const api = c.api,
    KEY = 'lc_b8_queue:' + c.sid,
    orig = api.req.bind(api);
  let cur = null;
  const load = () => {
      try {
        return JSON.parse(localStorage.getItem(KEY) || '[]');
      } catch {
        return [];
      }
    },
    save = q => {
      try {
        localStorage.setItem(KEY, JSON.stringify(q));
      } catch {}
    };
  const queueable = (m, p) =>
    (m === 'PUT' && /\/quizzes\/[^/]+\/progress$/.test(p)) ||
    (m === 'POST' && /\/quizzes\/[^/]+\/submit$/.test(p));
  api.req = async (m, p, b, o) => {
    if (!queueable(m, p)) return orig(m, p, b, o);
    try {
      if (navigator.onLine === false) throw new TypeError('offline');
      return await orig(m, p, b, o);
    } catch (e) {
      if (e.status || !(e instanceof TypeError)) throw e;
      const q = load().filter(x => !(x.m === 'PUT' && m === 'PUT' && x.p === p));
      q.push({ m, p, b, at: Date.now() });
      save(q);
      return { queued: true };
    }
  };
  const run = async () => {
    const q = load();
    let done = 0,
      dropped = 0;
    const oldest = q.length ? Math.round((Date.now() - q[0].at) / 1000) : 0;
    try {
      while (q.length) {
        const x = q[0];
        try {
          await orig(x.m, x.p, x.b);
          done++;
          q.shift();
          save(q);
        } catch (e) {
          if (e.status) {
            dropped++;
            q.shift();
            save(q);
          } else break;
        }
      }
    } finally {
    }
    if (done || dropped)
      orig('POST', `/api/v1/sessions/${c.sid}/b8/offline-flush`, {
        replayed: done,
        dropped,
        oldestAgeSec: oldest,
      }).catch(() => {});
    return { done, dropped };
  };
  const flush = () =>
    cur ||
    (cur = run().finally(() => {
      cur = null;
    }));
  const t = setInterval(() => {
    if (load().length && navigator.onLine !== false) flush();
  }, 10000);
  window.addEventListener('online', flush);
  window.__lcB8 = Object.assign(window.__lcB8 || {}, { offlineQueue: { flush, size: () => load().length } });
  flush();
  return {
    stop() {
      clearInterval(t);
      window.removeEventListener('online', flush);
      api.req = orig;
    },
  };
}
