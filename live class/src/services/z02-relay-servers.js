// Puts the TURN relay into iceServers (the classroom only reads that list). Without a relay, people on
// mobile data or strict networks cannot see or hear each other. Uses LC_CF_TURN_KEY_ID and
// LC_CF_TURN_API_TOKEN (Cloudflare Realtime) and/or any relay already set with LC_TURN_URL.
let cache = { at: 0, servers: [] };

async function cloudflareRelay() {
  const id = process.env.LC_CF_TURN_KEY_ID,
    token = process.env.LC_CF_TURN_API_TOKEN;
  if (!id || !token) return [];
  if (Date.now() - cache.at < 3600000) return cache.servers;
  try {
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ttl: 86400 }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) throw new Error('status ' + res.status);
    const servers = [(await res.json()).iceServers]
      .flat()
      // browsers block port 53, which only slows the connection down
      .map(s => ({ ...s, urls: [s.urls].flat().filter(u => !/:53(\?|$)/.test(u)) }))
      .filter(s => s.urls.length);
    cache = { at: Date.now(), servers };
  } catch (e) {
    console.warn('relay credentials failed:', e.message);
  }
  return cache.servers;
}

export default {
  id: 'relay-servers',
  order: 1, // outermost, so it sees the final ICE configuration
  codes: {},
  init(ctx) {
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      if (route.p !== '/api/v1/sessions/:sid/ice-config' || !out?.iceServers) return out;
      const own = out.turn?.urls
        ? [{ ...out.turn, urls: [out.turn.urls].flat().flatMap(u => u.split(',')) }]
        : [];
      return { ...out, iceServers: [...out.iceServers, ...own, ...(await cloudflareRelay())] };
    });
  },
};
