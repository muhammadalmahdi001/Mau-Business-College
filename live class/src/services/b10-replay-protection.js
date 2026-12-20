export default {
  id: 'replay-protection',
  order: 3.6,
  codes: { 'LC-377': ['B', 'Nonce + timestamp required on privileged requests (X-Nonce, X-Ts)'] },
  init(ctx) {
    const seen = new Map();
    const priv =
      /\/(remove|revoke|override|cancel|reschedule|deactivate|legal-hold|keys\/rotate|recording\/start|clear)/;
    ctx.hooks.before.push(r => {
      if (r.method === 'GET' || !priv.test(r.path)) return;
      const n = r.headers['x-nonce'],
        ts = +r.headers['x-ts'];
      if (!n || !ts || Math.abs(Date.now() - ts) > 120000)
        throw new ctx.HttpError(400, 'replay_protection_headers_required');
      if (seen.has(n)) throw new ctx.HttpError(409, 'replayed_request');
      seen.set(n, Date.now());
    });
    const t = setInterval(() => {
      for (const [k, v] of seen) if (Date.now() - v > 240000) seen.delete(k);
    }, 60000);
    t.unref();
    ctx.timers.push(t);
  },
};
