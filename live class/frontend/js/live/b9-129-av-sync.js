// B9-129 client: measures audio-video offset of the incoming class stream and reports the median every 30 s.
// Method: for the largest playing <video>, requestVideoFrameCallback gives the media time of each presented frame; the element's currentTime is the playback (audio) clock. Offset = (currentTime - frame mediaTime) in ms; positive = audio later than the picture on screen.
export const median = a => {
  const x = [...a].sort((p, q) => p - q);
  return x.length ? x[Math.floor(x.length / 2)] : null;
};
export default async function (c) {
  if (c.isStaff || !('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return {};
  const samples = [];
  let cur = null;
  const pick = () =>
    [...document.querySelectorAll('video')]
      .filter(v => !v.paused && v.readyState >= 2)
      .sort((a, b) => b.videoWidth - a.videoWidth)[0];
  const loop = v => {
    if (!v.isConnected) {
      cur = null;
      return;
    }
    v.requestVideoFrameCallback((now, meta) => {
      const off = Math.round((v.currentTime - meta.mediaTime) * 1000);
      if (Number.isFinite(off) && Math.abs(off) < 5000) {
        samples.push(off);
        if (samples.length > 120) samples.shift();
      }
      loop(v);
    });
  };
  const attach = () => {
    const v = pick();
    if (v && v !== cur) {
      cur = v;
      loop(v);
    }
  };
  const report = async () => {
    attach();
    const m = median(samples);
    if (m === null) return null;
    const n = samples.length;
    samples.length = 0;
    try {
      return await c.api.post(`/api/v1/sessions/${c.sid}/b9/av-sync`, { offsetMs: m, samples: n });
    } catch {
      return null;
    }
  };
  const timer = setInterval(report, 30000);
  const first = setInterval(attach, 1000);
  return {
    report,
    attach,
    samples,
    stop() {
      clearInterval(timer);
      clearInterval(first);
    },
  };
}
