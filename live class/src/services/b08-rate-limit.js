export default {
  id: 'rate-limit',
  order: 3.5,
  codes: {
    'LC-375': ['B', 'Rate limit on login and admission endpoints'],
    'LC-376': ['B', 'Rate limit on chat and signaling endpoints'],
  },
  init(ctx) {
    const rules = [
      [/\/auth\/login$/, +process.env.LC_LOGIN_RATE || 10, 60000, 'ip'],
      [/\/join$|\/admit|\/reconnect/, 30, 60000, 'user'],
      [/\/chat/, 60, 30000, 'user'],
      [/\/signal/, 600, 30000, 'user'],
    ];
    const hits = new Map();
    ctx.hooks.before.push(r => {
      const rule = rules.find(x => x[0].test(r.path));
      if (!rule || r.method === 'GET') return;
      const key = rule[0].source + '|' + (rule[3] === 'ip' ? r.ip : r.headers.authorization || r.ip);
      const now = Date.now();
      const arr = (hits.get(key) || []).filter(t => now - t < rule[2]);
      arr.push(now);
      hits.set(key, arr);
      if (arr.length > rule[1]) {
        ctx.bus.emit('ratelimit', { path: r.path });
        throw new ctx.HttpError(429, 'rate_limited');
      }
    });
    const t = setInterval(() => hits.clear(), 300000);
    t.unref();
    ctx.timers.push(t);
  },
};
