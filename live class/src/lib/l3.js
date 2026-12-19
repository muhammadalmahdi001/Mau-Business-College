// Helpers for batch L3 (captions, large classes, trainer views, push and e-mail). Not a feature: no routes here.
// Every L3 service owns exactly one feature code, like the batch 3 to 12 and L2 services.

export const l3t = ctx => name => ctx.db.t('l3_' + name);

// st: 'B' built and tested here, 'K' built but needs a real browser, device, provider or other machine (black box).
export function l3Service({ id, code, order, text, st = 'B', limit, routes, init }) {
  return {
    id,
    order,
    group: 'l3',
    codes: { [code]: limit ? [st, text, limit] : [st, text] },
    init(ctx) {
      routes?.(ctx, l3t(ctx));
      init?.(ctx, l3t(ctx));
    },
  };
}

// A small per-key rate limiter: `allow(key, n)` is true while fewer than `perWindow` hits happened in `windowMs`.
export function makeWindowLimiter({ perWindow, windowMs, now = () => Date.now() }) {
  const hits = new Map();
  return (key, cost = 1) => {
    const t = now();
    const recent = (hits.get(key) || []).filter(x => t - x < windowMs);
    if (recent.length + cost > perWindow) {
      hits.set(key, recent);
      return false;
    }
    for (let i = 0; i < cost; i++) recent.push(t);
    hits.set(key, recent);
    return true;
  };
}

export const roundTo = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
