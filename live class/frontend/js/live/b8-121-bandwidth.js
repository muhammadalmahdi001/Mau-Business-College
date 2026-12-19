// B8-121 client: time a fixed download and report Mbit/s.
export async function measure(api, kb = 256) {
  const t0 = performance.now();
  const r = await fetch(`/api/v1/b8/browser/probe?kb=${kb}&ts=${Date.now()}`, {
    cache: 'no-store',
    headers: { authorization: 'Bearer ' + api.token },
  });
  const buf = await r.arrayBuffer();
  const ms = Math.max(1, Math.round(performance.now() - t0));
  if (!r.ok || buf.byteLength !== kb * 1024) throw new Error('probe_failed');
  return { kb, ms, mbps: Math.round(((kb * 8) / 1024 / (ms / 1000)) * 10) / 10 };
}
export default async function ({ api }) {
  window.__lcB8 = Object.assign(window.__lcB8 || {}, { bandwidth: { measure: kb => measure(api, kb) } });
  try {
    const m = await measure(api);
    await api.post('/api/v1/b8/browser/bandwidth', { kb: m.kb, ms: m.ms });
  } catch {}
}
