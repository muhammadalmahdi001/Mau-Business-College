export default {
  id: 'idempotency',
  order: 4,
  codes: { 'LC-314': ['B', 'Idempotency-Key replay protection for mutating requests'] },
  init(ctx) {
    const cache = new Map();
    const TTL = 600000;
    ctx.hooks.around.push(async (r, route, next) => {
      const key = r.headers['idempotency-key'];
      if (!key || r.method === 'GET' || route.opts.stream) return next();
      const k = `${r.user?.id}|${r.method}|${r.path}|${key}`;
      const hit = cache.get(k);
      if (hit) {
        if (hit.pending) throw new ctx.HttpError(409, 'request_in_progress');
        return { ...hit.out, __replayed: true };
      }
      cache.set(k, { pending: true });
      try {
        const out = await next();
        cache.set(k, { out, at: Date.now() });
        return out;
      } catch (e) {
        cache.delete(k);
        throw e;
      }
    });
    const t = setInterval(() => {
      for (const [k, v] of cache) if (v.at && Date.now() - v.at > TTL) cache.delete(k);
    }, 60000);
    t.unref();
    ctx.timers.push(t);
  },
};
