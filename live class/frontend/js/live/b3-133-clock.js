// Measures this browser's clock offset against the server (round-trip corrected) at sign-in and every 15 minutes.
export default async function ({ api }) {
  const run = async () => {
    try {
      const t0 = Date.now();
      const r = await api.get('/api/v1/b3/clock');
      const t1 = Date.now();
      await api.post('/api/v1/b3/clock', { offsetMs: r.serverTs - (t0 + t1) / 2, rttMs: t1 - t0 });
    } catch {}
  };
  run();
  setInterval(run, 15 * 60000);
}
